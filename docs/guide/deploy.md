# 4 部署上线

`docs/` 是纯静态目录，没有构建步骤，放到任何静态服务器上都能运行。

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

把 `docs/` 里的文件复制到网站目录即可。Nginx 示例：

```nginx
server {
    listen 80;
    server_name docs.example.com;
    root /var/www/docs;
    index index.html;
    charset utf-8;
}
```

页面地址使用 `#/` 形式，不需要配置重写规则。

## 更新后访客看到旧内容

浏览器和 CDN 会缓存 Markdown 文件，强制刷新即可。搜索索引在访客浏览器里缓存 1 小时，时长由 `docs/index.html` 里的 `maxAge` 控制。
