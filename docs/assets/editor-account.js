/* 用账号密码登录的在线编辑，由后端（npm start，代码在 server/）打开网站时使用。
 *
 * 后端会在 index.html 里放一个 #docs-server，写着当前登录的账号。
 * 登录凭证在 HttpOnly Cookie 里，这里的代码读不到，也不需要读。
 */
(() => {
  const state = document.getElementById('docs-server');
  if (!window.docsEditor || !state) return;

  const { h, openDialog, setNotice, ConflictError } = window.docsEditor;
  const { user } = JSON.parse(state.textContent);

  async function api(method, path, body) {
    let res;
    try {
      res = await fetch(`api/${path}`, {
        method,
        cache: 'no-store',
        headers: body && { 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw new Error('连接不上网站后端，请确认它还在运行。');
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    if (res.status === 409 && data.path) throw new ConflictError(data.path);
    throw new Error(data.error ?? `后端返回错误 ${res.status}。`);
  }

  /** 表单提交的公共流程：禁用按钮 → 请求 → 出错时显示原因 */
  const submitter = (notice, run) => async event => {
    event.preventDefault();
    const button = event.target.querySelector('[type=submit]');
    button.disabled = true;
    setNotice(notice, '');
    try {
      await run();
    } catch (error) {
      setNotice(notice, error.message, 'error');
    } finally {
      button.disabled = false;
    }
  };

  const field = (id, label, props) => [
    h('label', { htmlFor: id }, label),
    h('input', { id, required: true, ...props }),
  ];

  // ---------- 登录 ----------

  function loginForm() {
    const notice = h('div', { hidden: true, role: 'status' });
    const name = field('ed-name', '账号', { autocomplete: 'username', autocapitalize: 'none', spellcheck: false });
    const password = field('ed-password', '密码', { type: 'password', autocomplete: 'current-password' });
    const remember = h('input', { type: 'checkbox' });
    const dialog = openDialog('ed-form ed-login', '登录后编辑',
      h('form', {
        onsubmit: submitter(notice, async () => {
          await api('POST', 'login', { name: name[1].value, password: password[1].value, remember: remember.checked });
          location.reload();
        }),
      },
        h('h2', {}, '登录后编辑'),
        ...name,
        ...password,
        h('label', { class: 'ed-check' }, remember, '30 天内保持登录（公用电脑不要勾选）'),
        notice,
        h('div', { class: 'ed-actions' },
          h('button', { type: 'button', onclick: () => dialog.close() }, '取消'),
          h('button', { type: 'submit', class: 'primary' }, '登录'),
        ),
      ),
    );
    name[1].focus();
  }

  async function logout() {
    try {
      await api('POST', 'logout', {});
    } catch { /* 已经过期也算退出 */ }
    location.reload();
  }

  // ---------- 修改密码 ----------

  function passwordForm(onDone, cancel) {
    const notice = h('div', { hidden: true, role: 'status' });
    const current = field('ed-current', user.mustChange ? '初始密码' : '当前密码', { type: 'password', autocomplete: 'current-password' });
    const next = field('ed-next', '新密码（至少 8 个字符）', { type: 'password', autocomplete: 'new-password', minLength: 8 });
    const again = field('ed-again', '再输入一次新密码', { type: 'password', autocomplete: 'new-password' });
    const form = h('form', {
      onsubmit: submitter(notice, async () => {
        if (next[1].value !== again[1].value) throw new Error('两次输入的新密码不一样。');
        await api('POST', 'password', { current: current[1].value, next: next[1].value });
        form.reset();
        onDone(notice);
      }),
    },
      // 让密码管理器知道这是哪个账号
      h('input', { type: 'text', autocomplete: 'username', value: user.name, hidden: true, readOnly: true }),
      ...current, ...next, ...again, notice,
      h('div', { class: 'ed-actions' }, cancel, h('button', { type: 'submit', class: 'primary' }, '修改密码')),
    );
    return form;
  }

  /** 初始密码是管理员看得到的，必须先改掉才能编辑 */
  function firstPassword() {
    const form = passwordForm(() => location.reload(), h('button', { type: 'button', onclick: logout }, '退出登录'));
    form.prepend(h('h2', {}, '设置自己的密码'), h('p', {}, `账号 ${user.name} 还在用初始密码，改成自己的密码后才能编辑。`));
    openDialog('ed-form ed-first', '设置自己的密码', form);
    form.querySelector('#ed-current').focus();
  }

  // ---------- 账号管理 ----------

  function accountManager() {
    const notice = h('div', { hidden: true, role: 'status' });
    const list = h('ul', { class: 'ed-users' });
    const name = h('input', { id: 'ed-new-name', required: true, autocomplete: 'off', autocapitalize: 'none', spellcheck: false, placeholder: '例如：xiaoming' });
    const admin = h('input', { type: 'checkbox' });

    const showPassword = (account, password) => setNotice(
      notice,
      `账号 ${account} 的初始密码：${password}　只显示这一次，请发给对方，登录后会要求改成自己的密码。`,
      'info',
      [['复制', async event => {
        await navigator.clipboard.writeText(password);
        event.target.textContent = '已复制';
      }]],
    );

    async function change(target, body, question) {
      if (question && !confirm(question)) return;
      try {
        const { password } = await api('PATCH', `users?id=${target.id}`, body);
        await refresh();
        if (password) showPassword(target.name, password);
        else setNotice(notice, '');
      } catch (error) {
        setNotice(notice, error.message, 'error');
      }
    }

    function row(item) {
      const self = item.name === user.name;
      const status = [
        item.role === 'admin' ? '管理员' : '编辑',
        item.disabled ? '已停用' : item.mustChange && '还没改初始密码',
      ].filter(Boolean).join('，');
      return h('li', { class: item.disabled ? 'disabled' : '' },
        h('b', {}, item.name),
        h('small', {}, self ? `${status}（你自己）` : status),
        !self && h('span', {},
          h('button', {
            type: 'button',
            onclick: () => change(item, { resetPassword: true }, `重置 ${item.name} 的密码吗？对方会立刻退出登录。`),
          }, '重置密码'),
          h('button', {
            type: 'button',
            onclick: () => change(item, { disabled: !item.disabled }, !item.disabled && `停用 ${item.name} 吗？对方会立刻退出登录，之后不能再编辑。`),
          }, item.disabled ? '启用' : '停用'),
        ),
      );
    }

    async function refresh() {
      const { users } = await api('GET', 'users');
      list.replaceChildren(...users.map(row));
    }
    refresh().catch(error => setNotice(notice, error.message, 'error'));

    return h('section', {},
      h('h3', {}, '账号管理'),
      list,
      h('form', {
        class: 'ed-new-user',
        onsubmit: submitter(notice, async () => {
          const { user: created, password } = await api('POST', 'users', { name: name.value, admin: admin.checked });
          name.value = '';
          admin.checked = false;
          await refresh();
          showPassword(created.name, password);
        }),
      },
        h('label', { htmlFor: 'ed-new-name' }, '新账号'),
        name,
        h('label', { class: 'ed-check' }, admin, '管理员'),
        h('button', { type: 'submit' }, '创建'),
      ),
      notice,
    );
  }

  function accountDialog() {
    const dialog = openDialog('ed-form ed-account', '账号',
      h('header', {},
        h('b', { class: 'ed-path' }, user.name),
        h('button', { type: 'button', onclick: logout }, '退出登录'),
        h('button', { type: 'button', onclick: () => dialog.close() }, '关闭'),
      ),
      user.role === 'admin' && accountManager(),
      h('section', {},
        h('h3', {}, '修改密码'),
        passwordForm(notice => setNotice(notice, '密码已修改，其他设备需要重新登录。')),
      ),
    );
  }

  window.docsEditor.use({
    signedIn: Boolean(user) && !user.mustChange,
    loginForm: () => (user ? firstPassword() : loginForm()),
    buttons: () => [h('button', { type: 'button', onclick: accountDialog }, '账号')],
    files: async () => new Map(Object.entries((await api('GET', 'files')).files)),
    read: async path => (await api('GET', `file?path=${encodeURIComponent(path)}`)).text,
    commit: (message, changes) => api('POST', 'save', { message, changes }),
  });
  if (user?.mustChange) addEventListener('load', firstPassword, { once: true });
})();
