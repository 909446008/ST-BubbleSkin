import { getWorkspace, updateWorkspace } from './workspace-store.js';

/**
 * ST-BubbleSkin · 工作台视图通用小工具（P2b）
 * 只产出 DOM 片段与交互绑定，不碰业务数据；12 窗共用同一套按钮 / 菜单 / 分段 / 开关结构。
 */

export const WB_ICO = {
    chevL: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
    chevR: '<svg class="wbch-chev" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    dice: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>',
    spark: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
};

/**
 * 分段控件 HTML。items: [[id,label], ...]；active 为当前 id。
 */
export function wbSegHtml(items, active, attr = 'data-seg', cls = '') {
    return `<div class="wbv-seg ${cls}" role="tablist">${items.map(([id, label]) => `<button type="button" class="wbv-seg-btn ${id === active ? 'is-active' : ''}" ${attr}="${escapeAttr(id)}" role="tab" aria-selected="${id === active}">${label}</button>`).join('')}</div>`;
}

export function bindWbSeg(root, attr, onPick) {
    root.querySelectorAll(`[${attr}]`).forEach((btn) => {
        btn.onclick = () => onPick(btn.getAttribute(attr) || '');
    });
}

/**
 * 「⋯」更多菜单按钮 + 菜单 HTML。items: [{ act, label, danger?, hidden? }]
 */
export function wbMoreHtml(items, open = false, id = 'wbv-more') {
    return `
        <button type="button" class="wbch-icon-btn" data-act="more" id="${id}-btn" aria-haspopup="true" aria-expanded="${open}" title="更多操作">⋯</button>
        <div class="wbch-more" id="${id}" role="menu" ${open ? '' : 'hidden'}>
            ${items.filter((it) => !it.hidden).map((it) => `<button type="button" role="menuitem" data-act="${it.act}" class="${it.danger ? 'is-danger' : ''}">${it.label}</button>`).join('')}
        </div>
    `;
}

export function bindWbMoreToggle(container, menuId, state) {
    const btn = container.querySelector(`[data-act="more"][id="${menuId}-btn"]`) || container.querySelector('[data-act="more"]');
    const menu = container.querySelector(`#${menuId}`);
    if (!btn || !menu) return;
    btn.onclick = (e) => {
        e.stopPropagation();
        state.moreOpen = !state.moreOpen;
        menu.hidden = !state.moreOpen;
        btn.setAttribute('aria-expanded', String(state.moreOpen));
    };
}

/** 纯 CSS 开关按钮（沿用 .wbch-sw 视觉） */
export function wbSwHtml(on, attrs = '', title = '') {
    return `<button type="button" class="wbch-sw ${on ? 'is-on' : ''}" ${attrs} role="switch" aria-checked="${Boolean(on)}" ${title ? `title="${escapeAttr(title)}"` : ''}></button>`;
}

/** 设置行：左侧标签 + 说明，右侧控件 */
export function wbRowHtml(label, ctrlHtml, hint = '') {
    return `<div class="wbv-row"><div class="wbv-row-k"><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}</div><div class="wbv-row-v">${ctrlHtml}</div></div>`;
}

/** 带开关的设置行 */
export function wbSwRowHtml(label, on, act, hint = '') {
    return wbRowHtml(label, wbSwHtml(on, `data-act="${act}"`), hint);
}

export function wbEmptyHtml(title, sub = '') {
    return `<div class="wbch-empty"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
}

export function escapeAttr(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** 把一个短字符串压成两行内的小摘要 */
export function wbTruncate(s, n = 24) {
    const t = String(s ?? '').replace(/\s+/g, ' ').trim();
    return t.length > n ? t.slice(0, n) + '…' : t;
}

/** 绑定容器内 [data-act] 的统一分发 */
export function bindActs(root, handlers) {
    root.querySelectorAll('[data-act]').forEach((el) => {
        const act = el.dataset.act;
        if (act === 'more') return;
        const fn = handlers[act];
        if (typeof fn === 'function') el.onclick = (e) => fn(e, el);
    });
}


/* ---------------- 左栏拖动调宽（12 窗共用） ---------------- */

export const WB_SIDE_DEFAULT_WIDTH = 236;
const WB_SIDE_MIN_WIDTH = 168;
const WB_SIDE_MAX_WIDTH = 480;

/**
 * 给 root 的左栏（.wbv-side / .wbch-side / 自定义 selector）装一条可拖动分隔线。
 * 宽度写进 workspace.sideWidth（不进 extensionSettings）；窄窗由各视图 hiding，这里只负责宽态。
 * opts: { sideSelector, min, max, defaultWidth, mainMin, getWidth, setWidth, apply }
 */
export function attachWbSideResizer(root, opts = {}) {
    if (!root || root.__wbSideRz) return null;
    const side = root.querySelector(opts.sideSelector || '.wbv-side, .wbch-side');
    if (!side) return null;
    const min = Number.isFinite(opts.min) ? opts.min : WB_SIDE_MIN_WIDTH;
    const max = Number.isFinite(opts.max) ? opts.max : WB_SIDE_MAX_WIDTH;
    const defaultWidth = Number.isFinite(opts.defaultWidth) ? opts.defaultWidth : WB_SIDE_DEFAULT_WIDTH;
    const mainMin = Number.isFinite(opts.mainMin) ? opts.mainMin : 320;
    const getWidth = typeof opts.getWidth === 'function'
        ? opts.getWidth
        : () => {
            const w = Number(getWorkspace() && getWorkspace().sideWidth);
            return Number.isFinite(w) ? w : defaultWidth;
        };
    const setWidth = typeof opts.setWidth === 'function'
        ? opts.setWidth
        : (w) => { try { updateWorkspace({ sideWidth: w }); } catch { /* ignore */ } };

    const handle = document.createElement('div');
    handle.className = 'wbv-side-rz';
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', '调整左栏宽度');
    handle.title = '拖动调整左栏宽度，双击恢复默认';
    root.appendChild(handle);
    root.__wbSideRz = handle;

    function syncHandle() {
        if (!root.clientWidth) return;
        const w = Math.round(side.getBoundingClientRect().right - root.getBoundingClientRect().left);
        if (w > 0) handle.style.left = w + 'px';
    }
    function applyWidth(w) {
        const next = Math.min(max, Math.max(min, Math.round(Number(w) || defaultWidth)));
        if (typeof opts.apply === 'function') opts.apply(next);
        else root.style.setProperty('--wb-side-w', next + 'px');
        syncHandle();
        return next;
    }

    function isDisabled() {
        return root.classList.contains('is-narrow') || root.classList.contains('is-stack');
    }

    handle.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (isDisabled()) return;
        e.preventDefault();
        e.stopPropagation();
        const startX = Number(e.clientX) || 0;
        const startW = side.getBoundingClientRect().width;
        let next = startW;
        root.classList.add('is-rz-dragging');
        handle.classList.add('is-dragging');
        const onMove = (ev) => {
            const dx = (Number(ev.clientX) || 0) - startX;
            const maxAllowed = Math.min(max, Math.max(min, root.clientWidth - mainMin));
            next = Math.min(maxAllowed, Math.max(min, Math.round(startW + dx)));
            applyWidth(next);
        };
        const finish = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            root.classList.remove('is-rz-dragging');
            handle.classList.remove('is-dragging');
            const finalW = applyWidth(next);
            if (Math.abs(finalW - Math.round(startW)) >= 1) setWidth(finalW);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
    });
    handle.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isDisabled()) return;
        const w = applyWidth(defaultWidth);
        setWidth(w);
    });

    if (typeof ResizeObserver !== 'undefined') {
        try {
            const ro = new ResizeObserver(() => {
                if (!root.isConnected) { ro.disconnect(); return; }
                syncHandle();
            });
            ro.observe(root);
        } catch { /* ignore */ }
    }
    applyWidth(getWidth());
    return handle;
}
