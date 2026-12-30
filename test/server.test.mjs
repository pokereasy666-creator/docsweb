// 后端测试：npm test。在临时目录里建一个小网站和 Git 仓库，不碰真实内容。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { openAccounts } from '../server/accounts.mjs';
import { createApp } from '../server/app.mjs';
import { isEditable, openContent } from '../server/content.mjs';

const root = mkdtempSync(path.join(tmpdir(), 'docsweb-test-'));
const docs = path.join(root, 'docs');
const file = name => path.join(docs, name);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
let server;
let accounts;
let base;
let admin; // 管理员的 Cookie
let editor;

/** 发请求。origin 默认是本站，模拟网页里的 fetch */
async function call(method, url, { body, cookie, origin = base, type = 'application/json', headers = {} } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(origin && { Origin: origin }), ...(cookie && { Cookie: cookie }), ...(body !== undefined && { 'Content-Type': type }), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* 不是 JSON */ }
  return { status: res.status, data, text, headers: res.headers, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

/** 登录并把初始密码改掉，返回 Cookie */
async function signIn(name, initial, password) {
  const { cookie, status } = await call('POST', '/api/login', { body: { name, password: initial } });
  assert.equal(status, 200);
  assert.equal((await call('POST', '/api/password', { cookie, body: { current: initial, next: password } })).status, 200);
  return cookie;
}

const save = (changes, cookie = editor, message = '在线编辑：测试') => call('POST', '/api/save', { cookie, body: { message, changes } });
const versionOf = async name => (await call('GET', '/api/files', { cookie: editor })).data.files[name];

before(async () => {
  mkdirSync(file('foc'), { recursive: true });
  mkdirSync(file('assets'));
  writeFileSync(file('index.html'), '<html><head></head><body><script>\r\nlet a = 1;\r\n</script></body></html>');
  writeFileSync(file('_sidebar.md'), '- 文档\r\n  - [一](/foc/a.md)\r\n');
  writeFileSync(file('foc/a.md'), '# 一\n');
  writeFileSync(file('foc/[1].md'), '# 方括号\n');
  writeFileSync(file('assets/x.js'), 'x');
  writeFileSync(file('evil.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  writeFileSync(file('.secret'), 's');
  writeFileSync(path.join(root, 'outside.md'), 'outside');
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');

  accounts = openAccounts(path.join(root, 'test.db'));
  const first = await accounts.ensureAdmin();
  assert.equal(await accounts.ensureAdmin(), null);
  server = createServer(createApp({ docs, accounts, content: await openContent({ root, docs }), trustProxy: true }));
  await new Promise(done => { server.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${server.address().port}`;

  admin = await signIn('admin', first.password, 'admin-password');
  const { data } = await call('POST', '/api/users', { cookie: admin, body: { name: '小明' } });
  editor = await signIn('小明', data.password, 'editor-password');
});

after(() => {
  server.close();
  server.closeAllConnections();
  accounts.close();
  rmSync(root, { recursive: true, force: true });
});

test('没登录不能读写', async () => {
  for (const [method, url] of [['GET', '/api/files'], ['GET', '/api/file?path=foc/a.md'], ['POST', '/api/save'], ['GET', '/api/users'], ['POST', '/api/users'], ['PATCH', '/api/users?id=1'], ['POST', '/api/password']]) {
    const body = method === 'GET' ? undefined : {};
    assert.equal((await call(method, url, { body })).status, 401, `${method} ${url}`);
    assert.equal((await call(method, url, { body, cookie: 'docsweb_session=abc' })).status, 401);
  }
});

test('编辑账号不能管理账号', async () => {
  assert.equal((await call('GET', '/api/users', { cookie: editor })).status, 403);
  assert.equal((await call('POST', '/api/users', { cookie: editor, body: { name: 'x', admin: true } })).status, 403);
  assert.equal((await call('PATCH', '/api/users?id=1', { cookie: editor, body: { disabled: true } })).status, 403);
});

test('Cookie 不能被脚本读取，HTTPS 下只走加密连接', async () => {
  const plain = await call('POST', '/api/login', { body: { name: '小明', password: 'editor-password' } });
  assert.match(plain.headers.get('set-cookie'), /HttpOnly; SameSite=Lax$/);
  const secure = await call('POST', '/api/login', { body: { name: '小明', password: 'editor-password', remember: true }, headers: { 'X-Forwarded-Proto': 'https' } });
  assert.match(secure.headers.get('set-cookie'), /HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/);
  assert.equal((await call('POST', '/api/logout', { cookie: secure.cookie, body: {} })).status, 200);
  assert.equal((await call('GET', '/api/files', { cookie: secure.cookie })).status, 401);
});

test('拒绝其他网站发来的写请求', async () => {
  for (const origin of ['https://evil.example', 'null', '']) {
    assert.equal((await call('POST', '/api/save', { cookie: editor, origin, body: {} })).status, 403);
    assert.equal((await call('POST', '/api/login', { origin, body: {} })).status, 403);
  }
  assert.equal((await call('POST', '/api/save', { cookie: editor, body: '{}', type: 'text/plain' })).status, 415);
});

test('保存：写入文件，提交到 Git，作者是登录的账号', async () => {
  writeFileSync(path.join(root, 'staged.txt'), '别的改动');
  git('add', 'staged.txt');
  const { status } = await save([
    { path: 'foc/a.md', base: await versionOf('foc/a.md'), text: '# 一\n\n改过\n' },
    { path: 'ml/新页面.md', base: null, text: '# 新\n' },
    { path: 'ml/img/p.png', base: null, base64: Buffer.from([1, 2, 255]).toString('base64') },
  ], editor, '在线编辑：一\n\nCo-Authored-By: x');
  assert.equal(status, 200);
  assert.equal(readFileSync(file('foc/a.md'), 'utf8'), '# 一\n\n改过\n');
  assert.deepEqual([...readFileSync(file('ml/img/p.png'))], [1, 2, 255]);
  assert.equal(git('log', '-1', '--format=%an|%ae|%B'), '小明|user-2@docsweb.local|在线编辑：一 Co-Authored-By: x');
  assert.equal(git('-c', 'core.quotepath=off', 'show', '--name-only', '--format=').split('\n').length, 3);
  assert.equal(git('diff', '--cached', '--name-only'), 'staged.txt', '不带上电脑上暂存的改动');
  git('rm', '-qf', '--cached', 'staged.txt');
  rmSync(path.join(root, 'staged.txt'));
});

test('版本对不上就不写，任何一个文件都不动', async () => {
  const count = git('rev-list', '--count', 'HEAD');
  const old = await versionOf('foc/a.md');
  writeFileSync(file('foc/a.md'), '# 电脑上改的\n');
  const { status, data } = await save([{ path: 'new.md', base: null, text: 'x' }, { path: 'foc/a.md', base: old, text: 'y' }]);
  assert.equal(status, 409);
  assert.equal(data.path, 'foc/a.md');
  assert.equal(existsSync(file('new.md')), false);
  assert.equal(readFileSync(file('foc/a.md'), 'utf8'), '# 电脑上改的\n');
  assert.equal((await save([{ path: 'foc/a.md', base: null, text: 'y' }])).status, 409, '已有文件不能当新文件覆盖');
  assert.equal(git('rev-list', '--count', 'HEAD'), count);
});

test('同时保存同一个文件，只有一个成功', async () => {
  const version = await versionOf('foc/a.md');
  const results = await Promise.all([1, 2, 3, 4].map(n => save([{ path: 'foc/a.md', base: version, text: `# ${n}\n` }])));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409, 409, 409]);
});

test('Git 提交失败时恢复原样', async () => {
  const version = await versionOf('foc/a.md');
  const before = readFileSync(file('foc/a.md'), 'utf8');
  writeFileSync(path.join(root, '.git/index.lock'), '');
  const error = console.error;
  console.error = () => {};
  const { status, data } = await save([{ path: 'foc/a.md', base: version, text: 'z' }, { path: 'deep/new/b.md', base: null, text: 'z' }]);
  console.error = error;
  rmSync(path.join(root, '.git/index.lock'));
  assert.equal(status, 500);
  assert.match(data.error, /另一个 Git 操作/);
  assert.equal(readFileSync(file('foc/a.md'), 'utf8'), before);
  assert.equal(existsSync(file('deep')), false);
  assert.equal((await save([{ path: 'foc/a.md', base: version, text: '# 好了\n' }])).status, 200);
});

test('删除文件，清掉空文件夹；名字里的方括号不当通配符', async () => {
  const files = (await call('GET', '/api/files', { cookie: editor })).data.files;
  const { status } = await save([
    { path: 'foc/[1].md', base: files['foc/[1].md'], remove: true },
    { path: 'ml/新页面.md', base: files['ml/新页面.md'], remove: true },
    { path: 'ml/img/p.png', base: files['ml/img/p.png'], remove: true },
  ]);
  assert.equal(status, 200);
  assert.equal(existsSync(file('ml')), false);
  assert.equal(git('status', '--porcelain', '--', 'docs'), '');
  writeFileSync(file('untracked.md'), 'u');
  assert.equal((await save([{ path: 'untracked.md', base: await versionOf('untracked.md'), remove: true }])).status, 200);
});

test('CRLF 文件读出来是 LF', async () => {
  const { data } = await call('GET', '/api/file?path=_sidebar.md', { cookie: editor });
  assert.equal(data.text, '- 文档\n  - [一](/foc/a.md)\n');
  assert.equal(data.version, await versionOf('_sidebar.md'));
});

test('只能改正文和图片，不能跳出 docs', async () => {
  const bad = ['index.html', 'assets/x.js', 'assets/a.md', 'Vendor/a.md', '../outside.md', 'a/../../outside.md', '/etc/a.md', 'C:/a.md', 'a\\..\\b.md', '.git/a.md', 'a/.hidden.md', 'a//b.md', 'nul.md', 'a/con.svg', 'a.md ', 'a./b.md', 'a:b.md', 'a\0.md', 'a\n.md', '', null, 5, 'x.html', 'x.md.js'];
  for (const name of bad) {
    assert.equal(isEditable(name), false, String(name));
    assert.equal((await save([{ path: name, base: null, text: 'x' }])).status, 400, String(name));
    assert.equal((await call('GET', `/api/file?path=${encodeURIComponent(name)}`, { cookie: editor })).status, 404);
  }
  for (const name of ['a.md', '_sidebar.md', 'foc/克拉克 变换.md', 'foc/img/a-1.svg', 'c++/a&b.md', 'console.md']) assert.equal(isEditable(name), true, name);
  assert.equal(readFileSync(path.join(root, 'outside.md'), 'utf8'), 'outside');
  assert.equal((await save([{ path: 'q.md', base: null, text: '1' }, { path: 'Q.md', base: null, text: '2' }])).status, 400);
  for (const body of [{}, { changes: [] }, { changes: [null] }, { changes: [{ path: 'q.md', base: null }] }, { changes: [{ path: 'q.md', text: 'x' }] }]) {
    assert.equal((await call('POST', '/api/save', { cookie: editor, body })).status, 400);
  }
});

test('静态文件：不泄露 docs 之外的文件和隐藏文件', async () => {
  assert.equal((await call('GET', '/foc/a.md')).headers.get('content-type'), 'text/markdown; charset=utf-8');
  // fetch 会先把 .. 化简掉，所以直接发原始请求
  const raw = target => new Promise((done, fail) => {
    request({ host: '127.0.0.1', port: server.address().port, path: target }, res => { res.resume(); done(res.statusCode); }).on('error', fail).end();
  });
  for (const target of ['/../outside.md', '/..%2foutside.md', '/foc/..%2f..%2foutside.md', '/..%5coutside.md', '/.secret', '/%2esecret', '/test.db', '/foc', '/foc/', '/nope.md', '//etc/passwd', '/a%00.md']) {
    assert.equal(await raw(target), 404, target);
  }
  assert.equal(await raw('/%zz'), 400);
  const first = await call('GET', '/foc/a.md');
  assert.equal((await fetch(`${base}/foc/a.md`, { headers: { 'If-None-Match': first.headers.get('etag') } })).status, 304);
  assert.match((await call('GET', '/evil.svg')).headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
});

test('首页带上登录状态，只放行自己的脚本', async () => {
  const guest = await call('GET', '/');
  assert.match(guest.text, /id="docs-server">\{"user":null\}</);
  const signedIn = await call('GET', '/', { cookie: editor });
  assert.match(signedIn.text, /\{"user":\{"name":"小明","role":"editor","mustChange":false\}\}/);
  assert.doesNotMatch(signedIn.text, /\r/);
  const policy = signedIn.headers.get('content-security-policy');
  assert.match(policy, /script-src 'self' 'sha256-[\w+/=]+';/);
  assert.equal(signedIn.headers.get('cache-control'), 'no-store');
});

test('初始密码没改之前不能编辑', async () => {
  const { data } = await call('POST', '/api/users', { cookie: admin, body: { name: 'new' } });
  const { cookie } = await call('POST', '/api/login', { body: { name: 'NEW', password: data.password } });
  assert.equal((await call('GET', '/api/files', { cookie })).status, 403);
  const change = next => call('POST', '/api/password', { cookie, body: { current: data.password, next } });
  assert.equal((await change('short')).status, 400);
  assert.equal((await change(data.password)).status, 400);
  assert.equal((await change('long-enough')).status, 200);
  assert.equal((await call('GET', '/api/files', { cookie })).status, 200);
});

test('停用和重置密码会立刻退出对方', async () => {
  const { data } = await call('POST', '/api/users', { cookie: admin, body: { name: 'temp' } });
  const cookie = await signIn('temp', data.password, 'temp-password');
  const patch = body => call('PATCH', `/api/users?id=${data.user.id}`, { cookie: admin, body });
  await patch({ disabled: true });
  assert.equal((await call('GET', '/api/files', { cookie })).status, 401);
  const denied = await call('POST', '/api/login', { body: { name: 'temp', password: 'temp-password' } });
  assert.equal(denied.status, 403);
  await patch({ disabled: false });
  const again = await call('POST', '/api/login', { body: { name: 'temp', password: 'temp-password' } });
  const reset = await patch({ resetPassword: true });
  assert.equal((await call('GET', '/api/files', { cookie: again.cookie })).status, 401);
  assert.equal((await call('POST', '/api/login', { body: { name: 'temp', password: 'temp-password' } })).status, 401);
  assert.equal((await call('POST', '/api/login', { body: { name: 'temp', password: reset.data.password } })).status, 200);
});

test('管理员不能停用自己；账号名检查', async () => {
  assert.equal((await call('PATCH', '/api/users?id=1', { cookie: admin, body: { disabled: true } })).status, 400);
  assert.equal((await call('PATCH', '/api/users?id=999', { cookie: admin, body: {} })).status, 404);
  assert.equal((await call('POST', '/api/users', { cookie: admin, body: { name: 'ADMIN' } })).status, 409);
  for (const name of ['', ' ', 'a b', '<b>', 'a\nb', 'x'.repeat(33), '-a', undefined]) {
    assert.equal((await call('POST', '/api/users', { cookie: admin, body: { name } })).status, 400, String(name));
  }
  const { data } = await call('GET', '/api/users', { cookie: admin });
  assert.equal(JSON.stringify(data).includes('scrypt'), false);
});

test('连续输错密码会锁定，账号存不存在表现一样', async () => {
  const address = '10.0.0.1';
  const attempt = (name, password, from = address) => call('POST', '/api/login', { body: { name, password }, headers: { 'X-Forwarded-For': `1.1.1.1, ${from}` } });
  for (const name of ['小明', 'nobody']) {
    const results = await Promise.all(Array.from({ length: 12 }, () => attempt(name, 'wrong')));
    assert.deepEqual([401, 429].map(code => results.filter(r => r.status === code).length), [10, 2], name);
    assert.equal(results.find(r => r.status === 401).data.error, '账号或密码不对。');
  }
  assert.equal((await attempt('小明', 'editor-password')).status, 429);
  assert.equal((await attempt('小明', 'editor-password', '10.0.0.2')).status, 200, '不影响别处登录');
});

test('命令行可以找回停用的管理员', async () => {
  const password = await accounts.recover('admin');
  assert.equal((await call('GET', '/api/users', { cookie: admin })).status, 401);
  assert.equal((await call('POST', '/api/login', { body: { name: 'admin', password } })).status, 200);
  assert.equal(await accounts.recover('nobody'), null);
});
