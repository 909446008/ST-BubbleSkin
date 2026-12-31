import { getWorkspace, updateWorkspace } from './workspace-store.js';
import { FF_BREAKPOINTS } from './form-factor.js';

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

/* ---------------- 骨架工厂（P4a，12 窗共用；不改既有 DOM 结构与交互） ---------------- */

/** 当前视图容器是否处于单窗窄态（< FF_BREAKPOINTS.narrowWindow） */
export function wbIsNarrowWindow(root, host) {
    return (root?.clientWidth || host?.clientWidth || 999) < FF_BREAKPOINTS.narrowWindow;
}

/**
 * 检查器头部：返回按钮 / 前置元素（头像或缩略图）/ 标题区 / 动作区 / 附加层（更多菜单）。
 * back=true 时输出统一返回按钮；其余结构与各窗现有 .wbch-head 完全一致。
 */
export function wbHeadHtml({ back = false, lead = '', name = '', sub = '', acts = '', extra = '' } = {}) {
    return `<div class="wbch-head">`
        + (back ? `<button type="button" class="wbch-back" data-act="back" aria-label="返回列表">${WB_ICO.chevL}</button>` : '')
        + (lead || '')
        + `<div class="wbch-head-txt"><div class="wbch-head-name">${name}</div><div class="wbch-head-sub">${sub}</div></div>`
        + (acts ? `<div class="wbch-head-acts">${acts}</div>` : '')
        + (extra || '')
        + '</div>';
}

/** 列表内空态（.wbch-empty-inline） */
export function wbEmptyInlineHtml(text) {
    return `<div class="wbch-empty-inline">${text}</div>`;
}

/** 区块内空态（.wbv-empty） */
export function wbEmptyTextHtml(text) {
    return `<div class="wbv-empty">${text}</div>`;
}

/** 左栏分段导航（.wbv-item + data-tab）；外观 / 规则 / 语音 / 设置共用 */
export function renderWbTabNav(navEl, items, activeId, onPick, opts = {}) {
    const { withChevron = true, subOf = null, tagOf = null } = opts;
    navEl.innerHTML = '';
    items.forEach(([id, label, desc]) => {
        const row = document.createElement('div');
        row.className = `wbv-item ${activeId === id ? 'is-sel' : ''}`;
        row.dataset.tab = id;
        const tag = typeof tagOf === 'function' ? (tagOf(id, label, desc) || '') : '';
        const sub = typeof subOf === 'function' ? subOf(id, label, desc) : desc;
        row.innerHTML = `
            <span class="wbv-item-txt">
                <b class="wbv-item-name">${label}${tag}</b>
                <small class="wbv-item-sub">${sub}</small>
            </span>
            ${withChevron ? `<span class="wbv-item-thumb" style="width:14px;height:14px;background:none;color:var(--stbs-ui-muted);">${WB_ICO.chevR}</span>` : ''}
        `;
        row.onclick = () => onPick(id);
        navEl.appendChild(row);
    });
}

/**
 * 骨架工厂一：列表-检查器型（样式 / 配色 / 模型 / 生图 / 提示词 / 心情 / 角色）。
 * 统一：窄窗判定、进入窄窗回列表、is-narrow / has-sel 切换、左栏 resizer 挂载、容器宽度监听。
 * 用法：
 *   const shell = createWbListInspectorShell({ root, host, view, resetOnNarrow, paint, roKey });
 *   function paint() { const { narrow } = shell.begin(); ...shell.end(narrow, hasSel); ... }
 *   shell.mount(); paint();
 */
export function createWbListInspectorShell({
    root, host, view = {}, resetOnNarrow = null, narrowKey = '_narrow', paint = null, roKey = '', resizerOpts = {},
} = {}) {
    let ro = null;
    function begin() {
        const narrow = wbIsNarrowWindow(root, host);
        const enteringNarrow = narrow && view[narrowKey] !== true;
        view[narrowKey] = narrow;
        if (enteringNarrow && typeof resetOnNarrow === 'function') resetOnNarrow(narrow);
        return { narrow, enteringNarrow };
    }
    function end(narrow, hasSel) {
        root.classList.toggle('is-narrow', narrow);
        root.classList.toggle('has-sel', Boolean(hasSel));
    }
    function mount() {
        attachWbSideResizer(root, resizerOpts);
        if (typeof ResizeObserver !== 'undefined') {
            try {
                if (roKey && host && host[roKey]) host[roKey].disconnect();
                let last = null;
                ro = new ResizeObserver(() => {
                    if (!root.isConnected) { try { ro.disconnect(); } catch { /* ignore */ } return; }
                    const n = (root.clientWidth || 0) < FF_BREAKPOINTS.narrowWindow;
                    if (n === last) return;
                    last = n;
                    if (typeof paint === 'function') paint();
                });
                ro.observe(root);
                if (roKey && host) host[roKey] = ro;
            } catch { /* ignore */ }
        }
        return ro;
    }
    function destroy() {
        try { ro && ro.disconnect(); } catch { /* ignore */ }
        ro = null;
    }
    return { begin, end, mount, destroy, isNarrowNow: () => wbIsNarrowWindow(root, host) };
}

/**
 * 骨架工厂二：堆叠分段型（外观 / 规则 / 语音 / 设置）。
 * 统一：is-stack 判定与切换、左栏 resizer 挂载、容器宽度监听。
 * 用法：const shell = createWbStackShell({ root, host, paint, roKey }); function paint() { shell.begin(); ... } shell.mount();
 */
export function createWbStackShell({
    root, host, paint = null, roKey = '', resizerOpts = {},
} = {}) {
    let ro = null;
    function begin() {
        const narrow = wbIsNarrowWindow(root, host);
        root.classList.toggle('is-stack', narrow);
        return narrow;
    }
    function mount() {
        attachWbSideResizer(root, resizerOpts);
        if (typeof ResizeObserver !== 'undefined') {
            try {
                if (roKey && host && host[roKey]) host[roKey].disconnect();
                let last = null;
                ro = new ResizeObserver(() => {
                    if (!root.isConnected) { try { ro.disconnect(); } catch { /* ignore */ } return; }
                    const n = (root.clientWidth || 0) < FF_BREAKPOINTS.narrowWindow;
                    if (n === last) return;
                    last = n;
                    if (typeof paint === 'function') paint();
                });
                ro.observe(root);
                if (roKey && host) host[roKey] = ro;
            } catch { /* ignore */ }
        }
        return ro;
    }
    function destroy() {
        try { ro && ro.disconnect(); } catch { /* ignore */ }
        ro = null;
    }
    return { begin, mount, destroy };
}

/**
 * 列表重建前记住滚动位置，微任务里恢复（innerHTML 清空会让 scrollTop 归零）。
 * 放在 paintList / 列表重绘函数的开头调用即可。
 */
export function wbGuardScroll(el) {
    if (!el) return;
    const top = Number(el.scrollTop) || 0;
    const left = Number(el.scrollLeft) || 0;
    if (top === 0 && left === 0) return;
    const restore = () => {
        try { el.scrollTop = top; el.scrollLeft = left; } catch { /* ignore */ }
    };
    try { queueMicrotask(restore); } catch { /* ignore */ }
}
