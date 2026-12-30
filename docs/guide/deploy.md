# 4 部署上线

`docs/` 是纯静态目录，没有构建步骤，放到任何静态服务器上都能运行。需要账号登录时，要放到能运行 Node.js 的服务器上。

## GitHub Pages

1. 把代码推送到 GitHub。
2. 打开仓库的 **Settings → Pages**。
3. **Source** 选 **Deploy from a branch**，分支选主分支，目录选 `/docs`，保存。

几分钟后可以通过 `https://用户名.github.io/仓库名/` 访问。私有仓库使用 Pages 需要付费套餐。

> [!IMPORTANT]
> 不要删除 `docs/.nojekyll`。没有这个空文件，GitHub 会忽略下划线开头的 `_sidebar.md`，侧边栏会消失。

## Cloudflare Pages、Vercel、Netlify

导入仓库后，构建命令留空，输出目录填 `docs`。

## 自己的服务器

在服务器上运行后端，任何地方都能用账号登录编辑。步骤比较多，写在项目根目录的 `README.md` 里：安装 Node.js 22.13 或更高版本，让后端开机自动运行，再用 Nginx 转发并开启 HTTPS。

> [!WARNING]
> 没有 HTTPS 时密码是明文传输的，不要在这样的网站上登录。

只需要展示、不需要账号登录的话，把 `docs/` 里的文件复制到任何静态网站目录即可。页面地址使用 `#/` 形式，不需要配置重写规则。

## 更新后访客看到旧内容

浏览器和 CDN 会缓存 Markdown 文件，强制刷新即可。搜索索引在访客浏览器里缓存 1 小时，时长由 `docs/index.html` 里的 `maxAge` 控制。
