// 忘记密码时重置：npm run password 账号
import { databaseFile } from './setup.mjs';

const { openAccounts } = await import('./accounts.mjs');

const name = process.argv[2] ?? 'admin';
const accounts = openAccounts(databaseFile);
const password = await accounts.recover(name);
if (password) {
  console.log(`\n账号 ${name} 的新密码：${password}\n登录后会要求改成自己的密码。\n`);
} else {
  const names = accounts.list().map(user => user.name);
  console.error(`没有账号 ${name}。${names.length ? `现有账号：${names.join('、')}` : '还没有任何账号，先执行 npm start。'}`);
  process.exitCode = 1;
}
accounts.close();
