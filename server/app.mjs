// HTTP 部分：/api/ 是接口，其余是 docs/ 里的静态文件。
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './errors.mjs';

const TYPES = {
  html: 'text/html; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
};
const COOKIE = 'docsweb_session';
const MAX_BODY = 1024 * 1024;
const MAX_SAVE = 64 * 1024 * 1024; // 图片会转成 base64，体积约大三分之一

export function createApp({ docs, accounts, content, trustProxy = false }) {
  // ---------- 请求 ----------

  const addressOf = req => (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
  const isHttps = req => trustProxy && req.headers['x-forwarded-proto'] === 'https';
  const tokenOf = req => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? '')?.[1];

  function setCookie(req, res, value, maxAge) {
    res.setHeader('Set-Cookie', [
      `${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax',
      maxAge != null && `Max-Age=${maxAge}`,
      isHttps(req) && 'Secure',
    ].filter(Boolean).join('; '));
  }

  /** 只接受本站页面发来的写操作，别的网站借用登录状态发请求会被拒绝 */
  function checkOrigin(req) {
    let host;
    try { ({ host } = new URL(req.headers.origin)); } catch { /* 没有 Origin */ }
    if (!host || host !== req.headers.host) throw new HttpError(403, '请求不是从本站页面发出的。');
  }

  async function readJson(req, limit) {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, '请求格式不对。');
    const tooBig = new HttpError(413, '内容太大，请减少一次保存的图片。');
    if (Number(req.headers['content-length']) > limit) throw tooBig;
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw tooBig;
      chunks.push(chunk);
    }
    try {
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (data && typeof data === 'object') return data;
    } catch { /* 下面统一报错 */ }
    throw new HttpError(400, '请求格式不对。');
  }

  // ---------- 接口 ----------

  // need：anyone 不用登录；signedIn 登录即可；editor 还要改过初始密码；admin 只限管理员
  const routes = {
    'POST /api/login': { need: 'anyone', async run({ req, res, body }) {
      const { token, maxAge } = await accounts.login({ ...body, address: addressOf(req) });
      setCookie(req, res, token, maxAge);
    } },
    'POST /api/logout': { need: 'signedIn', run({ req, res, token }) {
      accounts.logout(token);
      setCookie(req, res, '', 0);
    } },
    'POST /api/password': { need: 'signedIn', run: ({ req, body, user, token }) => (
      accounts.changePassword({ id: user.id, current: body.current, next: body.next, token, address: addressOf(req) })
    ) },
    'GET /api/files': { need: 'editor', run: async () => ({ files: await content.files() }) },
    'GET /api/file': { need: 'editor', run: ({ url }) => content.read(url.searchParams.get('path')) },
    'POST /api/save': { need: 'editor', limit: MAX_SAVE, run: ({ body, user }) => content.save(body.message, body.changes, user) },
    'GET /api/users': { need: 'admin', run: () => ({ users: accounts.list() }) },
    'POST /api/users': { need: 'admin', run: ({ body }) => accounts.create(body.name, body.admin ? 'admin' : 'editor') },
    'PATCH /api/users': { need: 'admin', run: ({ url, body, user }) => accounts.update(Number(url.searchParams.get('id')), body, user) },
  };

  async function handleApi(req, res, url) {
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) throw new HttpError(404, '没有这个接口。');
    if (req.method !== 'GET') checkOrigin(req);
    const token = tokenOf(req);
    const user = accounts.session(token);
    if (route.need !== 'anyone') {
      if (!user) throw new HttpError(401, '登录已过期。请另开一个标签页重新登录，再回来保存，这里的内容不会丢。');
      if (route.need !== 'signedIn' && user.mustChange) throw new HttpError(403, '请先修改初始密码。');
      if (route.need === 'admin' && user.role !== 'admin') throw new HttpError(403, '只有管理员可以管理账号。');
    }
    const body = req.method === 'GET' ? null : await readJson(req, route.limit ?? MAX_BODY);
    sendJson(res, 200, await route.run({ req, res, url, body, user, token }) ?? {});
  }

  function sendJson(res, status, data) {
    res.writeHead(status, { 'Content-Type': TYPES.json, 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }

  // ---------- 页面和静态文件 ----------

  /** index.html 里放进当前登录的账号，前端据此知道有后端 */
  async function sendIndex(req, res) {
    const html = (await readFile(path.join(docs, 'index.html'), 'utf8')).replace(/\r\n/g, '\n');
    const user = accounts.session(tokenOf(req));
    const state = JSON.stringify({ user: user && { name: user.name, role: user.role, mustChange: user.mustChange } });
    // 只运行网站自己的脚本。正文里即使混进 <script> 或 onclick 也不会执行
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map(([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);
    res.writeHead(200, {
      'Content-Type': TYPES.html,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': [
        "default-src 'self'",
        `script-src 'self' ${inline.join(' ')}`,
        "style-src 'self' 'unsafe-inline'",
        'img-src * data: blob:',
        'media-src *',
        'frame-src https:',
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'self'",
      ].join('; '),
    });
    const tag = `<script type="application/json" id="docs-server">${state.replace(/</g, '\\u003c')}</script>\n</head>`;
    res.end(html.replace('</head>', () => tag));
  }

  async function sendFile(req, res, pathname) {
    let name;
    try { name = decodeURIComponent(pathname).slice(1); } catch { throw new HttpError(400, '网址不对。'); }
    if (name === '' || name === 'index.html') return sendIndex(req, res);
    const parts = name.split('/');
    // 以点开头的都不给：.. 会跳出 docs/，隐藏文件不该公开
    if (parts.some(part => part === '' || part.startsWith('.') || /[\\:\0]/.test(part))) throw new HttpError(404, '没有这个文件。');
    const file = path.join(docs, ...parts);
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) throw new HttpError(404, '没有这个文件。');

    const type = path.extname(name).slice(1).toLowerCase();
    const etag = `"${info.size.toString(36)}-${info.mtimeMs.toString(36)}"`;
    const headers = {
      ETag: etag,
      // 内容保存后马上能看到，所以每次都要问一下有没有变；第三方库几乎不变
      'Cache-Control': parts[0] === 'vendor' ? 'max-age=86400' : 'no-cache',
      // 直接打开 SVG 时不执行里面的脚本
      ...(type === 'svg' && { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox" }),
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[type] ?? 'application/octet-stream', 'Content-Length': info.size });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  return async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, '不支持的请求。');
      return await sendFile(req, res, url.pathname);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      if (res.headersSent) return res.destroy();
      // 请求体没读完就拒绝时，要断开连接，否则剩下的内容会被当成下一个请求
      if (!req.complete) res.setHeader('Connection', 'close');
      const known = error instanceof HttpError;
      return sendJson(res, known ? error.status : 500, {
        error: known ? error.message : '后端出错了，具体原因见运行后端的终端。',
        ...error.extra,
      });
    }
  };
}
