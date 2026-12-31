/**
 * ST-BubbleSkin · 通用复制小图标按钮（三端统一，点击不重建宿主 DOM）
 */

import { copyTextToClipboard } from './prompt-studio.js';

const ICO_COPY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
const ICO_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>';

/**
 * @param {object} opts
 * @param {Function|string} opts.getText 返回要复制的文本
 * @param {Function} [opts.notify] 轻提示
 * @param {string} [opts.title] 无障碍标题
 */
export function makeCopyIconButton({ getText = '', notify = null, title = '复制' } = {}) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stbs-copy-ico';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.innerHTML = ICO_COPY;
    let timer = null;
    btn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const text = typeof getText === 'function' ? getText() : getText;
        if (!String(text || '').trim()) {
            if (typeof notify === 'function') notify('没有可复制的内容', 'warning');
            return;
        }
        let ok = false;
        try { ok = await copyTextToClipboard(text); } catch { ok = false; }
        btn.innerHTML = ok ? ICO_OK : ICO_COPY;
        btn.classList.toggle('is-done', Boolean(ok));
        btn.title = ok ? '已复制' : '复制失败';
        if (typeof notify === 'function') notify(ok ? '已复制' : '复制失败', ok ? 'success' : 'warning');
        clearTimeout(timer);
        timer = setTimeout(() => {
            btn.innerHTML = ICO_COPY;
            btn.classList.remove('is-done');
            btn.title = title;
        }, 1400);
    };
    return btn;
}
