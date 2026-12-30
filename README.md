# docsweb

用 Markdown 写的文档网站，基于 [Docsify](https://docsify.js.org) 5。没有构建步骤，没有后端，可以登录后直接在网页上编辑。

线上地址：<https://pokereasy666-creator.github.io/docsweb/>

- [目录结构](#目录结构)
- [部署步骤](#部署步骤)：从零部署一份到 GitHub Pages
- [更新内容](#更新内容)：部署好之后怎么改
- [绑定自己的域名](#绑定自己的域名)
- [部署到其他地方](#部署到其他地方)：自己的服务器、Cloudflare Pages 等
- [常见问题](#常见问题)
- [升级第三方库](#升级第三方库)

## 目录结构

```text
docs/                 网站的全部文件，部署的就是这个目录
├── index.html        站点配置：站名、搜索、在线编辑
├── _sidebar.md       目录，最外层每一项是一个独立文档
├── README.md         首页
├── foc/              FOC 算法基础
├── guide/            使用说明
├── assets/           样式和功能脚本
├── vendor/           第三方库和字体，不要手改
└── .nojekyll         空文件，不能删
scripts/vendor.mjs    把第三方库复制到 docs/vendor/
```

## 部署步骤

本仓库已经部署好，只想改内容请直接看[更新内容](#更新内容)。下面是从零部署一份新网站的完整过程。

### 1. 准备

- 一个 [GitHub](https://github.com) 账号，邮箱已验证。
- 安装 [Git](https://git-scm.com)。
- 安装 [Node.js](https://nodejs.org) 20.11 或更高版本，只用于本地预览。

第一次用 Git 的话，先设置提交时的署名。公开仓库里，名字和邮箱所有人都能看到：

```bash
git config --global user.name "你的名字"
```

```bash
git config --global user.email "你的邮箱"
```

### 2. 下载并在本地预览

```bash
git clone https://github.com/pokereasy666-creator/docsweb.git
```

```bash
cd docsweb
```

```bash
npm install
```

```bash
npm start
```

用浏览器打开终端里显示的地址，一般是 `http://localhost:3000`，端口被占用时会自动换一个。按 `Ctrl+C` 停止。

### 3. 修改站点配置

打开 `docs/index.html`，修改下面几处：

| 配置 | 说明 |
| --- | --- |
| `<title>` 和 `<meta name="description">` | 网站标题和简介 |
| `name` | 侧边栏顶部的站名 |
| `pageTitleFormatter` | 浏览器标签页标题的后缀 |
| `editor` | 在线编辑保存到哪里，**必须改成你自己的仓库** |

```js
editor: { repo: '你的用户名/你的仓库名', branch: 'main', dir: 'docs' },
```

`repo` 不改的话，在线编辑会去写原来的仓库，保存时提示没有权限。不需要在线编辑就删掉这一行。

### 4. 推送到自己的 GitHub 仓库

1. 在 GitHub 上[新建仓库](https://github.com/new)。选 **Public**，私有仓库使用 Pages 需要付费套餐。不要勾选添加 README、`.gitignore` 或许可证，保持仓库为空。
2. 把远程地址换成新仓库：

   ```bash
   git remote set-url origin https://github.com/你的用户名/你的仓库名.git
   ```

3. 提交并推送：

   ```bash
   git add -A
   ```

   ```bash
   git commit -m "修改站点配置"
   ```

   ```bash
   git push -u origin main
   ```

第一次推送需要登录 GitHub。Windows 版 Git 会弹出浏览器登录；没有弹出时，安装 [GitHub CLI](https://cli.github.com)，执行 `gh auth login` 登录后再推送。

### 5. 开启 GitHub Pages

1. 打开新仓库的 **Settings**，在左侧点 **Pages**。
2. **Source** 选 **Deploy from a branch**。
3. **Branch** 选 `main`，旁边的目录从 `/(root)` 改成 `/docs`。
4. 点 **Save**。

目录一定要选 `/docs`，否则打开的是这份说明，不是文档网站。

### 6. 检查上线结果

在仓库的 **Actions** 页等 `pages build and deployment` 变成绿色对勾，一般需要一两分钟。然后打开：

```text
https://你的用户名.github.io/你的仓库名/
```

逐项确认：

- [ ] 侧边栏显示目录，点章节能跳转
- [ ] 公式和图片正常显示
- [ ] 搜索能找到内容
- [ ] 侧边栏最下面有“登录后编辑”

### 7. 开启在线编辑

网站没有后端，在线编辑用你自己的 GitHub 令牌直接向仓库提交。

1. 点侧边栏最下面的 **登录后编辑**，再点 **打开令牌创建页**。名称、90 天有效期和权限（Contents: Read and write）已经填好。
2. **Repository access** 选 **Only select repositories**，再选中你的仓库。
3. 点 **Generate token**，复制令牌，粘贴回网站并登录。
4. 点 **编辑本页**，改一个字后保存。右上角从“正在发布”变成“已上线”，就说明整条流程通了。

令牌相当于这个仓库的写入密码，不要写进文件，也不要发给别人。

需要多人编辑时，不要共用令牌：

1. 在仓库的 **Settings → Collaborators** 里添加对方，对方接受邀请。
2. 对方在自己的账号里创建 [classic 令牌](https://github.com/settings/tokens/new)，只勾选 `public_repo`，再粘贴到网站登录。GitHub 目前不允许协作者使用登录窗口里链接的那种细粒度令牌。

classic 令牌能写入对方账号有权限的所有公开仓库，泄露后影响更大，建议设置较短的有效期。

## 更新内容

**在网页上改**：登录后点“编辑本页”或“编辑侧边栏”，详见[在线编辑](docs/guide/edit.md)。

**在电脑上改**：先拿到最新版本，因为网页上的修改也会进入 `main`。

```bash
git pull
```

用 `npm start` 预览，改完后依次执行：

```bash
git add -A
```

```bash
git commit -m "更新文档"
```

```bash
git push
```

两种方式都是提交到 `main` 后自动上线，一般需要一两分钟。写法见[写作语法](docs/guide/writing.md)和[编辑侧边栏](docs/guide/sidebar.md)。

改错了可以撤销某一次提交，提交号在 GitHub 仓库的 **Commits** 页查看：

```bash
git revert --no-edit 提交号
```

```bash
git push
```

## 绑定自己的域名

以 `docs.example.com` 为例，顺序不要颠倒：

1. 在仓库的 **Settings → Pages → Custom domain** 填 `docs.example.com`，点 **Save**。GitHub 会往仓库提交一个 `CNAME` 文件，之后在电脑上修改前先执行 `git pull`。
2. 在域名服务商那里添加一条 `CNAME` 记录，主机记录填 `docs`，记录值填 `你的用户名.github.io`，不带仓库名。
3. 等解析生效后，回到 **Pages** 页勾选 **Enforce HTTPS**。这个选项最长可能要等 24 小时才能勾选。

## 部署到其他地方

`docs/` 是纯静态目录，放到任何静态服务器上都能运行。页面地址使用 `#/` 形式，不需要配置重写规则。

### Cloudflare Pages、Vercel、Netlify

在平台上导入 GitHub 仓库，构建命令留空，输出目录填 `docs`。之后每次提交到 `main` 都会自动部署，在线编辑同样可用。

### 自己的服务器

以 Ubuntu 或 Debian 上的 Nginx 为例。服务器在中国大陆并使用域名时，需要先完成 ICP 备案。

1. 安装 Git 和 Nginx：

   ```bash
   sudo apt update && sudo apt install -y git nginx cron
   ```

2. 下载网站：

   ```bash
   sudo git clone https://github.com/你的用户名/你的仓库名.git /var/www/docsweb
   ```

3. 新建 `/etc/nginx/conf.d/docsweb.conf`，写入：

   ```nginx
   server {
       listen 80;
       server_name docs.example.com;
       root /var/www/docsweb/docs;
       index index.html;
       charset utf-8;

       # 每次都向服务器确认有没有新版本，更新后访客不会看到旧内容
       location ~ \.(html|md)$ {
           add_header Cache-Control no-cache;
       }
   }
   ```

4. 检查配置并生效：

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

5. 设置每 5 分钟从 GitHub 拉取一次。在线编辑只提交到 GitHub，不做这一步，服务器上的内容不会更新：

   ```bash
   echo '*/5 * * * * root git -C /var/www/docsweb pull -q --ff-only' | sudo tee /etc/cron.d/docsweb
   ```

6. 开启 HTTPS。登录在线编辑要输入令牌，不要在没有 HTTPS 的网站上使用：

   ```bash
   sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d docs.example.com
   ```

不要在服务器上直接改文件，否则自动拉取会因为冲突而停止。

## 常见问题

| 现象 | 原因和处理 |
| --- | --- |
| 打开后看到的是这份说明 | Pages 的目录选成了 `/(root)`，改成 `/docs` |
| 页面是 404 | 首次部署还没完成，到 **Actions** 页查看进度；或者网址里漏了仓库名 |
| 有正文，没有侧边栏 | `docs/.nojekyll` 被删了，GitHub 会忽略下划线开头的 `_sidebar.md`。新建一个同名空文件并提交 |
| 更新后还是旧内容 | 浏览器最多缓存 10 分钟，强制刷新即可（Windows `Ctrl+F5`，Mac `Cmd+Shift+R`） |
| 搜不到刚加的内容 | 搜索索引缓存 1 小时；另外只有侧边栏里列出的页面才会被搜索到 |
| 直接双击 `index.html` 打不开 | 浏览器禁止本地文件读取 Markdown，要用 `npm start` 预览 |
| 在线编辑提示没有写入权限 | 令牌没选中这个仓库，或者 Contents 不是 Read and write；也可能是 `editor.repo` 没改 |
| 在线编辑提示令牌无效或已过期 | 点“退出编辑”，重新创建令牌后登录 |
| `git push` 被拒绝，提示 `fetch first` | 有人在网页上改过内容。先执行 `git pull --rebase`，再推送 |

## 升级第三方库

第三方库和字体都放在 `docs/vendor/`，不依赖外部 CDN。升级时先改 `package.json` 里的版本号，再执行：

```bash
npm install
```

```bash
npm run vendor
```

在本地预览确认正常后再提交。
