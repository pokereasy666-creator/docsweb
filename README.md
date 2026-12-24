# docsweb

用 Markdown 写的文档站点，基于 [Docsify](https://docsify.js.org) 5，没有构建步骤。

```bash
npm install
npm start      # http://localhost:3000
```

- 内容在 `docs/`，目录在 `docs/_sidebar.md`，站点配置在 `docs/index.html`。
- 登录后可以直接在网站上编辑正文和侧边栏，见 `docs/guide/edit.md`。
- 写作语法和部署方法见 `docs/guide/`，也显示在站点的“本站使用说明”分组里。
- `docs/vendor/` 由 `npm run vendor` 从 `node_modules` 生成。升级依赖时改 `package.json` 的版本号，重新安装后再执行一次。
