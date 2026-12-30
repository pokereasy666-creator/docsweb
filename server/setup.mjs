// 目录和设置，启动后端和重置密码共用。
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`需要 Node.js 22.13 或更高版本，现在是 ${process.version}。请到 https://nodejs.org 下载 LTS 版安装。`);
  process.exit(1);
}

// 设置写在项目根目录的 .env 里，没有这个文件就用默认值
try { process.loadEnvFile(path.join(root, '.env')); } catch (error) { if (error.code !== 'ENOENT') throw error; }

const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');
mkdirSync(dataDir, { recursive: true, mode: 0o700 }); // 里面有密码哈希，不让其他系统用户读
export const databaseFile = path.join(dataDir, 'docsweb.db');
