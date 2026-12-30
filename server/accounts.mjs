// 账号和登录状态，存在 SQLite 里。密码只存 scrypt 哈希，登录凭证只存 SHA-256。
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { HttpError } from './errors.mjs';

const HOUR = 60 * 60 * 1000;
const SESSION = 24 * HOUR;
const SESSION_REMEMBER = 30 * 24 * HOUR;

// ---------- 密码 ----------

const scryptAsync = promisify(scrypt);
const COST = { N: 2 ** 15, r: 8, p: 3 }; // 每次约占 32 MB 内存
const derive = (password, salt, { N, r, p }) =>
  scryptAsync(password.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * N * r });

async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

async function verifyPassword(password, stored) {
  const [, N, r, p, salt, hash] = stored.split('$');
  const actual = await derive(password, Buffer.from(salt, 'base64'), { N: +N, r: +r, p: +p });
  return timingSafeEqual(actual, Buffer.from(hash, 'base64'));
}

/** 随机初始密码，去掉了容易看错的字符，例如 k7mw-3xqp-t9hd */
function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const part = () => Array.from({ length: 4 }, () => chars[randomInt(chars.length)]).join('');
  return `${part()}-${part()}-${part()}`;
}

function checkNewPassword(password, name) {
  if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, '新密码至少要 8 个字符。');
  if (password.length > 200) throw new HttpError(400, '新密码太长了。');
  if (password.toLowerCase() === name.toLowerCase()) throw new HttpError(400, '新密码不能和账号相同。');
}

// ---------- 限制连续猜密码 ----------

const LOCK = 15 * 60 * 1000;

function createLimiter(max) {
  const attempts = new Map();
  return {
    /** 先计数再验证密码，同时发很多请求也绕不过去 */
    take(key) {
      const now = Date.now();
      if (attempts.size > 1000) {
        for (const [k, item] of attempts) if (item.until < now) attempts.delete(k);
      }
      let item = attempts.get(key);
      if (!item || item.until < now) attempts.set(key, item = { count: 0, until: 0 });
      item.count += 1;
      if (item.count > max) throw new HttpError(429, '密码错误次数太多，请 15 分钟后再试。');
      item.until = now + LOCK;
    },
    reset: key => attempts.delete(key),
  };
}

// ---------- 账号 ----------

const digest = token => createHash('sha256').update(token).digest('hex');
const publicUser = row => ({
  id: row.id,
  name: row.name,
  role: row.role,
  disabled: Boolean(row.disabled),
  mustChange: Boolean(row.must_change), // 还在用初始密码
  lastLogin: row.last_login,
});

export function openAccounts(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'editor')),
      disabled INTEGER NOT NULL DEFAULT 0,
      must_change INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_login TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
  `);

  const byName = name => db.prepare('SELECT * FROM users WHERE name = ?').get(String(name).trim().normalize('NFC'));
  const byId = id => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const dropSessions = (userId, except = '') =>
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, except);

  const perAccount = createLimiter(10);
  const perAddress = createLimiter(50);
  // 账号不存在时也算一次哈希，不能从响应快慢看出有没有这个账号
  const dummy = hashPassword(randomPassword());

  async function verify(user, name, password, address) {
    // 按提交的名字计数，不管账号存不存在，结果都一样
    const key = `${address} ${String(name).trim().toLowerCase().slice(0, 100)}`;
    perAddress.take(address);
    perAccount.take(key);
    const ok = await verifyPassword(String(password), user?.password ?? await dummy);
    if (!ok || !user) return false;
    perAddress.reset(address);
    perAccount.reset(key);
    return true;
  }

  async function create(name, role = 'editor') {
    const value = String(name ?? '').trim().normalize('NFC');
    if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,31}$/u.test(value)) {
      throw new HttpError(400, '账号只能用文字、字母、数字、点、- 和 _，最多 32 个字符。');
    }
    if (byName(value)) throw new HttpError(409, `账号 ${value} 已经存在。`);
    const password = randomPassword();
    const hash = await hashPassword(password);
    if (byName(value)) throw new HttpError(409, `账号 ${value} 已经存在。`);
    const { lastInsertRowid } = db
      .prepare('INSERT INTO users (name, password, role, created_at) VALUES (?, ?, ?, ?)')
      .run(value, hash, role, new Date().toISOString());
    return { user: publicUser(byId(lastInsertRowid)), password };
  }

  /** 换成新的随机密码，同时退出这个账号的所有登录，并重新启用 */
  async function resetPassword(user) {
    const password = randomPassword();
    db.prepare('UPDATE users SET password = ?, must_change = 1 WHERE id = ?').run(await hashPassword(password), user.id);
    dropSessions(user.id);
    return password;
  }

  return {
    /** 第一次启动时创建管理员，返回初始密码；已经有账号就返回 null */
    async ensureAdmin() {
      if (db.prepare('SELECT count(*) AS n FROM users').get().n) return null;
      return create('admin', 'admin');
    },

    async login({ name, password, remember, address }) {
      const user = byName(name ?? '');
      const ok = await verify(user, name ?? '', password ?? '', address);
      if (!ok) throw new HttpError(401, '账号或密码不对。');
      if (byId(user.id).disabled) throw new HttpError(403, '这个账号已停用，请联系管理员。');
      const now = Date.now();
      const maxAge = remember ? SESSION_REMEMBER : SESSION;
      const token = randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
      db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(digest(token), user.id, now + maxAge);
      db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(new Date(now).toISOString(), user.id);
      return { token, maxAge: remember ? maxAge / 1000 : null };
    },

    logout(token) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(digest(token));
    },

    /** 登录凭证 → 账号；过期、停用都返回 null */
    session(token) {
      if (!token) return null;
      const row = db.prepare(`
        SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
        WHERE sessions.id = ? AND sessions.expires_at > ? AND users.disabled = 0
      `).get(digest(token), Date.now());
      return row ? publicUser(row) : null;
    },

    async changePassword({ id, current, next, token, address }) {
      const user = byId(id);
      checkNewPassword(next, user.name);
      if (!await verify(user, user.name, current ?? '', address)) throw new HttpError(400, '当前密码不对。');
      if (current === next) throw new HttpError(400, '新密码不能和当前密码相同。');
      db.prepare('UPDATE users SET password = ?, must_change = 0 WHERE id = ?').run(await hashPassword(next), id);
      dropSessions(id, digest(token)); // 其他设备要重新登录
    },

    list: () => db.prepare('SELECT * FROM users ORDER BY id').all().map(publicUser),
    create,

    async update(id, { disabled, resetPassword: reset }, actor) {
      const user = byId(id);
      if (!user) throw new HttpError(404, '没有这个账号。');
      // 管理员不能停用自己，所以永远至少有一个能用的管理员
      if (user.id === actor.id) throw new HttpError(400, '不能停用或重置自己的账号。');
      if (typeof disabled === 'boolean') {
        db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(Number(disabled), id);
        if (disabled) dropSessions(id);
      }
      const password = reset ? await resetPassword(user) : undefined;
      return { user: publicUser(byId(id)), password };
    },

    /** 命令行用：忘记管理员密码时重置，同时解除停用 */
    async recover(name) {
      const user = byName(name);
      if (!user) return null;
      db.prepare('UPDATE users SET disabled = 0 WHERE id = ?').run(user.id);
      return resetPassword(user);
    },

    close: () => db.close(),
  };
}
