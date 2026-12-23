/* 本站自己的 Docsify 扩展，必须在 docsify.min.js 之前加载。
 *   markdown()    公式、图注、中文加粗修正
 *   foldPlugin()  侧边栏章节的多级折叠
 *   pagerPlugin() 页尾的上一篇 / 下一篇
 */
(() => {
  // ---------- Markdown 扩展 ----------

  const tex = (src, displayMode) =>
    katex.renderToString(src.trim(), { displayMode, throwOnError: false });

  // 独占一段的 $$ ... $$
  const mathBlock = {
    name: 'mathBlock',
    level: 'block',
    start: src => src.match(/^\$\$/m)?.index,
    tokenizer(src) {
      const m = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/.exec(src);
      if (m) return { type: 'mathBlock', raw: m[0], text: m[1] };
    },
    renderer: token => `<div class="math">${tex(token.text, true)}</div>`,
  };

  // 行内 $...$。美元符号内侧不能有空格，右侧不能紧跟数字，避免误伤 “$5 和 $10”
  const mathInline = {
    name: 'mathInline',
    level: 'inline',
    start: src => src.match(/\$/)?.index,
    tokenizer(src) {
      const m = /^\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/.exec(src);
      if (m) return { type: 'mathInline', raw: m[0], text: m[1] };
    },
    renderer: token => tex(token.text, false),
  };

  // CommonMark 规定 ** 内侧是标点、外侧是文字时不算加粗，
  // 于是 “**注意：**后文” 会原样显示星号。这里专门补上内侧为中文标点的情况。
  const CJK_PUNCT = '，。、；：？！…—（）《》〈〉「」『』【】“”‘’';
  const strongCjkRule = new RegExp(
    `^\\*\\*(?:(?=[${CJK_PUNCT}])([^*\\n]+)|([^*\\n]*[${CJK_PUNCT}]))\\*\\*(?!\\*)`,
  );
  const strongCjk = {
    name: 'strongCjk',
    level: 'inline',
    start: src => src.match(/\*\*/)?.index,
    tokenizer(src) {
      const m = strongCjkRule.exec(src);
      if (!m) return;
      const text = m[1] ?? m[2];
      return { type: 'strongCjk', raw: m[0], tokens: this.lexer.inlineTokens(text) };
    },
    renderer(token) {
      return `<strong>${this.parser.parseInline(token.tokens)}</strong>`;
    },
  };

  function markdown(marked, renderer) {
    // 独占一段的图片转成 <figure>：默认居中，标题文字作为图注，
    // class 提到 figure 上，这样 :class=right 可以让图和图注一起浮动。
    const paragraph = renderer.paragraph;
    renderer.paragraph = function (token) {
      const [only, ...rest] = token.tokens;
      if (rest.length || only?.type !== 'image') return paragraph.call(this, token);

      let img = renderer.image(only);
      const take = attr => {
        const m = img.match(new RegExp(` ${attr}="([^"]*)"`));
        if (m) img = img.replace(m[0], '');
        return m?.[1] ?? '';
      };
      const cls = take('class');
      const caption = take('title');
      return `<figure class="${cls}">${img}${caption && `<figcaption>${caption}</figcaption>`}</figure>`;
    };

    marked.use({ extensions: [mathBlock, mathInline, strongCjk] });
    marked.setOptions({ renderer });
    return marked;
  }

  // ---------- 侧边栏章节折叠 ----------
  // Docsify 5 只能折叠最外层分组，这里给带子页面的章节加上折叠按钮。
  // 复用 Docsify 自己的 .collapse 类，箭头方向由主题 CSS 决定。

  function foldPlugin(hook) {
    const opened = new Map(); // 章节 → 是否展开；切换页面会重绘侧边栏，状态要自己记

    const setOpen = (li, open) => {
      opened.set(li.dataset.fold, open);
      li.classList.toggle('collapse', !open);
      li.querySelector(':scope > .fold-toggle').setAttribute('aria-expanded', open);
    };

    const isMobile = () => matchMedia('(max-width: 640px)').matches; // 与主题断点一致

    hook.mounted(() => {
      // 监听挂在 .sidebar-nav 上，先于 Docsify 在 .sidebar 上的监听执行
      document.querySelector('.sidebar-nav')?.addEventListener('click', event => {
        const li = event.target.closest('li');
        const link = event.target.closest('a');

        // 手机上侧边栏会盖住正文，选中页面后自动收起
        if (link?.matches('.page-link') && !li.hasAttribute('aria-current') && isMobile()) {
          document.querySelector('.sidebar-toggle').click();
        }

        if (!li?.dataset.fold) return;
        // 点其他章节的标题：正常跳转；点箭头、纯文字章节或当前章节的标题：展开 / 收起
        if (link && !li.hasAttribute('aria-current')) return;
        if (!link && !event.target.closest('.fold-toggle, p')) return;

        event.preventDefault();
        event.stopPropagation();
        setOpen(li, li.classList.contains('collapse'));
      });
    });

    hook.doneEach(() => {
      document.querySelectorAll('.sidebar-nav li li').forEach(li => {
        if (!li.querySelector(':scope > ul:not(.app-sub-sidebar)')) return;

        const label = li.querySelector(':scope > a, :scope > p');
        li.dataset.fold = label.getAttribute('href') || label.textContent.trim();
        li.insertAdjacentHTML('afterbegin', '<button type="button" class="fold-toggle"></button>');
        li.firstChild.setAttribute('aria-label', `展开或收起：${label.textContent.trim()}`);

        const hasCurrent = li.matches('[aria-current]') || li.querySelector('[aria-current]');
        setOpen(li, Boolean(hasCurrent) || opened.get(li.dataset.fold) === true);
      });

      // 直接打开靠后的页面时，把侧边栏滚到当前项
      const sidebar = document.querySelector('.sidebar');
      const current = sidebar?.querySelector('li[aria-current] > a')?.getBoundingClientRect();
      if (current && (current.top < 0 || current.bottom > innerHeight)) {
        sidebar.scrollTop += current.top - innerHeight / 2;
      }
    });
  }

  // ---------- 上一篇 / 下一篇 ----------

  function pagerPlugin(hook) {
    hook.doneEach(() => {
      const pages = [...document.querySelectorAll('.sidebar-nav a.page-link[href^="#/"]')];
      const index = pages.findIndex(a => a.parentElement.hasAttribute('aria-current'));
      if (index < 0) return;

      const nav = document.createElement('nav');
      nav.className = 'pager';
      nav.setAttribute('aria-label', '翻页');
      [['上一篇', pages[index - 1], 'prev'], ['下一篇', pages[index + 1], 'next']].forEach(
        ([label, page, rel]) => {
          if (!page) return;
          const a = document.createElement('a');
          a.href = page.getAttribute('href');
          a.rel = rel;
          a.innerHTML = `<small>${label}</small>`;
          a.append(page.textContent);
          nav.append(a);
        },
      );
      document.querySelector('#main').append(nav);
    });
  }

  const config = window.$docsify;
  config.markdown = markdown;
  config.plugins = [foldPlugin, pagerPlugin, ...(config.plugins ?? [])];
})();
