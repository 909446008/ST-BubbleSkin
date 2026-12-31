/**
 * ST-BubbleSkin · 自适应自定义下拉选择器（独立前缀 .stbs-csel-*，绑定 --stbs-ui-* 变量）
 * - 桌面/平板：精准锚定并自动上下翻转，点击外部或 Esc 即关
 * - 手机（<=760px）：底部滑出选择抽屉，点外部遮罩或取消即关
 */

import { escapeHtml } from './utils.js';
import { getOverlayRoot } from './overlay-root.js';
import { FF_BREAKPOINTS } from './form-factor.js';

const CHEV_SVG = '<svg class="stbs-csel-chev" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

let activeCloser = null;

export function closeActiveBubbleSelect() {
    if (typeof activeCloser === 'function') {
        const fn = activeCloser;
        activeCloser = null;
        fn();
    }
}

function getSelectedLabel(sel) {
    const opt = sel.options[sel.selectedIndex] || sel.options[0];
    return opt ? opt.textContent : '';
}

function isMobileView() {
    return typeof window !== 'undefined' && window.innerWidth <= FF_BREAKPOINTS.phone;
}

function openPortalMenu(sel, triggerBtn) {
    closeActiveBubbleSelect();
    const mobile = isMobileView();
    const isLight = document.documentElement.classList.contains('stbs-ui-theme-light');
    const opts = Array.from(sel.options).map((o) => ({ value: o.value, label: o.textContent || '', disabled: o.disabled }));
    const curVal = sel.value;

    const portal = document.createElement('div');
    portal.className = `stbs-csel-portal ${mobile ? 'is-sheet' : 'is-pop'} ${isLight ? 'is-light' : ''}`;
    portal.innerHTML = mobile
        ? `
            <div class="stbs-csel-sheet" role="listbox">
                <div class="stbs-csel-shead">
                    <span>请选择</span>
                    <button type="button" class="stbs-csel-scancel">取消</button>
                </div>
                <div class="stbs-csel-slist">
                    ${opts.map((o) => `<button type="button" class="stbs-csel-opt ${o.value === curVal ? 'active' : ''}" data-val="${escapeHtml(o.value)}" ${o.disabled ? 'disabled' : ''}><span>${escapeHtml(o.label)}</span>${o.value === curVal ? '<i>✓</i>' : ''}</button>`).join('')}
                </div>
            </div>
        `
        : `
            <div class="stbs-csel-menu" role="listbox">
                ${opts.map((o) => `<button type="button" class="stbs-csel-opt ${o.value === curVal ? 'active' : ''}" data-val="${escapeHtml(o.value)}" ${o.disabled ? 'disabled' : ''}><span>${escapeHtml(o.label)}</span>${o.value === curVal ? '<i>✓</i>' : ''}</button>`).join('')}
            </div>
        `;
    getOverlayRoot().appendChild(portal);
    triggerBtn.classList.add('is-open');

    const cleanup = () => {
        portal.remove();
        triggerBtn.classList.remove('is-open');
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', cleanup);
        window.removeEventListener('scroll', onScroll, true);
        if (activeCloser === cleanup) activeCloser = null;
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cleanup(); } };
    const onScroll = (e) => { if (!mobile && !portal.contains(e.target)) cleanup(); };

    activeCloser = cleanup;
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', cleanup);
    window.addEventListener('scroll', onScroll, true);

    if (!mobile) {
        const menu = portal.querySelector('.stbs-csel-menu');
        const rect = triggerBtn.getBoundingClientRect();
        const menuW = Math.max(rect.width, 136);
        menu.style.minWidth = `${Math.min(menuW, window.innerWidth - 20)}px`;
        menu.style.maxWidth = `${Math.min(Math.max(menuW + 64, 280), window.innerWidth - 20)}px`;
        const mh = Math.min(menu.scrollHeight || 220, 260);
        const spaceBelow = window.innerHeight - rect.bottom - 10;
        const openUp = spaceBelow < mh && rect.top > spaceBelow;
        const left = Math.max(10, Math.min(rect.left, window.innerWidth - menuW - 10));
        menu.style.left = `${left}px`;
        if (openUp) menu.style.bottom = `${Math.max(10, window.innerHeight - rect.top + 4)}px`;
        else menu.style.top = `${Math.min(window.innerHeight - 40, rect.bottom + 4)}px`;
    }

    portal.addEventListener('click', (e) => {
        if (e.target === portal || e.target.closest('.stbs-csel-scancel')) { cleanup(); return; }
        const opt = e.target.closest('.stbs-csel-opt');
        if (!opt || opt.disabled) return;
        const val = opt.dataset.val;
        if (sel.value !== val) {
            sel.value = val;
            triggerBtn.querySelector('.stbs-csel-txt').textContent = getSelectedLabel(sel);
            sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        cleanup();
    });
}

export function enhanceBubbleSelects(root) {
    if (!root || typeof document === 'undefined') return;
    root.querySelectorAll('select.stbs-select').forEach((sel) => {
        if (sel.dataset.stbsCselDone === '1') {
            const txt = sel.previousElementSibling?.querySelector?.('.stbs-csel-txt');
            if (txt) txt.textContent = getSelectedLabel(sel);
            return;
        }
        sel.dataset.stbsCselDone = '1';
        const wrap = document.createElement('div');
        wrap.className = 'stbs-csel';
        if (sel.style.width) wrap.style.width = sel.style.width;
        if (sel.style.flex) wrap.style.flex = sel.style.flex;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'stbs-csel-btn';
        btn.innerHTML = `<span class="stbs-csel-txt">${escapeHtml(getSelectedLabel(sel))}</span>${CHEV_SVG}`;
        btn.disabled = sel.disabled;
        btn.onclick = (e) => { e.stopPropagation(); if (!sel.disabled) openPortalMenu(sel, btn); };
        sel.addEventListener('change', () => {
            const t = btn.querySelector('.stbs-csel-txt');
            if (t) t.textContent = getSelectedLabel(sel);
        });
        sel.parentNode.insertBefore(wrap, sel);
        wrap.appendChild(btn);
        sel.classList.add('stbs-select-native-hidden');
        wrap.appendChild(sel);
    });
}
