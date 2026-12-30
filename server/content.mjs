// 网站内容：直接读写 docs/ 里的文件，每次保存提交一次 Git，作者是登录的账号。
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './errors.mjs';

// 只允许改正文和图片。脚本、样式和 index.html 能执行代码，只能在电脑上改
const EDITABLE = /\.(md|png|jpe?g|gif|webp|svg)$/i;
const PROTECTED = new Set(['assets', 'vendor']);

export function isEditable(file) {
  if (typeof file !== 'string' || file.length > 300 || !EDITABLE.test(file)) return false;
  const parts = file.split('/');
  if (parts.length > 1 && PROTECTED.has(parts[0].toLowerCase())) return false;
  return parts.every(part =>
    /^[^.\\:*?"<>|\p{Cc}][^\\:*?"<>|\p{Cc}]*$/u.test(part) // 不能以点开头，也就排除了 .. 和隐藏文件
    && !/[ .]$/.test(part)
    && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)); // Windows 保留名
}

const versionOf = buffer => createHash('sha256').update(buffer).digest('hex').slice(0, 32);
const missing = error => {
  if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
  throw error;
};

export async function openContent({ root, docs }) {
  const resolve = file => path.join(docs, ...file.split('/'));
  const load = file => readFile(resolve(file)).catch(missing);
  // 给 Git 用相对路径和正斜杠，Windows 上也一样
  const gitPath = file => `${path.relative(root, docs).split(path.sep).join('/')}/${file}`;

  // ---------- Git ----------

  function git(args, input) {
    return new Promise((done, fail) => {
      const child = execFile('git', args, {
        cwd: root,
        maxBuffer: 64 * 1024 * 1024,
        env: {
          ...process.env,
          GIT_LITERAL_PATHSPECS: '1', // 文件名里的 * [ ] 不当通配符
          GIT_TERMINAL_PROMPT: '0',
          GIT_COMMITTER_NAME: 'docsweb',
          GIT_COMMITTER_EMAIL: 'docsweb@localhost',
        },
      }, (error, stdout, stderr) => (error ? fail(Object.assign(error, { stderr })) : done(stdout)));
      child.stdin?.on('error', () => {}); // git 提前退出时忽略写入失败，原因在 stderr 里
      child.stdin?.end(input ?? '');
    });
  }

  let historyProblem = '';
  try {
    if (!await git(['ls-files', '--', gitPath('index.html')])) historyProblem = 'docs/ 还没有提交到 Git';
  } catch (error) {
    historyProblem = error.code === 'ENOENT' ? '没有安装 Git' : String(error.stderr || error.message).trim();
  }

  async function commit(message, user, changes) {
    const all = changes.map(change => gitPath(change.path));
    const tracked = new Set((await git(['ls-files', '-z', '--', ...all])).split('\0'));
    // 从没提交过的文件被删除时，Git 里没有东西可记
    const files = all.filter((file, i) => !changes[i].remove || tracked.has(file));
    if (!files.length) return;
    try {
      await git(['add', '-A', '--', ...files]);
      const changed = await git(['diff', '--cached', '--name-only', '--', ...files]);
      if (!changed) return;
      // 只提交这几个文件，不带上你在电脑上暂存的其他改动
      await git([
        '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--no-verify', '--file=-',
        `--author=${user.name} <user-${user.id}@docsweb.local>`, '--', ...files,
      ], message);
    } catch (error) {
      await git(['reset', '--quiet', '--', ...files]).catch(() => {});
      throw error;
    }
  }

  // ---------- 写文件 ----------

  async function write(file, data) {
    const target = resolve(file);
    if (data === null) {
      await rm(target, { force: true });
      // 顺便清掉空文件夹，rmdir 遇到非空文件夹会失败，到此为止
      for (let dir = path.dirname(target); dir !== docs; dir = path.dirname(dir)) {
        try { await rmdir(dir); } catch { break; }
      }
      return;
    }
    await mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      await writeFile(temp, data);
      await rename(temp, target); // 写完整再替换，中途断电也不会留下半个文件
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  function parseChange(change) {
    const file = change?.path;
    if (!isEditable(file)) throw new HttpError(400, `不能修改 ${file}：只支持 Markdown 和图片，文件名不能有特殊符号。`);
    if (change.base !== null && typeof change.base !== 'string') throw new HttpError(400, '请求缺少版本信息。');
    if (change.remove === true) return { path: file, base: change.base, remove: true, data: null };
    if (typeof change.text === 'string') return { path: file, base: change.base, data: Buffer.from(change.text) };
    if (typeof change.base64 === 'string') return { path: file, base: change.base, data: Buffer.from(change.base64, 'base64') };
    throw new HttpError(400, `${file} 没有内容。`);
  }

  async function save(message, list, user) {
    if (!Array.isArray(list) || !list.length) throw new HttpError(400, '没有要保存的内容。');
    const changes = list.map(parseChange);
    if (new Set(changes.map(c => c.path.toLowerCase())).size !== changes.length) throw new HttpError(400, '同一个文件出现了两次。');

    const before = await Promise.all(changes.map(change => load(change.path)));
    changes.forEach((change, i) => {
      const version = before[i] && versionOf(before[i]);
      if (version !== change.base) throw new HttpError(409, `${change.path} 在你编辑期间被改过。`, { path: change.path });
    });

    const subject = String(message ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 200) || '在线编辑';
    const written = [];
    try {
      for (const change of changes) {
        written.push(change);
        await write(change.path, change.data);
      }
      if (!historyProblem) await commit(subject, user, changes);
    } catch (error) {
      // 要么全部成功，要么恢复原样
      for (const [i, change] of written.entries()) await write(change.path, before[i]).catch(() => {});
      console.error('保存失败：', error.stderr || error);
      const locked = /index\.lock/.test(error.stderr ?? '');
      throw new HttpError(500, locked
        ? '另一个 Git 操作正在进行，请稍后再保存一次。'
        : '保存失败，文件已恢复原样。具体原因见运行后端的终端。');
    }
  }

  // 一次只处理一个保存，检查版本和写入之间不会插进别的保存
  let queue = Promise.resolve();

  return {
    historyProblem,

    /** docs/ 下所有文件和它们的版本。不能编辑的文件只列出名字，不读内容 */
    async files() {
      const entries = await readdir(docs, { recursive: true, withFileTypes: true });
      const names = entries
        .filter(entry => entry.isFile())
        .map(entry => path.relative(docs, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
      const list = await Promise.all(names.map(async name => {
        if (!isEditable(name)) return [name, '-'];
        const data = await load(name);
        return data && [name, versionOf(data)];
      }));
      return Object.fromEntries(list.filter(Boolean));
    },

    async read(file) {
      const data = isEditable(file) ? await load(file) : null;
      if (!data) throw new HttpError(404, `没有找到 ${file}。`);
      // Windows 上的 Git 可能把换行变成 CRLF，浏览器里统一用 LF
      return { text: data.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'), version: versionOf(data) };
    },

    save(message, changes, user) {
      const task = queue.then(() => save(message, changes, user));
      queue = task.catch(() => {});
      return task;
    },
  };
}
