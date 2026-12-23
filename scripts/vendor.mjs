// 把前端依赖从 node_modules 复制到 docs/vendor，站点运行时不依赖 CDN。
// 升级依赖：改 package.json 版本号 → npm install → npm run vendor
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';

const from = new URL('../node_modules/', import.meta.url);
const to = new URL('../docs/vendor/', import.meta.url);

// 需要高亮的语言。clike / markup / css / javascript 已内置在 docsify 里。
// 顺序有意义：cpp 依赖 c。增删后要同步修改 docs/index.html 里的 <script>。
const languages = ['c', 'cpp', 'python', 'matlab', 'bash', 'json', 'markdown'];

const files = {
  'docsify/dist/docsify.min.js': 'docsify/docsify.min.js',
  'docsify/dist/themes/core.min.css': 'docsify/core.min.css',
  'docsify/dist/plugins/search.min.js': 'docsify/search.min.js',
  'docsify/dist/plugins/zoom-image.min.js': 'docsify/zoom-image.min.js',
  'docsify/LICENSE': 'docsify/LICENSE',
  'docsify-copy-code/dist/docsify-copy-code.min.js': 'docsify-copy-code/docsify-copy-code.min.js',
  'docsify-copy-code/LICENSE': 'docsify-copy-code/LICENSE',
  'katex/dist/katex.min.js': 'katex/katex.min.js',
  'katex/dist/katex.min.css': 'katex/katex.min.css',
  'katex/LICENSE': 'katex/LICENSE',
  'prismjs/LICENSE': 'prismjs/LICENSE',
};

for (const lang of languages) {
  files[`prismjs/components/prism-${lang}.min.js`] = `prismjs/prism-${lang}.min.js`;
}

// 浏览器都支持 woff2，katex.min.css 里列出的 woff / ttf 后备格式不会被请求。
for (const font of readdirSync(new URL('katex/dist/fonts/', from))) {
  if (font.endsWith('.woff2')) files[`katex/dist/fonts/${font}`] = `katex/fonts/${font}`;
}

rmSync(to, { recursive: true, force: true });
for (const [src, dest] of Object.entries(files)) {
  const target = new URL(dest, to);
  mkdirSync(new URL('.', target), { recursive: true });
  cpSync(new URL(src, from), target);
}
console.log(`已复制 ${Object.keys(files).length} 个文件到 docs/vendor`);
