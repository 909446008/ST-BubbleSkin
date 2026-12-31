/**
 * ST-BubbleSkin · 工作台浮动工具窗（P1b）
 * - 不占 Dock、不持久化位置；默认贴宿主窗右侧浮出，可拖动、点击置顶
 * - 同 instanceKey（tool:<toolId>:<target>）只开一个，再次打开只置顶
 * - 宿主关闭时级联关闭；Esc 先关最上层工具窗，再关聚焦 App 窗
 * - 草稿按 draft-registry 实例键存放；有草稿时标题栏显示「预览中 · 未应用」；关闭即清草稿并通知壁纸回退
 */

import { escapeHtml } from './utils.js';
import { on as onBus } from './view-bus.js';
import { hasDraft, clearDraft } from './draft-registry.js';
import { makeToolInstanceKey } from './instance-key.js';

export const TOOL_DRAFT_KINDS = Object.freeze({
    'ai-style': 'style',
    'ai-palette': 'palettes',
    'ai-format': 'format',
});

const Z_TOOL_MIN = 50;
const Z_TOOL_MAX = 59;

let rootEl = null;
let notifyFn = null;
let busOff = null;
let zSeq = Z_TOOL_MIN;
const tools = new Map();

function orderKeys() {
    return Array.from(tools.entries())
        .sort((a, b) => (Number(a[1].el.style.zIndex) || Z_TOOL_MIN) - (Number(b[1].el.style.zIndex) || Z_TOOL_MIN))
        .map(([k]) => k);
}

function restack(activeKey = '') {
    const keys = orderKeys().filter((k) => k !== activeKey);
    if (activeKey && tools.has(activeKey)) keys.push(activeKey);
    const base = Math.max(Z_TOOL_MIN, Z_TOOL_MAX - keys.length + 1);
    keys.forEach((k, i) => {
        const rec = tools.get(k);
        if (!rec?.el) return;
        rec.el.style.zIndex = String(Math.min(Z_TOOL_MAX, base + i));
        rec.el.classList.toggle('is-top', k === activeKey);
    });
    zSeq = base + keys.length;
}

function activeDraftOf(rec) {
    if (!rec?.draftKind || !rec?.draftKey) return false;
    return hasDraft(rec.draftKey, rec.draftKind);
}

function paintBadge(rec) {
    if (!rec?.el) return;
    const badge = rec.el.querySelector('.stbs-tool-badge');
    if (!badge) return;
    const on = activeDraftOf(rec);
    badge.hidden = !on;
    rec.el.classList.toggle('has-draft', on);
    rec.el.dataset.draftActive = on ? '1' : '0';
}

function paintAllBadges() {
    for (const rec of tools.values()) paintBadge(rec);
}

function attachRoot(root, { notify } = {}) {
    if (rootEl === root) {
        if (typeof notify === 'function') notifyFn = notify;
        return;
    }
    rootEl = root || null;
    notifyFn = typeof notify === 'function' ? notify : notifyFn;
    if (!busOff) {
        busOff = onBus('draft:changed', (payload) => {
            const key = payload?.instanceKey;
            for (const rec of tools.values()) {
                if (rec.draftKey && rec.draftKey === key) paintBadge(rec);
            }
        });
    }
}

function detachRoot() {
    for (const key of Array.from(tools.keys())) closeToolWindow(key, { silent: true });
    rootEl = null;
    if (busOff) { try { busOff(); } catch { /* ignore */ } busOff = null; }
}

function notify(msg, type = 'info') {
    try { if (typeof notifyFn === 'function') notifyFn(msg, type); } catch { /* ignore */ }
}

function clamp(n, lo, hi) {
    if (hi < lo) return lo;
    return Math.max(lo, Math.min(hi, n));
}

function placeNearHost(root, el, hostKey, hostAppId, w, h, step) {
    const rootRect = root.getBoundingClientRect();
    const vw = root.clientWidth || window.innerWidth;
    const vh = root.clientHeight || window.innerHeight;
    const minY = 52;
    const maxY = Math.max(minY, vh - 96 - h);
    let hostEl = hostKey ? root.querySelector(`.stbs-win[data-key="${hostKey}"]`) : null;
    if (!hostEl && hostAppId) {
        const wins = Array.from(root.querySelectorAll(`.stbs-win[data-app="${hostAppId}"]`));
        hostEl = wins.find((x) => x.classList.contains('is-focused')) || wins[wins.length - 1] || null;
    }
    let x = vw - w - 22;
    let y = minY + 18 + step * 22;
    if (hostEl) {
        const r = hostEl.getBoundingClientRect();
        const rightX = r.right - rootRect.left + 12;
        const leftX = r.left - rootRect.left - w - 12;
        x = rightX + w <= vw - 8 ? rightX : (leftX >= 8 ? leftX : clamp(rightX, 8, vw - w - 8));
        y = clamp(r.top - rootRect.top + 16 + step * 22, minY, maxY);
    }
    x = clamp(x, 8, Math.max(8, vw - w - 8));
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

/**
 * 打开（或置顶）一个工具窗。
 * @param {object} opts
 * @param {string} opts.toolId 工具 id（ai-style / ai-palette / ai-format / avatar-station）
 * @param {string} [opts.target] 目标标识（不含空白与冒号，角色工位传档案 id）
 * @param {string} opts.title 标题
 * @param {string} opts.hostAppId 宿主 App id（级联关闭与定位）
 * @param {string} [opts.hostKey] 宿主窗口实例键（优先于 hostAppId 定位与级联）
 * @param {Function} opts.mount (bodyEl, ctx) => void
 * @param {Function} [opts.onClose] 关闭回调（{ discarded }）
 */
export function openToolWindow(opts = {}) {
    const root = opts.root || rootEl || document.getElementById('stbs-workbench-root');
    if (!root) return null;
    if (!rootEl || rootEl !== root) {
        attachRoot(root, { notify: opts.notify || notifyFn });
    } else if (typeof opts.notify === 'function') {
        notifyFn = opts.notify;
    }
    const toolId = String(opts.toolId || '').trim();
    const target = String(opts.target || 'main').replace(/[\s:]/g, '_') || 'main';
    const key = makeToolInstanceKey(toolId, target);
    if (!key) return null;
    const existing = tools.get(key);
    if (existing) {
        restack(key);
        try { existing.el.focus?.(); } catch { /* ignore */ }
        return key;
    }
    const draftKind = opts.draftKind !== undefined ? opts.draftKind : (TOOL_DRAFT_KINDS[toolId] || '');
    const draftKey = opts.draftKey || (draftKind ? key : '');
    const width = clamp(Number(opts.width) || 410, 300, Math.max(300, (root.clientWidth || 1280) - 32));
    const height = clamp(Number(opts.height) || 620, 320, Math.max(320, (root.clientHeight || 800) - 120));

    const el = document.createElement('section');
    el.className = 'stbs-tool-win';
    el.dataset.tool = toolId;
    el.dataset.key = key;
    el.dataset.target = target;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', opts.title || toolId);
    el.tabIndex = -1;
    el.innerHTML = `
        <header class="stbs-tool-bar">
            <span class="stbs-tool-dot" aria-hidden="true"></span>
            <div class="stbs-tool-title">
                <span class="stbs-tool-name">${escapeHtml(opts.title || '')}</span>
                <span class="stbs-tool-badge" hidden>预览中 · 未应用</span>
            </div>
            <button type="button" class="stbs-tool-close" data-tool-act="close" title="关闭（丢弃未应用草稿）" aria-label="关闭">×</button>
        </header>
        <div class="stbs-tool-body" data-tool-body="1"></div>
    `;

    const rec = {
        key, toolId, target,
        title: opts.title || toolId,
        hostAppId: opts.hostAppId || '',
        hostKey: opts.hostKey || '',
        draftKind: draftKind || '',
        draftKey,
        mount: opts.mount,
        onClose: opts.onClose,
        el,
        bodyEl: el.querySelector('.stbs-tool-body'),
    };
    tools.set(key, rec);
    root.appendChild(el);
    placeNearHost(root, el, rec.hostKey, rec.hostAppId, width, height, tools.size - 1);

    const startDrag = (down) => {
        if (down.pointerType === 'mouse' && down.button !== 0) return;
        if (down.target.closest?.('[data-tool-act]')) return;
        down.preventDefault();
        const r = el.getBoundingClientRect();
        const rr = root.getBoundingClientRect();
        const startX = r.left - rr.left;
        const startY = r.top - rr.top;
        const px = down.clientX;
        const py = down.clientY;
        let moved = false;
        const onMove = (ev) => {
            const dx = ev.clientX - px;
            const dy = ev.clientY - py;
            if (!moved && Math.hypot(dx, dy) < 2) return;
            moved = true;
            const nx = clamp(startX + dx, 4, Math.max(4, (root.clientWidth || window.innerWidth) - el.offsetWidth - 4));
            const ny = clamp(startY + dy, 48, Math.max(48, (root.clientHeight || window.innerHeight) - el.offsetHeight - 4));
            el.style.transform = `translate3d(${Math.round(nx)}px, ${Math.round(ny)}px, 0)`;
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            try { el.releasePointerCapture?.(down.pointerId); } catch { /* ignore */ }
            el.classList.remove('is-dragging');
        };
        try { el.setPointerCapture?.(down.pointerId); } catch { /* ignore */ }
        el.classList.add('is-dragging');
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };
    el.querySelector('.stbs-tool-bar')?.addEventListener('pointerdown', startDrag);
    el.addEventListener('pointerdown', () => restack(key), true);
    el.querySelector('[data-tool-act="close"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        closeToolWindow(key);
    });

    try {
        rec.mount?.(rec.bodyEl, {
            key,
            toolId,
            target,
            draftKey,
            draftKind,
            title: rec.title,
            notify: (m, t) => notify(m, t),
            close: () => closeToolWindow(key),
            refresh: () => {
                if (!tools.has(key)) return;
                rec.bodyEl.textContent = '';
                try { rec.mount?.(rec.bodyEl, {
                    key, toolId, target, draftKey, draftKind, title: rec.title,
                    notify: (m, t) => notify(m, t), close: () => closeToolWindow(key), refresh: () => rec.refresh?.(),
                }); } catch (err) { console.error('[stbs tool] 内容重绘失败', key, err); }
            },
        });
    } catch (err) {
        console.error('[stbs tool] 挂载失败', key, err);
    }
    restack(key);
    paintBadge(rec);
    return key;
}

export function closeToolWindow(key, { silent = false } = {}) {
    const rec = tools.get(key);
    if (!rec) return false;
    const hadDraft = activeDraftOf(rec);
    if (hadDraft && rec.draftKind) {
        try { clearDraft(rec.draftKey, rec.draftKind); } catch { /* ignore */ }
    }
    tools.delete(key);
    try { rec.el.remove(); } catch { /* ignore */ }
    if (hadDraft && !silent) notify('已关闭工具窗，未应用草稿已丢弃', 'info');
    try { rec.onClose?.({ discarded: hadDraft }); } catch (err) { console.error('[stbs tool] 关闭回调异常', key, err); }
    restack();
    return true;
}

export function closeToolWindowsForHost({ hostKey = '', hostAppId = '' } = {}) {
    const keys = [];
    for (const [key, rec] of tools.entries()) {
        if (hostKey && rec.hostKey === hostKey) keys.push(key);
        else if (hostAppId && rec.hostAppId === hostAppId) keys.push(key);
    }
    for (const key of keys) closeToolWindow(key, { silent: true });
    return keys.length;
}

export function escapeTopToolWindow() {
    if (tools.size === 0) return false;
    const keys = orderKeys();
    const top = keys[keys.length - 1];
    if (!top) return false;
    return closeToolWindow(top);
}

export function getOpenToolWindow(key) {
    return tools.get(key) || null;
}

export function hasOpenToolWindows() {
    return tools.size > 0;
}

export function getToolWindowSnapshot() {
    return {
        open: tools.size > 0,
        tools: Array.from(tools.values()).map((rec) => ({
            key: rec.key,
            toolId: rec.toolId,
            target: rec.target,
            hostAppId: rec.hostAppId,
            hostKey: rec.hostKey,
            draftActive: activeDraftOf(rec),
            z: Number(rec.el?.style?.zIndex) || Z_TOOL_MIN,
        })),
    };
}

export { attachRoot as attachToolRoot, detachRoot as detachToolRoot };
