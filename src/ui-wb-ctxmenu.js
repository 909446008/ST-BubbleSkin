/**
 * ST-BubbleSkin · 轻量右键菜单（P3 桌面增强）
 * - 单项 / 分组（sep）/ 二级子菜单 / 禁用态 / 危险项
 * - 点外或 Esc 关闭；子菜单越界自动向左翻；挂到浮层根（工作台内跟随根层级）
 * - 纯视图层，不写配置；点击动作由调用方传入 onClick
 */

import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { getOverlayRoot } from './overlay-root.js';

let state = null;

export function closeContextMenu() {
    if (!state) return;
    try {
        document.removeEventListener('pointerdown', state.onDown, true);
        document.removeEventListener('keydown', state.onKey, true);
        window.removeEventListener('resize', state.onResize);
    } catch { /* ignore */ }
    for (const m of state.menus) { try { m.remove(); } catch { /* ignore */ } }
    state = null;
}

export function isContextMenuOpen() {
    return Boolean(state);
}

function itemHtml(it, idx) {
    if (!it || it.sep) return '<div class="stbs-ctx-sep" role="separator"></div>';
    const sub = Array.isArray(it.submenu) && it.submenu.length > 0;
    return `<button type="button" class="stbs-ctx-item${it.danger ? ' is-danger' : ''}${it.checked ? ' is-checked' : ''}" data-ctx-idx="${idx}" role="menuitem" ${it.disabled ? 'disabled' : ''}>
        <span class="stbs-ctx-label">${escapeHtml(it.label || '')}</span>
        ${it.hint ? `<span class="stbs-ctx-hint">${escapeHtml(it.hint)}</span>` : ''}
        ${sub ? '<span class="stbs-ctx-arrow" aria-hidden="true">›</span>' : ''}
    </button>`;
}

function closeSubMenus(parentEl) {
    if (!parentEl || !parentEl._subs) return;
    for (const el of parentEl._subs) {
        closeSubMenus(el);
        try { el.remove(); } catch { /* ignore */ }
    }
    parentEl._subs = [];
}

function placeMenu(el, x, y) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = el.getBoundingClientRect();
    const left = Math.max(6, Math.min(x, Math.max(6, vw - r.width - 6)));
    const top = Math.max(6, Math.min(y, Math.max(6, vh - r.height - 6)));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    return { left, top, w: r.width, h: r.height };
}

function buildMenu(items, x, y, { title = '', isSub = false } = {}) {
    const el = document.createElement('div');
    el.className = `stbs-ctx-menu${isSub ? ' is-sub' : ''}`;
    el.setAttribute('role', 'menu');
    el.innerHTML = `${title && !isSub ? `<div class="stbs-ctx-title">${escapeHtml(title)}</div>` : ''}${items.map(itemHtml).join('')}`;
    const host = getOverlayRoot();
    if (!host) return el;
    host.appendChild(el);
    if (state) state.menus.push(el);
    el._subs = [];
    placeMenu(el, x, y);

    el.querySelectorAll('.stbs-ctx-item').forEach((btn) => {
        const it = items[Number(btn.dataset.ctxIdx)];
        if (!it) return;
        if (it.submenu && it.submenu.length) {
            const open = () => {
                if (el._openIdx === Number(btn.dataset.ctxIdx)) return;
                closeSubMenus(el);
                el._openIdx = Number(btn.dataset.ctxIdx);
                const r = btn.getBoundingClientRect();
                const mr = el.getBoundingClientRect();
                const sub = buildMenu(it.submenu, r.right + 2, r.top - 4, { isSub: true });
                const sr = sub.getBoundingClientRect();
                const vw = window.innerWidth;
                const vh = window.innerHeight;
                if (r.right + 2 + sr.width > vw - 6) sub.style.left = `${Math.round(Math.max(6, mr.left - sr.width - 2))}px`;
                if (r.top - 4 + sr.height > vh - 6) sub.style.top = `${Math.round(Math.max(6, vh - sr.height - 6))}px`;
                el._subs.push(sub);
                // 离开父项且未进入子菜单时不急关；进入其他父项时会 closeSubMenus
            };
            btn.addEventListener('mouseenter', open);
            btn.addEventListener('click', (e) => { e.stopPropagation(); if (!it.disabled) open(); });
        } else {
            btn.addEventListener('mouseenter', () => { closeSubMenus(el); el._openIdx = -1; });
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (it.disabled) return;
                closeContextMenu();
                try { it.onClick?.(); } catch (err) { console.error('[stbs ctxmenu] 菜单动作异常', err); }
            });
        }
    });
    return el;
}

/**
 * 打开右键菜单。
 * @param {object} opts { x, y, title, items: [{ label, hint, danger, disabled, checked, onClick, submenu }] }
 */
export function openContextMenu({ x = 0, y = 0, title = '', items = [] } = {}) {
    closeContextMenu();
    state = { menus: [], onDown: null, onKey: null, onResize: null };
    const el = buildMenu(items, x, y, { title });
    const onDown = (e) => {
        if (e.target?.closest?.('.stbs-ctx-menu')) return;
        closeContextMenu();
    };
    const onKey = (e) => {
        if (e.key !== 'Escape') return;
        if (shouldIgnoreEscClose(e)) return;
        e.preventDefault();
        e.stopPropagation();
        closeContextMenu();
    };
    const onResize = () => closeContextMenu();
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    if (state) Object.assign(state, { onDown, onKey, onResize });
    return el;
}
