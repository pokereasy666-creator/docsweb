/* 在线编辑：登录后可以直接在网站上改正文和侧边栏，保存就是向 GitHub 提交一次。
 *
 * 没有后端。浏览器拿着编辑者自己的 GitHub 令牌直接调用 GitHub API，
 * 能不能写入由 GitHub 判断，令牌只发给 api.github.com。
 *
 * 必须在 docsify.min.js 之前加载。仓库和分支在 index.html 的 editor 配置里。
 */
(() => {
  const config = window.$docsify;
  if (!config.editor) return;

  const { repo, branch, dir } = config.editor;
  const SIDEBAR = '_sidebar.md';
  let vm; // Docsify 实例，插件初始化时赋值

  // ---------- 小工具 ----------

  /** h('button', { class: 'x', onclick }, '文字', 子元素) */
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key in el) el[key] = value;
      else el.setAttribute(key, value);
    }
    el.append(...children.filter(c => c != null && c !== false));
    return el;
  }

  // 隐私模式等场景下存储可能不可用，读写都不能让页面报错
  const store = {
    get(key, area = localStorage) {
      try { return JSON.parse(area.getItem(`docsweb.${key}`)); } catch { return null; }
    },
    set(key, value, area = localStorage) {
      try { area.setItem(`docsweb.${key}`, JSON.stringify(value)); return true; } catch { return false; }
    },
    remove(key) {
      try {
        localStorage.removeItem(`docsweb.${key}`);
        sessionStorage.removeItem(`docsweb.${key}`);
      } catch { /* 忽略 */ }
    },
  };

  const pad = n => String(n).padStart(2, '0');

  /** 当前页面对应的文件，相对 docs/，例如 foc/clarke.md */
  function currentFile() {
    const path = decodeURIComponent(vm.route.path).replace(/^\//, '');
    if (path === '' || path.endsWith('/')) return `${path}README.md`;
    return path.endsWith('.md') ? path : `${path}.md`;
  }

  /** 侧边栏链接 → 文件；外部链接返回 null */
  function hrefToFile(href) {
    if (!href || /^(\w+:|\/\/|#)/.test(href)) return null;
    const path = href.replace(/[?#\s].*$/, '').replace(/^\//, '');
    if (path === '' || path.endsWith('/')) return `${path}README.md`;
    return path.endsWith('.md') ? path : `${path}.md`;
  }

  // ---------- GitHub ----------

  let token = null;
  try {
    token = store.get('token', sessionStorage) ?? store.get('token');
  } catch { /* 存储被禁用时按未登录处理 */ }

  // 新建文档后刷新，要直接打开正文编辑。只在页面加载时读一次：
  // 刷新之前旧页面还会触发一次导航，不能让它把标记用掉
  let editOnLoad = Boolean(token) && store.get('edit', sessionStorage);
  store.remove('edit');

  class ConflictError extends Error {}

  async function api(path, { method = 'GET', body, raw = false, auth = token } = {}) {
    let res;
    try {
      // 不发送 X-GitHub-Api-Version：它不在 GitHub 文档列出的跨域允许请求头里
      res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
        method,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${auth}`,
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw new Error('连接不上 GitHub，请检查网络后重试。');
    }
    if (res.ok) return raw ? res.blob() : res.json();

    const detail = await res.json().then(data => data.message, () => '');
    const error = new Error(
      res.status === 401 ? '令牌无效或已过期，请退出后重新登录。'
        : res.status === 403 && /rate limit/i.test(detail) ? 'GitHub 请求太频繁，请过几分钟再试。'
        : res.status === 403 || res.status === 404
          ? `令牌没有写入 ${repo} 的权限。创建令牌时要选中这个仓库，并把 Contents 设为 Read and write。（GitHub：${detail}）`
          : `GitHub 返回错误 ${res.status}：${detail}`,
    );
    error.status = res.status;
    throw error;
  }

  /** 分支最新状态：提交、目录树，以及 docs/ 下每个文件的 blob sha */
  async function snapshot() {
    const ref = await api(`/git/ref/heads/${branch}`);
    const commit = await api(`/git/commits/${ref.object.sha}`);
    const { tree, truncated } = await api(`/git/trees/${commit.tree.sha}?recursive=1`);
    // 清单不完整时会把已有文件当成新文件覆盖掉，宁可不让编辑
    if (truncated) throw new Error('仓库文件太多，GitHub 没有返回完整清单，无法在线编辑。');
    const files = new Map(
      tree
        .filter(item => item.type === 'blob' && item.path.startsWith(`${dir}/`))
        .map(item => [item.path.slice(dir.length + 1), item.sha]),
    );
    return { commit: commit.sha, tree: commit.tree.sha, files };
  }

  async function readText(sha) {
    const { content } = await api(`/git/blobs/${sha}`);
    const bytes = Uint8Array.from(atob(content.replace(/\s/g, '')), c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  /**
   * 把多个文件的改动放进同一个提交。
   * change = { path, base, text | base64 | remove }
   * base 是开始编辑时的 blob sha（null 表示当时不存在），对不上说明别人改过。
   */
  async function commitChanges(message, changes, retry = true) {
    const snap = await snapshot();
    const conflict = changes.find(c => (snap.files.get(c.path) ?? null) !== c.base);
    if (conflict) throw new ConflictError(conflict.path);

    const tree = await Promise.all(
      changes.map(async change => {
        const entry = { path: `${dir}/${change.path}`, mode: '100644', type: 'blob' };
        if (change.remove) return { ...entry, sha: null };
        if (change.text != null) return { ...entry, content: change.text };
        const blob = await api('/git/blobs', {
          method: 'POST',
          body: { content: change.base64, encoding: 'base64' },
        });
        return { ...entry, sha: blob.sha };
      }),
    );
    const newTree = await api('/git/trees', { method: 'POST', body: { base_tree: snap.tree, tree } });
    const commit = await api('/git/commits', {
      method: 'POST',
      body: { message, tree: newTree.sha, parents: [snap.commit] },
    });
    try {
      await api(`/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha: commit.sha } });
    } catch (error) {
      // 刚好有别的提交插进来：重新取最新状态再试一次，真有冲突会在上面抛出
      if (error.status === 422 && retry) return commitChanges(message, changes, false);
      throw error;
    }
  }

  // ---------- 保存之后、上线之前 ----------
  // GitHub Pages 要一两分钟才更新。这段时间编辑者看到的内容先用本机记下的版本，
  // 等线上文件变成一致后再撤掉。只影响编辑者自己的浏览器。

  const PENDING_TTL = 30 * 60 * 1000;

  function getPending() {
    const entries = Object.entries(store.get('pending') ?? {});
    return Object.fromEntries(entries.filter(([, item]) => Date.now() - item.at < PENDING_TTL));
  }

  function addPending(changes) {
    const pending = getPending();
    for (const { path, text, remove } of changes) {
      if (remove) delete pending[path];
      else pending[path] = { text, at: Date.now() }; // 图片没有 text，只记录路径
    }
    store.set('pending', pending);
  }

  config.routes = {
    ...config.routes,
    '/.*': () => getPending()[currentFile()]?.text,
  };

  /** 还没上线的图片直接从仓库取 */
  async function loadPendingImage(img) {
    const base = new URL('.', location.href.split('#')[0]).pathname;
    const path = decodeURIComponent(new URL(img.src).pathname).slice(base.length);
    if (!token || img.dataset.pending || !(path in getPending())) return;
    img.dataset.pending = path;
    const blob = await api(`/contents/${dir}/${path}?ref=${encodeURIComponent(branch)}`, { raw: true });
    img.src = URL.createObjectURL(new Blob([blob], { type: imageType(path) }));
  }

  async function watchDeploy(chip) {
    const deadline = Date.now() + 10 * 60 * 1000;
    while (Object.keys(getPending()).length) {
      chip.textContent = '正在发布，约需 1–2 分钟';
      chip.hidden = false;
      await Promise.all(
        Object.entries(getPending()).map(async ([path, item]) => {
          // cache: 'reload' 会顺便刷新浏览器缓存，撤掉本机版本后不会又看到旧内容
          const res = await fetch(path, { cache: 'reload' }).catch(() => null);
          if (!res?.ok || (item.text != null && (await res.text()) !== item.text)) return;
          const pending = getPending();
          if (pending[path]?.at !== item.at) return; // 期间又保存过
          delete pending[path];
          store.set('pending', pending);
        }),
      );
      if (!Object.keys(getPending()).length) {
        chip.textContent = '已上线';
        setTimeout(() => { chip.hidden = true; }, 5000);
        return;
      }
      if (Date.now() > deadline) {
        chip.textContent = '发布时间较长，可到 GitHub 的 Actions 页查看';
        return;
      }
      await new Promise(resolve => { setTimeout(resolve, 8000); });
    }
  }

  // ---------- 对话框 ----------

  let dirty = false;
  addEventListener('beforeunload', event => { if (dirty) event.preventDefault(); });

  function openDialog(className, label, ...children) {
    const dialog = h('dialog', { class: `ed-dialog ${className}`, 'aria-label': label }, ...children);
    // 不让 Docsify 的全局快捷键（/ 搜索、\ 收起侧边栏）响应对话框里的输入
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('close', () => { dirty = false; dialog.remove(); });
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }

  /** 对话框里的提示条，actions 是 [文字, 回调] 列表 */
  function setNotice(box, text, kind = 'info', actions = []) {
    box.className = `ed-notice ${kind}`;
    box.hidden = !text;
    box.replaceChildren(
      h('span', {}, text),
      ...actions.map(([label, onclick]) => h('button', { type: 'button', onclick }, label)),
    );
  }

  /** 保存公共流程：禁用按钮 → 提交 → 刷新页面；冲突时让编辑者选 */
  async function save({ button, notice, message, changes, reload, goto, edit, onConflict }) {
    const dialog = button.closest('dialog');
    dialog.inert = true; // 保存期间不能继续输入，否则刷新后会丢
    setNotice(notice, '正在保存…');
    try {
      await commitChanges(message, changes);
    } catch (error) {
      dialog.inert = false;
      button.focus();
      if (!(error instanceof ConflictError)) return setNotice(notice, error.message, 'error');
      if (onConflict) return onConflict();
      return setNotice(notice, `${error.message} 在你编辑期间被改过。`, 'error', [
        ['用我的版本覆盖', async () => {
          try {
            const { files } = await snapshot();
            changes.forEach(c => { c.base = files.get(c.path) ?? null; });
            // 要删除的文件已经不在了，就不用再删
            const rest = changes.filter(c => !(c.remove && c.base === null));
            await save({ button, notice, message, changes: rest, reload, goto });
          } catch (e) { setNotice(notice, e.message, 'error'); }
        }],
        ['放弃我的修改，载入最新版', reload],
      ]);
    }
    addPending(changes);
    changes.forEach(c => store.remove(`draft:${c.path}`));
    dirty = false;
    if (goto) location.hash = goto;
    if (edit) store.set('edit', true, sessionStorage); // 刷新后直接打开正文编辑
    // Docsify 会缓存目录和标题结构，刷新一次最可靠
    location.reload();
  }

  // ---------- 登录 ----------

  function openLogin() {
    const owner = repo.split('/')[0];
    const createUrl = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
      name: 'docsweb-edit',
      description: `在线编辑 ${repo}`,
      target_name: owner,
      expires_in: '90',
      contents: 'write',
    })}`;
    const notice = h('div', { hidden: true, role: 'status' });
    const input = h('input', {
      type: 'password', id: 'ed-token', required: true, autocomplete: 'off', placeholder: 'github_pat_…',
    });
    const remember = h('input', { type: 'checkbox' });
    const submit = h('button', { type: 'submit', class: 'primary' }, '登录');

    const form = h('form', {
      async onsubmit(event) {
        event.preventDefault();
        const value = input.value.trim();
        submit.disabled = true;
        setNotice(notice, '正在验证…');
        try {
          // 公开仓库用任何令牌都能读，所以写一个不被引用的 blob 来确认写权限，不会产生提交
          await api('/git/blobs', { method: 'POST', body: { content: 'login', encoding: 'utf-8' }, auth: value });
        } catch (error) {
          submit.disabled = false;
          return setNotice(notice, error.message, 'error');
        }
        store.set('token', value, remember.checked ? localStorage : sessionStorage);
        location.reload();
      },
    },
      h('h2', {}, '登录后编辑'),
      h('p', {}, '保存时网站会用你的 GitHub 令牌提交改动。令牌只存在这个浏览器里，只发给 GitHub。'),
      h('ol', {},
        h('li', {}, h('a', { href: createUrl, target: '_blank', rel: 'noopener' }, '打开令牌创建页'), '，名称和权限已经填好。'),
        h('li', {}, 'Repository access 选 ', h('b', {}, 'Only select repositories'), '，再选中 ', h('b', {}, repo.split('/')[1]), '。'),
        h('li', {}, '点页面底部的 ', h('b', {}, 'Generate token'), '，复制后粘贴到下面。'),
      ),
      h('label', { htmlFor: 'ed-token' }, 'GitHub 令牌'),
      input,
      h('label', { class: 'ed-check' }, remember, '在这台电脑上保持登录（公用电脑不要勾选）'),
      notice,
      h('div', { class: 'ed-actions' },
        h('button', { type: 'button', onclick: () => dialog.close() }, '取消'),
        submit,
      ),
    );
    const dialog = openDialog('ed-form ed-login', '登录后编辑', form);
    input.focus();
  }

  // ---------- 正文编辑 ----------

  const IMAGE_TYPES = {
    png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  };
  const imageType = path => IMAGE_TYPES[path.split('.').pop().toLowerCase().replace('jpeg', 'jpg')] ?? '';
  const MAX_IMAGE = 10 * 1024 * 1024;
  const images = new Map(); // 待上传的图片：路径 → { file, url }

  /** 用 Docsify 自己的编译器渲染预览，保证和正式页面一致 */
  function renderPreview(text, file) {
    const { compiler } = vm;
    const key = vm.router.parse().file;
    const { toc, cacheTOC } = compiler;
    const cached = cacheTOC[key];
    compiler.toc = []; // 编译会往这里登记标题，不能混进当前页的目录
    let html;
    try {
      html = compiler.compile(text) ?? '';
    } finally {
      compiler.toc = toc;
      cacheTOC[key] = cached;
    }
    // 先放进 template，换好待上传图片的地址再插入，避免产生 404 请求
    const template = document.createElement('template');
    template.innerHTML = html;
    const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
    template.content.querySelectorAll('img[data-origin]').forEach(img => {
      const image = images.get(folder + img.dataset.origin);
      if (image) img.src = image.url;
    });
    return template.content;
  }

  const toBase64 = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error(`读取 ${file.name} 失败`));
    reader.readAsDataURL(file);
  });

  async function openPageEditor(file = currentFile()) {
    const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
    const draftKey = `draft:${file}`;
    const isSidebar = file === SIDEBAR;
    let base = null;
    let original = '';

    const notice = h('div', { hidden: true, role: 'status' });
    const preview = h('div', { class: 'ed-preview markdown-section', 'aria-label': '预览' });
    const textarea = h('textarea', { class: 'ed-text', spellcheck: false, disabled: true, 'aria-label': 'Markdown 内容' });
    const saveButton = h('button', { type: 'button', class: 'primary', disabled: true, onclick: submit }, '保存');
    const picker = h('input', {
      type: 'file', accept: Object.values(IMAGE_TYPES).join(','), multiple: true, hidden: true,
      onchange() { addImages(picker.files); picker.value = ''; },
    });

    // ----- 插入 -----

    /** 替换选区。execCommand 能保留浏览器自带的撤销记录 */
    function insert(text, selectFrom, selectTo) {
      textarea.focus();
      const start = textarea.selectionStart;
      if (!document.execCommand('insertText', false, text)) {
        textarea.setRangeText(text, start, textarea.selectionEnd, 'end');
        textarea.dispatchEvent(new Event('input'));
      }
      if (selectFrom != null) textarea.setSelectionRange(start + selectFrom, start + selectTo);
    }
    const selected = () => textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
    const wrap = (before, after, placeholder) => {
      const text = selected() || placeholder;
      insert(before + text + after, before.length, before.length + text.length);
    };
    /** 插入独立段落，自动补足前面的空行 */
    const block = (text, placeholder) => {
      const before = textarea.value.slice(0, textarea.selectionStart);
      const gap = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      const at = placeholder ? text.indexOf(placeholder) + gap.length : gap.length + text.length;
      insert(gap + text, at, at + (placeholder?.length ?? 0));
    };

    const tools = [
      ['标题', '二级标题', () => block('## 标题\n\n', '标题')],
      ['加粗', '加粗（Ctrl+B）', () => wrap('**', '**', '加粗文字')],
      ['列表', '无序列表', () => block('- 第一项\n- 第二项\n\n', '第一项')],
      ['链接', '链接', () => {
        const text = selected() || '链接文字';
        insert(`[${text}](地址)`, text.length + 3, text.length + 5);
      }],
      ['图片', '上传图片，也可以直接粘贴或拖入', () => picker.click()],
      ['公式', '独立公式', () => block('$$\nE = mc^2\n$$\n\n', 'E = mc^2')],
      ['代码', '代码块', () => block('```cpp\n代码\n```\n\n', '代码')],
      ['表格', '表格', () => block('| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |\n\n', '列一')],
      ['提示框', '提示框', () => block('> [!NOTE]\n> 提示内容\n\n', '提示内容')],
    ];

    // ----- 图片 -----

    function addImages(fileList) {
      const files = [...fileList].filter(f => f.type.startsWith('image/'));
      const bad = files.filter(f => !Object.values(IMAGE_TYPES).includes(f.type) || f.size > MAX_IMAGE);
      if (bad.length) {
        setNotice(notice, `${bad.map(f => f.name).join('、')} 不能上传：只支持 10 MB 以内的 PNG、JPG、GIF、WebP、SVG。`, 'error');
      }
      files.filter(f => !bad.includes(f)).forEach((image, i) => {
        const ext = Object.keys(IMAGE_TYPES).find(key => IMAGE_TYPES[key] === image.type);
        const now = new Date();
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const page = file.slice(folder.length).replace(/\.md$/, '').toLowerCase();
        let name = `img/${page}-${stamp}.${ext}`;
        for (let n = i + 1; images.has(folder + name); n += 1) name = `img/${page}-${stamp}-${n}.${ext}`;
        images.set(folder + name, { file: image, url: URL.createObjectURL(image) });
        // 光标停在图片后面，不选中图注，否则连续插入时后一张会覆盖前一张
        block(`![图片说明](${name} '图注')\n\n`);
      });
    }
    const usedImages = () => [...images.keys()].filter(path => textarea.value.includes(path.slice(folder.length)));

    // ----- 预览与草稿 -----

    let timer;
    function update() {
      preview.replaceChildren(renderPreview(textarea.value, file));
    }
    function onInput() {
      dirty = textarea.value !== original;
      saveButton.disabled = !dirty;
      if (dirty) store.set(draftKey, { text: textarea.value, base, images: usedImages() });
      else store.remove(draftKey);
      clearTimeout(timer);
      timer = setTimeout(update, 150);
    }
    function setText(text) {
      textarea.value = text;
      textarea.disabled = false;
      textarea.setSelectionRange(0, 0);
      onInput();
      update();
    }

    async function load({ useDraft }) {
      setNotice(notice, '正在读取最新内容…');
      textarea.disabled = true;
      try {
        const { files } = await snapshot();
        base = files.get(file) ?? null;
        original = base ? await readText(base) : '';
        const draft = useDraft ? store.get(draftKey) : null;
        if (!draft) store.remove(draftKey);

        if (draft && draft.text !== original) {
          const lost = (draft.images ?? []).filter(path => !images.has(path) && !files.has(path));
          base = draft.base; // 草稿基于旧版本时，保存会走冲突流程
          setText(draft.text);
          setNotice(
            notice,
            `已恢复上次没保存的草稿。${lost.length ? `其中 ${lost.length} 张图片没有保留，需要重新插入。` : ''}`,
            'info',
            [['放弃草稿', () => load({ useDraft: false })]],
          );
        } else if (base) {
          setText(original);
          setNotice(notice, isSidebar ? '侧边栏里有可视化编辑认不出的写法，这里直接编辑 Markdown。' : '');
        } else {
          original = '# 新页面\n\n';
          setText(original);
          setNotice(notice, `${file} 还不存在，保存后会创建。`);
        }
        textarea.focus();
      } catch (error) {
        setNotice(notice, error.message, 'error', [['重试', () => load({ useDraft })]]);
      }
    }

    async function submit() {
      if (saveButton.disabled) return;
      if (!textarea.value.trim()) return setNotice(notice, '内容是空的。要删除页面，请到“编辑侧边栏”里操作。', 'error');
      const text = textarea.value.endsWith('\n') ? textarea.value : `${textarea.value}\n`;
      const title = isSidebar ? '侧边栏' : /^#\s+(.+)$/m.exec(text)?.[1] ?? file;
      let uploads;
      try {
        uploads = await Promise.all(usedImages().map(async path => (
          { path, base: null, base64: await toBase64(images.get(path).file) }
        )));
      } catch (error) {
        return setNotice(notice, error.message, 'error');
      }
      await save({
        button: saveButton,
        notice,
        message: `在线编辑：${title}`,
        changes: [{ path: file, base, text }, ...uploads],
        reload: () => load({ useDraft: false }),
      });
    }

    // ----- 事件 -----

    textarea.addEventListener('input', onInput);
    textarea.addEventListener('scroll', () => {
      const ratio = textarea.scrollTop / Math.max(1, textarea.scrollHeight - textarea.clientHeight);
      preview.scrollTop = ratio * (preview.scrollHeight - preview.clientHeight);
    });
    textarea.addEventListener('paste', event => {
      // 从 Word、网页复制时剪贴板里可能同时有文字和图片，有文字就按文字粘贴
      const { files, types } = event.clipboardData;
      if (!files.length || types.includes('text/plain')) return;
      event.preventDefault();
      addImages(files);
    });
    textarea.addEventListener('dragover', event => {
      if (event.dataTransfer.types.includes('Files')) event.preventDefault();
    });
    textarea.addEventListener('drop', event => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      addImages(event.dataTransfer.files);
    });
    preview.addEventListener('click', event => {
      const link = event.target.closest('a');
      event.stopPropagation();
      if (link && link.target !== '_blank') event.preventDefault(); // 预览里不跳转
    });

    const toggle = h('button', {
      type: 'button', class: 'ed-toggle',
      onclick() {
        toggle.textContent = dialog.classList.toggle('show-preview') ? '继续编辑' : '预览';
      },
    }, '预览');

    const dialog = openDialog('ed-page', `编辑 ${file}`,
      h('header', {},
        h('b', { class: 'ed-path' }, file),
        toggle,
        h('button', { type: 'button', onclick: () => dialog.close() }, '关闭'),
        saveButton,
      ),
      !isSidebar && h('div', { class: 'ed-tools', role: 'toolbar', 'aria-label': '插入' },
        ...tools.map(([label, title, onclick]) => h('button', { type: 'button', title, onclick }, label)),
        picker,
      ),
      notice,
      h('div', { class: 'ed-panes' }, textarea, preview),
    );
    dialog.addEventListener('close', () => clearTimeout(timer));
    dialog.addEventListener('keydown', event => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 's') { event.preventDefault(); submit(); }
      if (key === 'b' && event.target === textarea) { event.preventDefault(); wrap('**', '**', '加粗文字'); }
    });
    await load({ useDraft: true });
  }

  // ---------- 侧边栏编辑 ----------

  /** _sidebar.md → 树。有认不出的内容就返回 null，改用纯文本编辑，避免丢东西 */
  function parseSidebar(text) {
    const roots = [];
    const stack = [];
    let divider = false;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        divider = true;
        stack.length = 0;
        continue;
      }
      const match = /^(\s*)[-*+]\s+(.*?)\s*$/.exec(line);
      if (!match) return null;
      const indent = match[1].replace(/\t/g, '    ').length;
      while (stack.length && stack.at(-1).indent >= indent) stack.pop();
      const link = /^\[(.*)\]\((.*)\)$/.exec(match[2]);
      const node = { title: link ? link[1] : match[2], href: link ? link[2] : null, children: [] };
      const parent = stack.at(-1)?.node;
      if (!parent) {
        node.divider = divider; // 这个分组前面有没有分隔线
        divider = false;
      }
      (parent?.children ?? roots).push(node);
      stack.push({ indent, node });
    }
    return roots;
  }

  function serializeSidebar(roots) {
    const lines = [];
    const walk = (nodes, depth) => nodes.forEach(node => {
      if (depth === 0 && node.divider && lines.length) lines.push('', '---', '');
      const href = node.file ? `/${node.file}` : node.href;
      lines.push(`${'  '.repeat(depth)}- ${href == null ? escapeMarker(node.title) : `[${node.title}](${href})`}`);
      walk(node.children, depth + 1);
    });
    walk(roots, 0);
    return `${lines.join('\n')}\n`;
  }

  const isGroupNode = node => node.href == null && !node.file;
  const flatten = nodes => nodes.flatMap(node => [node, ...flatten(node.children)]);

  // 没有链接的标题如果以“1. ”“- ”“# ”开头，会被当成列表或标题，要转义
  const escapeMarker = title => title.replace(/^(\d*)([.)#>+*-])(?=\s)/, '$1\\$2');
  // 标题写在 [ ] 里，方括号要转义
  const showTitle = title => title.replace(/^(\d*)\\([.)#>+*-])(?=\s)/, '$1$2').replace(/\\([[\]])/g, '$1');
  const storeTitle = value => value.trim().replace(/[[\]]/g, '\\$&');

  /** 页面属于哪个文档：先找目录里列出它的，没有就按文件夹找 */
  function findDocument(roots, file) {
    if (file === 'README.md') return null;
    const has = test => roots.find(root => isGroupNode(root)
      && flatten(root.children).some(node => test(hrefToFile(node.href) ?? '')));
    const folder = file.slice(0, file.lastIndexOf('/') + 1);
    return has(path => path === file) ?? (folder && has(path => path.startsWith(folder))) ?? null;
  }

  const FILE_RULE = /^(?:[A-Za-z0-9][\w-]*\/)*[A-Za-z0-9][\w-]*\.md$/;

  /** 在文档里只编辑该文档的目录；在首页编辑全部文档，可以排序和移除 */
  async function openSidebarEditor() {
    let roots = [];
    let scope = null; // 当前文档的节点；null 表示在首页，显示全部
    let files = new Map();
    let base = null;
    let original = '';
    let linkedBefore = new Set();

    const notice = h('div', { hidden: true, role: 'status' });
    const tree = h('div', { class: 'ed-tree' });
    const orphanBox = h('div', { class: 'ed-orphans', hidden: true });
    const removeFiles = h('input', { type: 'checkbox' });
    const saveButton = h('button', { type: 'button', class: 'primary', disabled: true, onclick: submit }, '保存');

    const linkedFiles = () => new Set(flatten(roots).map(n => n.file ?? hrefToFile(n.href)).filter(Boolean));
    const orphans = () => {
      const now = linkedFiles();
      return [...linkedBefore].filter(f => !now.has(f) && files.has(f) && f !== 'README.md');
    };

    function changed() {
      dirty = serializeSidebar(roots) !== original;
      saveButton.disabled = !dirty;
      const list = orphans();
      orphanBox.hidden = !list.length;
      orphanBox.replaceChildren(
        h('label', { class: 'ed-check' }, removeFiles,
          `同时删除已移出目录的页面文件：${list.slice(0, 5).join('、')}${list.length > 5 ? ` 等 ${list.length} 个` : ''}`),
        h('small', {}, '不勾选的话文件会保留，只是目录里看不到，知道网址的人仍能打开。'),
      );
    }

    // ----- 树操作。path 是从根到节点的 [所在列表, 下标] -----

    const swapRoots = (a, b) => {
      [roots[a], roots[b]] = [roots[b], roots[a]];
      // 分隔线属于位置，不跟着分组走
      [roots[a].divider, roots[b].divider] = [roots[b].divider, roots[a].divider];
    };

    /** 返回移动函数，不能移动时返回 null，按钮据此置灰 */
    function mover(path, step) {
      const [list, i] = path.at(-1);
      const target = list[i + step];
      if (path.length === 1) return target && !scope ? () => swapRoots(i, i + step) : null;
      if (target) return () => { [list[i], list[i + step]] = [target, list[i]]; };

      // 已经在这一层的头或尾：移出当前章节；在文档边缘则移到相邻文档
      const [upper, parentIndex] = path.at(-2);
      if (path.length > 2) {
        return () => upper.splice(parentIndex + (step > 0 ? 1 : 0), 0, ...list.splice(i, 1));
      }
      const next = roots[parentIndex + step];
      if (scope || !next || !isGroupNode(next)) return null;
      return () => {
        const [node] = list.splice(i, 1);
        if (step > 0) next.children.unshift(node);
        else next.children.push(node);
      };
    }

    function indenter(path) {
      const [list, i] = path.at(-1);
      return path.length > 1 && i > 0 ? () => list[i - 1].children.push(...list.splice(i, 1)) : null;
    }

    function outdenter(path) {
      if (path.length < 3) return null;
      const [list, i] = path.at(-1);
      const [upper, parentIndex] = path.at(-2);
      return () => upper.splice(parentIndex + 1, 0, ...list.splice(i, 1));
    }

    // ----- 新页面的文件名 -----

    function suggestFile(title, folder, node) {
      const taken = new Set([...files.keys(), ...flatten(roots).filter(n => n !== node).map(n => n.file)]);
      const words = title.toLowerCase().match(/[a-z][a-z0-9]*/g);
      const name = words?.join('-') ?? 'page';
      let result = `${folder}${name}.md`;
      for (let n = 2; taken.has(result); n += 1) result = `${folder}${name}-${n}.md`;
      return result;
    }

    function addPage(list, index) {
      const near = [...list.slice(0, index).reverse(), ...list.slice(index)]
        .map(n => n.file ?? hrefToFile(n.href)).find(f => f?.includes('/'));
      const folder = near ? near.slice(0, near.lastIndexOf('/') + 1) : 'pages/';
      const node = { title: '新页面', href: null, children: [], folder, auto: true };
      node.file = suggestFile(node.title, folder, node);
      list.splice(index, 0, node);
      render(node);
    }

    // ----- 渲染 -----

    function row(node, path) {
      const [list, i] = path.at(-1);
      const isGroup = path.length === 1 && isGroupNode(node);
      const label = showTitle(node.title);

      const title = h('input', {
        class: 'ed-title', value: label, 'aria-label': isGroup ? '文档标题' : '页面标题',
        oninput() {
          node.title = storeTitle(title.value);
          el.setAttribute('aria-label', title.value);
          if (node.auto) {
            node.file = suggestFile(title.value, node.folder, node);
            fileInput.value = node.file;
          }
          changed();
        },
      });
      const fileInput = node.file && h('input', {
        class: 'ed-file', value: node.file, spellcheck: false, 'aria-label': '文件路径', title: '新文件的路径，只能用英文字母、数字、- 和 _',
        oninput() {
          node.auto = false;
          node.file = fileInput.value.trim();
          changed();
        },
      });

      const act = (text, name, fn) => h('button', {
        type: 'button', title: name, 'aria-label': name, 'data-act': name, disabled: !fn,
        onclick() { fn(); render(node, name); },
      }, text);

      const addLabel = isGroup ? '在文档末尾加页面' : '在下方加页面';
      const el = h('div', {
        class: `ed-row${isGroup ? ' group' : ''}`, style: `--depth:${path.length - 1}`, role: 'group', 'aria-label': label,
      },
        title,
        fileInput ?? h('span', { class: 'ed-file' }, isGroup ? '文档' : node.href ?? '无链接'),
        h('span', { class: 'ed-row-actions' },
          act('↑', '上移', mover(path, -1)),
          act('↓', '下移', mover(path, 1)),
          act('←', '提高一级', outdenter(path)),
          act('→', '降低一级', indenter(path)),
          h('button', {
            type: 'button', title: addLabel, 'aria-label': addLabel, 'data-act': '加页面',
            onclick: () => (isGroup ? addPage(node.children, node.children.length) : addPage(list, i + 1)),
          }, '+'),
          h('button', {
            type: 'button', title: '移除', 'aria-label': '移除', 'data-act': '移除', disabled: node === scope,
            onclick() {
              const count = flatten(node.children).length;
              if (isGroup && count && !confirm(`把文档“${title.value}”和它的 ${count} 个页面移出目录吗？点“保存”后才会生效。`)) return;
              // 移除章节时下级页面顶上来，移除文档时一起移除
              list.splice(i, 1, ...(isGroup ? [] : node.children));
              if (path.length === 1 && roots[0]) roots[0].divider = false;
              setNotice(notice, '');
              render();
            },
          }, '×'),
        ),
      );
      return el;
    }

    function render(focusNode, action) {
      const rows = [];
      let focusRow;
      const walk = (list, parents) => list.forEach((node, i) => {
        if (scope && !parents.length && node !== scope) return;
        const path = [...parents, [list, i]];
        const el = row(node, path);
        rows.push(el);
        if (node === focusNode) focusRow = el;
        walk(node.children, path);
      });
      walk(roots, []);
      tree.replaceChildren(...rows);
      changed();
      if (focusRow) {
        const button = action && focusRow.querySelector(`[data-act="${action}"]:not(:disabled)`);
        const target = button ?? focusRow.querySelector('.ed-title');
        target.focus();
        if (!action) target.select();
        focusRow.scrollIntoView({ block: 'nearest' });
      }
    }

    async function load() {
      setNotice(notice, '正在读取最新目录…');
      try {
        ({ files } = await snapshot());
        base = files.get(SIDEBAR) ?? null;
        const text = base ? await readText(base) : '';
        const parsed = parseSidebar(text);
        if (!parsed) {
          dialog.close();
          return openPageEditor(SIDEBAR);
        }
        roots = parsed;
        scope = findDocument(roots, currentFile());
        newButton.hidden = Boolean(scope);
        hint.hidden = !scope;
        original = serializeSidebar(roots);
        linkedBefore = linkedFiles();
        removeFiles.checked = false;
        setNotice(notice, '');
        render();
      } catch (error) {
        setNotice(notice, error.message, 'error', [['重试', load]]);
      }
    }

    async function submit() {
      const nodes = flatten(roots);
      const created = nodes.filter(n => n.file);
      if (nodes.some(n => !n.title)) return setNotice(notice, '有标题是空的，请补上或移除那一行。', 'error');
      const wrong = created.find(n => !FILE_RULE.test(n.file));
      if (wrong) {
        return setNotice(notice, `文件路径“${wrong.file}”不对。只能用英文字母、数字、- 和 _，以 .md 结尾，例如 foc/svpwm.md。`, 'error');
      }
      const paths = created.map(n => n.file);
      const repeated = paths.find((p, i) => paths.indexOf(p) !== i);
      if (repeated) return setNotice(notice, `有两个新页面都用了 ${repeated}，请改掉一个。`, 'error');

      // 路径已有文件时只加链接，不覆盖原内容
      const newPages = created.filter(n => !files.has(n.file));
      const removed = removeFiles.checked ? orphans() : [];
      await save({
        button: saveButton,
        notice,
        message: '在线编辑：侧边栏',
        changes: [
          { path: SIDEBAR, base, text: serializeSidebar(roots) },
          ...newPages.map(n => ({ path: n.file, base: null, text: `# ${showTitle(n.title)}\n` })),
          ...removed.map(path => ({ path, base: files.get(path), remove: true })),
        ],
        reload: load,
        goto: newPages[0]
          ? `#/${newPages[0].file.replace(/\.md$/, '')}`
          : removed.includes(currentFile()) && '#/',
      });
    }

    function close() {
      if (!dirty || confirm('放弃对侧边栏的修改吗？')) dialog.close();
    }

    const hint = h('span', { class: 'ed-hint', hidden: true }, '这里只显示当前文档。要给文档排序或移除文档，请回到首页再点“编辑侧边栏”。');
    const newButton = h('button', {
      type: 'button',
      onclick() {
        close();
        if (!dialog.open) openNewDocument();
      },
    }, '+ 新建文档');
    const dialog = openDialog('ed-sidebar', '编辑侧边栏',
      h('header', {},
        h('b', { class: 'ed-path' }, '编辑侧边栏'),
        h('button', { type: 'button', onclick: close }, '取消'),
        saveButton,
      ),
      notice,
      tree,
      h('div', { class: 'ed-foot' },
        newButton,
        hint,
        orphanBox,
      ),
    );
    // 浏览器只允许拦截一次 cancel，连按两次 Esc 会直接关闭，所以在按键时就处理
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      close();
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    await load();
  }

  // ---------- 新建文档 ----------

  function openNewDocument() {
    let auto = true; // 文件夹名跟随标题自动生成，手动改过就不再跟随
    let folders = new Set();
    const readFolders = files => new Set([...files.keys()].map(path => path.split('/')[0].toLowerCase()));

    const notice = h('div', { hidden: true, role: 'status' });
    const title = h('input', { id: 'ed-doc-title', required: true, autocomplete: 'off', placeholder: '例如：机器学习基础', oninput: suggest });
    const folder = h('input', {
      id: 'ed-doc-folder', required: true, autocomplete: 'off', spellcheck: false, placeholder: '例如：ml',
      oninput() { auto = false; },
    });
    const button = h('button', { type: 'submit', class: 'primary' }, '创建并开始编辑');

    function suggest() {
      if (!auto) return;
      const words = title.value.toLowerCase().match(/[a-z][a-z0-9]*/g);
      const name = words?.join('-') ?? 'doc';
      let result = name;
      for (let n = 2; folders.has(result); n += 1) result = `${name}-${n}`;
      folder.value = title.value.trim() && result;
    }

    async function submit(event) {
      event?.preventDefault();
      const name = title.value.trim();
      const path = folder.value.trim();
      if (!name) return setNotice(notice, '请填写文档标题。', 'error');
      if (!/^[A-Za-z0-9][\w-]*$/.test(path)) {
        return setNotice(notice, '文件夹名只能用英文字母、数字、- 和 _，并以字母或数字开头。', 'error');
      }
      button.disabled = true;
      setNotice(notice, '正在保存…');
      try {
        const { files } = await snapshot();
        folders = readFolders(files);
        if (folders.has(path.toLowerCase())) throw new Error(`文件夹 ${path} 已经存在，请换一个名字。`);
        const base = files.get(SIDEBAR) ?? null;
        const before = base ? (await readText(base)).trimEnd() : '';
        // 直接接在目录末尾，不重新生成整份目录，原有内容一个字都不动
        const text = `${before && `${before}\n\n---\n\n`}- ${escapeMarker(storeTitle(name))}\n  - [前言](/${path}/)\n`;
        button.disabled = false;
        await save({
          button,
          notice,
          message: `在线编辑：新建文档“${name}”`,
          changes: [
            { path: SIDEBAR, base, text },
            { path: `${path}/README.md`, base: null, text: `# ${name}\n` },
          ],
          goto: `#/${path}/`,
          edit: true,
          onConflict: submit, // 目录刚好被别人改了：读最新的再接一次
        });
      } catch (error) {
        button.disabled = false;
        setNotice(notice, error.message, 'error');
      }
    }

    const dialog = openDialog('ed-form ed-new', '新建文档',
      h('form', { onsubmit: submit },
        h('h2', {}, '新建文档'),
        h('p', {}, '新文档有自己的侧边栏，和其他文档互不影响。'),
        h('label', { htmlFor: 'ed-doc-title' }, '文档标题'),
        title,
        h('label', { htmlFor: 'ed-doc-folder' }, '文件夹名'),
        folder,
        h('small', {}, '会出现在网址里，创建后不方便改。建议用英文或拼音。'),
        notice,
        h('div', { class: 'ed-actions' },
          h('button', { type: 'button', onclick: () => dialog.close() }, '取消'),
          button,
        ),
      ),
    );
    title.focus();
    // 先取已有的文件夹名，用来避开重名。失败了也不要紧，提交时还会再查
    snapshot().then(({ files }) => { folders = readFolders(files); suggest(); }, () => {});
  }

  // ---------- 入口 ----------

  function editorPlugin(hook, instance) {
    vm = instance;

    hook.init(() => {
      // 侧边栏没有公开的内容钩子，只能包一层渲染方法
      const render = vm._renderSidebar;
      vm._renderSidebar = function (text) {
        return render.call(this, getPending()[SIDEBAR]?.text ?? text);
      };
    });

    hook.mounted(() => {
      if (!token) {
        document.querySelector('.sidebar')?.append(
          h('button', { type: 'button', class: 'ed-login-entry', onclick: openLogin }, '登录后编辑'),
        );
        return;
      }

      const chip = h('span', { class: 'ed-chip', hidden: true, role: 'status' });
      document.body.classList.add('ed-enabled');
      document.body.append(
        h('div', { class: 'ed-bar', role: 'toolbar', 'aria-label': '编辑' },
          h('button', { type: 'button', class: 'primary', onclick: () => openPageEditor() }, '编辑本页'),
          h('button', { type: 'button', onclick: openSidebarEditor }, '编辑侧边栏'),
          h('button', {
            type: 'button',
            onclick() { store.remove('token'); location.reload(); },
          }, '退出编辑'),
          chip,
        ),
      );
      document.addEventListener('error', event => {
        if (event.target.matches?.('#main img')) loadPendingImage(event.target).catch(() => {});
      }, true);
      watchDeploy(chip);
    });

    hook.doneEach(() => {
      if (!token) return;
      // 切换菜单和首页列表由 plugins.js 的 docsPlugin 每次重新生成，这里补上新建入口
      document.querySelectorAll('.doc-switch > ul, .doc-cards').forEach(list => {
        list.append(h('li', {}, h('button', { type: 'button', class: 'doc-new', onclick: openNewDocument }, '+ 新建文档')));
      });
      if (editOnLoad) {
        editOnLoad = false;
        openPageEditor();
      }
    });
  }

  // 排在 docsPlugin 之后
  config.plugins = [...(config.plugins ?? []), editorPlugin];
})();
