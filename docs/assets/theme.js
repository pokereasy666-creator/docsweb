/* 浅色 / 深色。默认跟随系统，手动切换后记在浏览器里。
 * 必须在 <head> 里同步加载，否则深色模式打开页面时会先闪一下白色。
 * 颜色在 style.css，切换按钮在 plugins.js。 */
(() => {
  const KEY = 'docsweb.theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const systemTheme = () => (system.matches ? 'dark' : 'light');

  let chosen = null; // 手动选的主题；null 表示跟随系统
  try { chosen = localStorage.getItem(KEY); } catch { /* 存储被禁用时只跟随系统 */ }

  const apply = () => { document.documentElement.dataset.theme = chosen ?? systemTheme(); };
  apply();
  system.addEventListener('change', apply);

  window.toggleTheme = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    // 切回和系统一致时恢复跟随，不用再单独做“跟随系统”选项
    chosen = next === systemTheme() ? null : next;
    try {
      if (chosen) localStorage.setItem(KEY, chosen);
      else localStorage.removeItem(KEY);
    } catch { /* 忽略 */ }
    apply();
  };
})();
