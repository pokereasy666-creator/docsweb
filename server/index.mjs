// 启动网站和后端：npm start
import { createServer } from 'node:http';
import path from 'node:path';
import { databaseFile, root } from './setup.mjs';

// 先由 setup.mjs 检查 Node 版本，再加载需要新版本的模块
const { openAccounts } = await import('./accounts.mjs');
const { openContent } = await import('./content.mjs');
const { createApp } = await import('./app.mjs');

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1'; // 默认只有这台电脑能访问
const docs = path.join(root, 'docs');

const accounts = openAccounts(databaseFile);
const content = await openContent({ root, docs });
const server = createServer(createApp({ docs, accounts, content, trustProxy: process.env.TRUST_PROXY === '1' }));

server.on('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? `端口 ${port} 已被占用。关掉占用它的程序，或者在项目根目录新建 .env 文件，写一行 PORT=3001 换个端口。`
    : error);
  process.exit(1);
});

server.listen(port, host, async () => {
  const admin = await accounts.ensureAdmin();
  console.log(`\n网站已启动：http://localhost:${port}\n按 Ctrl+C 停止。`);
  if (admin) {
    console.log(`\n已创建管理员账号，初始密码只显示这一次：\n\n  账号  ${admin.user.name}\n  密码  ${admin.password}\n`);
  }
  if (content.historyProblem) console.log(`\n注意：保存时不会留下修改历史（${content.historyProblem}）。`);
});
