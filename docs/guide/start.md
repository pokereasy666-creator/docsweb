# 1 预览与配置

## 本地预览

需要 Node.js 22.13 或更高版本。在项目根目录执行：

```bash
npm start
```

打开 `http://localhost:3000`。没有构建步骤，改完 Markdown 刷新浏览器就能看到结果。

第一次启动时，终端会显示管理员的初始密码，用它登录后可以直接在网页上编辑，见 [在线编辑](edit.md)。

只想预览、不想装 Node.js 的话，用 Python 也可以：

```bash
python -m http.server 3000 -d docs
```

> [!NOTE]
> 不能直接双击打开 `index.html`。页面要通过 HTTP 读取 Markdown 文件，浏览器禁止 `file://` 页面这样做。

## 目录结构

```text
docs/
├── index.html        站点配置
├── _sidebar.md       侧边栏目录
├── README.md         首页，下方的文档列表自动生成
├── foc/              FOC 算法基础，图片在 foc/img/
├── guide/            使用说明
├── assets/
│   ├── style.css     主题样式
│   ├── theme.js      浅色 / 深色切换
│   ├── plugins.js    公式、图注、文档切换、章节折叠、翻页
│   ├── editor.js     在线编辑的界面（样式在 editor.css）
│   ├── editor-account.js  用后端打开时：账号登录
│   └── editor-github.js   线上网站：GitHub 令牌登录
└── vendor/           第三方库和字体，不要手改
```

## 常用配置

| 想改什么 | 在哪里改 |
| --- | --- |
| 站点名称 | `docs/index.html` 里的 `name`、`pageTitleFormatter` 和 `<title>` |
| 换成图片 logo | 把 `name` 改成不带标签的纯文字，例如 `name: '我的文档'`，再加一行 `logo: 'assets/logo.svg'` |
| 主题色、字体、字号、正文宽度 | `docs/assets/style.css` 开头的变量 |
| 深色模式的颜色 | 同一个文件里 `data-theme='dark'` 下面的变量 |
| 侧边栏里显示当前页的几级标题 | `docs/index.html` 里的 `subMaxLevel`，`0` 表示不显示 |
