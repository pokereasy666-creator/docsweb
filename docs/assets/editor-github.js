/* 用 GitHub 令牌登录的在线编辑，给没有后端的静态网站（GitHub Pages）用。
 *
 * 浏览器拿着编辑者自己的 GitHub 令牌直接调用 GitHub API，
 * 能不能写入由 GitHub 判断，令牌只发给 api.github.com。
 * 仓库和分支在 index.html 的 editor 配置里。
 */
(() => {
  const config = window.$docsify;
  // 由后端打开时用账号登录，见 editor-account.js
  if (!window.docsEditor || !config.editor || document.getElementById('docs-server')) return;

  const { h, store, openDialog, setNotice, currentFile, imageType, ConflictError, SIDEBAR } = window.docsEditor;
  const { repo, branch, dir } = config.editor;
  const token = store.get('token', sessionStorage) ?? store.get('token');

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

  window.docsEditor.use({
    signedIn: Boolean(token),
    loginForm: openLogin,
    buttons: () => [h('button', {
      type: 'button',
      onclick() { store.remove('token'); location.reload(); },
    }, '退出编辑')],
    files: async () => (await snapshot()).files,
    read: (path, sha) => readText(sha),
    commit: commitChanges,
    committed: addPending,
    sidebar: text => getPending()[SIDEBAR]?.text ?? text,
    start(bar) {
      const chip = h('span', { class: 'ed-chip', hidden: true, role: 'status' });
      bar.append(chip);
      document.addEventListener('error', event => {
        if (event.target.matches?.('#main img')) loadPendingImage(event.target).catch(() => {});
      }, true);
      watchDeploy(chip);
    },
  });
})();
