# docsweb

用 Markdown 写的文档网站，基于 [Docsify](https://docsify.js.org) 5。没有构建步骤，登录后可以直接在网页上编辑。

线上地址：<https://pokereasy666-creator.github.io/docsweb/>

同一套文件有两种运行方式，网站会自动识别：

| | 带后端 | 纯静态 |
| --- | --- | --- |
| 怎么运行 | 在电脑或服务器上执行 `npm start` | GitHub Pages 等静态托管 |
| 编辑时怎么登录 | 账号和密码 | GitHub 令牌 |
| 保存到哪里 | 本机的 `docs/`，并提交到本机的 Git | 直接提交到 GitHub |
| 别人什么时候看到 | 立刻 | 一两分钟后 |

- [用账号登录编辑](#用账号登录编辑)：运行后端、管理账号、发布到线上
- [目录结构](#目录结构)
- [部署步骤](#部署步骤)：从零部署一份到 GitHub Pages
- [更新内容](#更新内容)：部署好之后怎么改
- [绑定自己的域名](#绑定自己的域名)
- [部署到其他地方](#部署到其他地方)：自己的服务器、Cloudflare Pages 等
- [常见问题](#常见问题)
- [升级第三方库](#升级第三方库)

## 用账号登录编辑

### 第一次启动

需要 [Node.js](https://nodejs.org) 22.13 或更高版本，以及 [Git](https://git-scm.com)。不需要 `npm install`，在项目根目录执行：

```bash
npm start
```

终端会显示网址，以及管理员账号 `admin` 的初始密码。**初始密码只显示这一次。**

1. 打开 `http://localhost:3000`，点侧边栏最下面的 **登录后编辑**。
2. 用 `admin` 和初始密码登录，按提示改成自己的密码。
3. 右上角出现 **编辑本页**、**编辑侧边栏** 和 **账号**，就可以编辑了。

编辑时终端要一直开着，按 `Ctrl+C` 停止。

### 管理账号

别人不能自己注册，账号由管理员创建。点右上角的 **账号**：

- **创建**：填账号名，网站会生成初始密码，把它发给对方。对方第一次登录后必须改成自己的密码。
- **重置密码**：对方忘记密码时用，会生成新的初始密码。
- **停用**：对方立刻退出登录，之后不能再编辑。以前的修改记录会保留。

勾选“管理员”的账号也能管理其他账号，普通账号只能编辑内容。

管理员自己忘记密码时，在项目根目录执行下面的命令，`admin` 换成要重置的账号：

```bash
npm run password admin
```

### 修改历史

每次保存都会在本机提交一次 Git，作者是登录的账号。查看谁改了什么：

```bash
git log --stat -- docs
```

### 发布到线上

后端保存的内容只在本机，线上的 GitHub Pages 不会变。要发布时执行：

```bash
git pull --rebase
```

```bash
git push
```

提交记录会一起公开，其中包含账号名。不想公开真名的话，创建账号时用代号。

### 设置

默认只有这台电脑能打开。需要改设置时，在项目根目录新建 `.env` 文件，一行写一项，重启后生效：

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 端口 |
| `HOST` | `127.0.0.1` | 改成 `0.0.0.0` 后，同一网络里的其他设备也能打开。密码会明文传输，只在信任的网络里这样用 |
| `TRUST_PROXY` | 空 | 放在 Nginx 后面时设为 `1`，见[自己的服务器](#自己的服务器) |
| `DATA_DIR` | `data` | 账号数据库放在哪个目录 |

`data/` 不在 Git 里，需要单独备份。它丢了只影响账号，不影响文档内容：重新启动会再创建一个 `admin`。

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
server/               后端：账号登录、读写内容，不依赖第三方包
data/                 账号数据库，第一次启动时生成，不会提交到 Git
test/                 后端测试，用 npm test 运行
scripts/vendor.mjs    把第三方库复制到 docs/vendor/
```

## 部署步骤

本仓库已经部署好，只想改内容请直接看[更新内容](#更新内容)。下面是从零部署一份新网站的完整过程。

### 1. 准备

- 一个 [GitHub](https://github.com) 账号，邮箱已验证。
- 安装 [Git](https://git-scm.com)。
- 安装 [Node.js](https://nodejs.org) 22.13 或更高版本，用于本地预览和编辑。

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
npm start
```

用浏览器打开 `http://localhost:3000`，按 `Ctrl+C` 停止。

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

`repo` 不改的话，线上的在线编辑会去写原来的仓库，保存时提示没有权限。只想用账号编辑，就删掉这一行，线上不再显示登录入口。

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

### 7. 开启线上的在线编辑

GitHub Pages 不能运行后端，所以线上用你自己的 GitHub 令牌登录，直接向仓库提交。用账号登录见[用账号登录编辑](#用账号登录编辑)。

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

**在线上网站改**：用 GitHub 令牌登录后点“编辑本页”或“编辑侧边栏”，详见[在线编辑](docs/guide/edit.md)。

**在本机用账号改**：见[用账号登录编辑](#用账号登录编辑)，改完要推送才会上线。

**在电脑上直接改文件**：先拿到最新版本，因为网页上的修改也会进入 `main`。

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

提交到 GitHub 的 `main` 后自动上线，一般需要一两分钟。写法见[写作语法](docs/guide/writing.md)和[编辑侧边栏](docs/guide/sidebar.md)。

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

`docs/` 是纯静态目录，放到任何静态服务器上都能运行。页面地址使用 `#/` 形式，不需要配置重写规则。要用账号登录编辑，就得放到能运行 Node.js 的服务器上。

### Cloudflare Pages、Vercel、Netlify

在平台上导入 GitHub 仓库，构建命令留空，输出目录填 `docs`。之后每次提交到 `main` 都会自动部署，在线编辑同样可用。

### 自己的服务器

把后端放到服务器上，任何地方都能用账号登录编辑，保存后所有人立刻看到。以 Ubuntu 或 Debian 为例。服务器在中国大陆并使用域名时，需要先完成 ICP 备案。

1. 安装 Git 和 Nginx，再按 [Node.js 官网](https://nodejs.org/en/download)的说明安装 22.13 或更高版本。系统软件源里的 Node.js 往往太旧，装好后用 `node -v` 确认：

   ```bash
   sudo apt update && sudo apt install -y git nginx
   ```

2. 新建一个专门运行网站的系统用户，并用它下载项目：

   ```bash
   sudo useradd --system --create-home --home-dir /srv/docsweb docsweb
   ```

   ```bash
   sudo -u docsweb git clone https://github.com/你的用户名/你的仓库名.git /srv/docsweb/site
   ```

3. 新建 `/srv/docsweb/site/.env`，告诉后端它在 Nginx 后面：

   ```ini
   TRUST_PROXY=1
   ```

4. 新建 `/etc/systemd/system/docsweb.service`，让后端开机自动运行：

   ```ini
   [Unit]
   Description=docsweb
   After=network.target

   [Service]
   User=docsweb
   WorkingDirectory=/srv/docsweb/site
   ExecStart=/usr/bin/env node --disable-warning=ExperimentalWarning server/index.mjs
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

   ```bash
   sudo systemctl enable --now docsweb
   ```

5. 新建 `/etc/nginx/conf.d/docsweb.conf`：

   ```nginx
   server {
       listen 80;
       server_name docs.example.com;
       client_max_body_size 64m;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_set_header Host $http_host;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```

6. 开启 HTTPS。没有 HTTPS 时密码是明文传输的，**这一步做完之前不要登录**：

   ```bash
   sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d docs.example.com
   ```

7. 查看管理员的初始密码，然后打开网站登录：

   ```bash
   sudo journalctl -u docsweb
   ```

之后内容以服务器上的为准，记得定期备份 `/srv/docsweb/site`，里面包括文档、修改历史和账号数据库。

电脑上已有的账号不会自动带过去。想沿用的话，停掉两边的后端，把 `data/` 目录复制到服务器，再把所有者改成 `docsweb`。

## 常见问题

| 现象 | 原因和处理 |
| --- | --- |
| 打开后看到的是这份说明 | Pages 的目录选成了 `/(root)`，改成 `/docs` |
| 页面是 404 | 首次部署还没完成，到 **Actions** 页查看进度；或者网址里漏了仓库名 |
| 有正文，没有侧边栏 | `docs/.nojekyll` 被删了，GitHub 会忽略下划线开头的 `_sidebar.md`。新建一个同名空文件并提交 |
| 更新后还是旧内容 | 浏览器最多缓存 10 分钟，强制刷新即可（Windows `Ctrl+F5`，Mac `Cmd+Shift+R`） |
| 搜不到刚加的内容 | 搜索索引缓存 1 小时；另外只有侧边栏里列出的页面才会被搜索到 |
| 直接双击 `index.html` 打不开 | 浏览器禁止本地文件读取 Markdown，要用 `npm start` 预览 |
| 启动时提示端口已被占用 | 关掉占用端口的程序，或者在 `.env` 里写 `PORT=3001` 换一个 |
| 启动时提示 `bad option` 或需要更高版本 | Node.js 太旧，到官网安装 LTS 版 |
| 提示密码错误次数太多 | 等 15 分钟，或者重启后端 |
| 账号登录后保存，线上没有变化 | 后端只保存到本机，还要[推送](#发布到线上) |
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
