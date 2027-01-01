/**
 * ST-BubbleSkin · 工作台窗口实例管理（纯视图层，不依赖 ui.js）
 * - instanceKey 判重（D16）：同 App 再次打开只聚焦不新开
 * - 懒挂载（D19）：DOM 按需创建；最小化卸 DOM 保留 workspace 记录并标 pending；恢复布局只挂载非最小化窗口
 * - 拖动 / 缩放只改 transform 与尺寸（不重绘内容与壁纸）；交互期间经 onInteracting 通知壳暂停壁纸（D21）
 * - 三档 compact|regular|large、左右边缘半屏吸附、平铺、焦点栈、Esc 栈、宿主关闭级联预留钩子
 */

import { makeInstanceKey } from './instance-key.js';
import { emit } from './view-bus.js';
import { enhanceBubbleSelects } from './ui-select.js';

export const TIER_SIZES = Object.freeze({
    compact: Object.freeze({ w: 380, h: 500 }),
    regular: Object.freeze({ w: 620, h: 640 }),
    large: Object.freeze({ w: 880, h: 760 }),
});
export const TIER_IDS = Object.freeze(['compact', 'regular', 'large']);
export const MENUBAR_HEIGHT = 44;
export const DOCK_RESERVE_HEIGHT = 92;
export const WINDOW_MIN_W = 320;
export const WINDOW_MIN_H = 260;
export const SNAP_EDGE_PX = 26;
export const Z_WINDOW_MIN = 10;
export const Z_WINDOW_MAX = 29;
export const Z_WINDOW_FOCUS = 30;
const TILE_GAP = 8;
const DRAG_THRESHOLD_PX = 3;

function clampNumber(v, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return min;
    if (max < min) return min;
    return Math.min(max, Math.max(min, n));
}

export const WM_VERSION = 'select-enhance-v3'; // 探针用：验证页面加载的是修复后模块

export function createWindowManager(options = {}) {
    const root = options.root || null;
    const layer = options.layer || null;
    const snapIndicator = options.snapIndicator || null;
    const getMeta = typeof options.getMeta === 'function' ? options.getMeta : () => null;
    const getMount = typeof options.getMount === 'function' ? options.getMount : () => null;
    const createDeps = typeof options.createDeps === 'function' ? options.createDeps : () => ({});
    const resolveSubtitle = typeof options.resolveSubtitle === 'function' ? options.resolveSubtitle : () => '';
    const onInteracting = typeof options.onInteracting === 'function' ? options.onInteracting : () => {};
    const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
    // P4b 三区：预留只作用于平铺 / 初始 / 总览，自由拖拽与已保存位置按整块画布算
    const getReserve = typeof options.getReserve === 'function' ? options.getReserve : () => ({ left: 0, right: 0 });
    // P4c：平板 / 手机壳档单 App 全屏，窗口不自由浮动（禁拖 / 禁缩放），记录几何保留给回桌面档
    const canFloat = typeof options.canFloat === 'function' ? options.canFloat : () => true;

    const records = new Map();
    const closeHooks = new Set();
    const interactions = new Set();
    let focusedKey = null;
    let zCounter = 0;
    let seqCounter = 0;
    let destroyed = false;

    /* ---------------- 工作区与几何 ---------------- */

    function getCanvasArea() {
        const width = Math.max(WINDOW_MIN_W, Math.round(root?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280) || 1280));
        const height = Math.max(WINDOW_MIN_H, Math.round(root?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800) || 800));
        const top = MENUBAR_HEIGHT + 4;
        const availH = Math.max(WINDOW_MIN_H, height - top - DOCK_RESERVE_HEIGHT);
        return { left: 0, top, width, height: availH };
    }

    function getWorkArea() {
        const ca = getCanvasArea();
        let reserve = { left: 0, right: 0 };
        try {
            const r = getReserve();
            if (r && typeof r === 'object') reserve = { left: Math.max(0, Number(r.left) || 0), right: Math.max(0, Number(r.right) || 0) };
        } catch { reserve = { left: 0, right: 0 }; }
        const total = ca.width - reserve.left - reserve.right;
        if (total < WINDOW_MIN_W) {
            return { left: 0, top: ca.top, width: ca.width, height: ca.height };
        }
        return { left: reserve.left, top: ca.top, width: total, height: ca.height };
    }

    function constrainRecord(rec) {
        const ca = getCanvasArea();
        rec.w = clampNumber(rec.w, WINDOW_MIN_W, ca.width);
        rec.h = clampNumber(rec.h, WINDOW_MIN_H, ca.height);
        rec.x = clampNumber(rec.x, ca.left, ca.left + Math.max(0, ca.width - rec.w));
        rec.y = clampNumber(rec.y, ca.top, ca.top + Math.max(0, ca.height - rec.h));
    }

    function ordered() {
        return Array.from(records.values()).sort((a, b) => (a.zOrder - b.zOrder) || (a.seq - b.seq));
    }

    function nextZ() {
        zCounter += 1;
        return zCounter;
    }

    function makeRecord(data) {
        const meta = getMeta(data.appId) || {};
        const tier = TIER_IDS.includes(data.tier) ? data.tier : 'regular';
        return {
            key: data.key,
            appId: data.appId,
            profileId: data.profileId || '',
            title: meta.title || data.appId,
            subtitle: '',
            x: Number(data.x),
            y: Number(data.y),
            w: Number(data.w),
            h: Number(data.h),
            tier,
            lastNonLargeTier: tier === 'large' ? 'regular' : tier,
            minimized: data.minimized === true,
            pending: false,
            mounted: false,
            el: null,
            bodyEl: null,
            selObserver: null,
            zOrder: Number.isFinite(Number(data.zOrder)) ? Number(data.zOrder) : 12,
            focus: data.focus && typeof data.focus === 'object' ? data.focus : null,
            seq: ++seqCounter,
            scrollTop: 0,
            _z: Z_WINDOW_MIN,
        };
    }

    function applyGeometry(rec) {
        const el = rec.el;
        if (!el) return;
        el.style.transform = `translate3d(${Math.round(rec.x)}px, ${Math.round(rec.y)}px, 0)`;
        el.style.width = `${Math.round(rec.w)}px`;
        el.style.height = `${Math.round(rec.h)}px`;
        el.dataset.tier = rec.tier;
    }

    function applyTitle(rec) {
        if (!rec.el) return;
        const nameEl = rec.el.querySelector('.stbs-win-name');
        const subEl = rec.el.querySelector('.stbs-win-sub');
        if (nameEl) nameEl.textContent = rec.title;
        const sub = String(resolveSubtitle(rec) || '');
        rec.subtitle = sub;
        if (subEl) {
            subEl.textContent = sub ? `· ${sub}` : '';
            subEl.hidden = !sub;
        }
        rec.el.setAttribute('aria-label', sub ? `${rec.title} · ${sub}` : rec.title);
    }

    function updateZIndexes() {
        const all = ordered();
        let z = Z_WINDOW_MIN;
        for (const rec of all) {
            if (rec.key === focusedKey) continue;
            const capped = Math.min(Z_WINDOW_MAX, z);
            rec._z = capped;
            if (rec.el) rec.el.style.zIndex = String(capped);
            z += 1;
        }
        if (focusedKey && records.has(focusedKey)) {
            const fr = records.get(focusedKey);
            fr._z = Z_WINDOW_FOCUS;
            if (fr.el) fr.el.style.zIndex = String(Z_WINDOW_FOCUS);
        }
        for (const rec of all) {
            if (!rec.el) continue;
            rec.el.classList.toggle('is-focused', rec.key === focusedKey);
        }
    }

    /* ---------------- 挂载 / 卸载 ---------------- */

    function mountRecord(rec) {
        if (destroyed || rec.mounted || rec.minimized) return false;
        const el = document.createElement('section');
        el.className = 'stbs-win';
        el.dataset.key = rec.key;
        el.dataset.app = rec.appId;
        el.dataset.tier = rec.tier;
        el.setAttribute('role', 'dialog');
        el.setAttribute('tabindex', '-1');
        el.innerHTML = `
            <header class="stbs-win-bar" data-win-bar="1">
                <div class="stbs-win-lights">
                    <button type="button" class="stbs-win-light is-close" data-win-act="close" title="关闭" aria-label="关闭"></button>
                    <button type="button" class="stbs-win-light is-min" data-win-act="minimize" title="最小化到 Dock" aria-label="最小化"></button>
                    <button type="button" class="stbs-win-light is-zoom" data-win-act="zoom" title="切换大小档" aria-label="切换大小档"></button>
                </div>
                <div class="stbs-win-title"><span class="stbs-win-name"></span><span class="stbs-win-sub" hidden></span></div>
                <div class="stbs-win-bar-pad" aria-hidden="true"></div>
            </header>
            <div class="stbs-win-body" data-win-body="1"></div>
            <div class="stbs-win-rz stbs-win-rz-n" data-win-rz="n"></div>
            <div class="stbs-win-rz stbs-win-rz-s" data-win-rz="s"></div>
            <div class="stbs-win-rz stbs-win-rz-e" data-win-rz="e"></div>
            <div class="stbs-win-rz stbs-win-rz-w" data-win-rz="w"></div>
            <div class="stbs-win-rz stbs-win-rz-ne" data-win-rz="ne"></div>
            <div class="stbs-win-rz stbs-win-rz-nw" data-win-rz="nw"></div>
            <div class="stbs-win-rz stbs-win-rz-se" data-win-rz="se"></div>
            <div class="stbs-win-rz stbs-win-rz-sw" data-win-rz="sw"></div>
        `;
        rec.el = el;
        rec.bodyEl = el.querySelector('.stbs-win-body');
        rec.mounted = true;
        rec.pending = false;
        bindWindowEvents(rec, el);
        if (layer) layer.appendChild(el);
        applyGeometry(rec);
        applyTitle(rec);

        const mountFn = getMount(rec.appId);
        if (typeof mountFn === 'function') {
            try {
                const ret = mountFn(rec.bodyEl, createDeps(rec));
                // 窗口内容统一增强下拉选择器：视图渲染可能分多帧异步填充，
                // 这里用 MutationObserver 兜底——任何新出现的 stbs-select 都会被自动增强（幂等）
                rec.selObserver = bindSelectEnhancer(rec.bodyEl);
                enhanceBubbleSelects(rec.bodyEl);
                Promise.resolve(ret).catch((err) => {
                    try { console.error('[stbs workbench] 窗口内容异步挂载失败', rec.key, err); } catch { /* ignore */ }
                }).then(() => {
                    if (rec.mounted && rec.bodyEl) enhanceBubbleSelects(rec.bodyEl);
                });
            } catch (err) {
                try { console.error('[stbs workbench] 窗口内容挂载失败', rec.key, err); } catch { /* ignore */ }
            }
        }
        if (rec.scrollTop > 0 && rec.bodyEl) rec.bodyEl.scrollTop = rec.scrollTop;
        return true;
    }

    function unmountDom(rec) {
        if (rec.bodyEl) rec.scrollTop = rec.bodyEl.scrollTop || rec.scrollTop || 0;
        try { rec.selObserver?.disconnect(); } catch { /* ignore */ }
        rec.selObserver = null;
        if (rec.el) rec.el.remove();
        rec.el = null;
        rec.bodyEl = null;
        rec.mounted = false;
    }

    function recMounted(bodyEl) {
        for (const r of records.values()) if (r.bodyEl === bodyEl) return r.mounted === true;
        return false;
    }

    /**
     * 窗口 body 选择器自动增强观察器：视图渲染多为异步分帧，
     * mount 时机增强会跑在 select 落 DOM 之前——观察子树新增节点补增强。
     * 回调必须 debounce：视图一次性渲染大量节点时逐条增强会造成回调风暴。
     */
    function bindSelectEnhancer(bodyEl) {
        if (typeof MutationObserver === 'undefined') return null;
        let timer = null;
        const run = () => {
            timer = null;
            if (recMounted(bodyEl)) enhanceBubbleSelects(bodyEl);
        };
        const obs = new MutationObserver(() => {
            if (timer) return;
            timer = setTimeout(run, 150);
        });
        obs.observe(bodyEl, { childList: true, subtree: true });
        return obs;
    }

    /* ---------------- 焦点 / 层级 ---------------- */

    function emitFocus() {
        emit('focus:changed', { instanceKey: focusedKey });
    }

    function emitChange() {
        if (destroyed) return;
        try { onChange(); } catch (err) { console.error('[stbs workbench] onChange 异常', err); }
    }

    function pickTopVisibleKey(excludeKey) {
        const vis = ordered().filter((r) => !r.minimized && r.key !== excludeKey);
        return vis.length ? vis[vis.length - 1].key : null;
    }

    function focus(key) {
        const rec = records.get(key);
        if (!rec) return false;
        if (rec.minimized) return restore(key);
        if (focusedKey === key) {
            updateZIndexes();
            return true;
        }
        focusedKey = key;
        rec.zOrder = nextZ();
        updateZIndexes();
        emitFocus();
        emitChange();
        return true;
    }

    /* ---------------- 拖动 / 缩放 / 吸附 ---------------- */

    function startInteraction(rec) {
        interactions.add(rec.key);
        onInteracting(true, rec.key);
    }

    function endInteraction(rec) {
        if (!interactions.delete(rec.key)) return;
        onInteracting(interactions.size > 0, rec.key);
    }

    function detectSnapSide(clientX) {
        const wa = getWorkArea();
        if (clientX <= wa.left + SNAP_EDGE_PX) return 'left';
        if (clientX >= wa.left + wa.width - SNAP_EDGE_PX) return 'right';
        return '';
    }

    function showSnapHint(side) {
        if (!snapIndicator) return;
        snapIndicator.hidden = false;
        snapIndicator.dataset.side = side;
    }

    function hideSnapHint() {
        if (!snapIndicator) return;
        snapIndicator.hidden = true;
        snapIndicator.dataset.side = '';
    }

    function beginDrag(rec, downEvent) {
        if (destroyed) return;
        if (!canFloat()) return;
        focus(rec.key);
        const startX = Number(downEvent.clientX) || 0;
        const startY = Number(downEvent.clientY) || 0;
        const origX = rec.x;
        const origY = rec.y;
        let moved = false;
        let lastClientX = startX;

        const onMove = (ev) => {
            const cx = Number(ev.clientX) || 0;
            const dx = cx - startX;
            const dy = (Number(ev.clientY) || 0) - startY;
            if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
            if (!moved) {
                moved = true;
                startInteraction(rec);
                rec.el?.classList.add('is-dragging');
            }
            const ca = getCanvasArea();
            lastClientX = cx;
            rec.x = Math.round(clampNumber(origX + dx, -rec.w + 80, ca.left + ca.width - 80));
            rec.y = Math.round(clampNumber(origY + dy, ca.top, ca.top + Math.max(0, ca.height - 72)));
            applyGeometry(rec);
            const side = detectSnapSide(cx);
            if (side) showSnapHint(side); else hideSnapHint();
        };

        const removeListeners = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
        };

        const finish = () => {
            removeListeners();
            if (!moved) { hideSnapHint(); return; }
            rec.el?.classList.remove('is-dragging');
            hideSnapHint();
            const side = detectSnapSide(lastClientX);
            endInteraction(rec);
            if (side) snap(rec.key, side);
            else emitChange();
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
    }

    function beginResize(rec, dir, downEvent) {
        if (destroyed) return;
        if (!canFloat()) return;
        focus(rec.key);
        const startX = Number(downEvent.clientX) || 0;
        const startY = Number(downEvent.clientY) || 0;
        const orig = { x: rec.x, y: rec.y, w: rec.w, h: rec.h };
        let moved = false;

        const onMove = (ev) => {
            const dx = (Number(ev.clientX) || 0) - startX;
            const dy = (Number(ev.clientY) || 0) - startY;
            if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
            if (!moved) {
                moved = true;
                startInteraction(rec);
                rec.el?.classList.add('is-resizing');
            }
            const ca = getCanvasArea();
            let x = orig.x;
            let y = orig.y;
            let w = orig.w;
            let h = orig.h;
            if (dir.includes('w')) {
                const right = orig.x + orig.w;
                w = clampNumber(orig.w - dx, WINDOW_MIN_W, right - ca.left);
                x = right - w;
            } else if (dir.includes('e')) {
                w = clampNumber(orig.w + dx, WINDOW_MIN_W, ca.left + ca.width - orig.x);
            }
            if (dir.includes('n')) {
                const bottom = orig.y + orig.h;
                h = clampNumber(orig.h - dy, WINDOW_MIN_H, bottom - ca.top);
                y = bottom - h;
            } else if (dir.includes('s')) {
                h = clampNumber(orig.h + dy, WINDOW_MIN_H, Math.max(WINDOW_MIN_H, ca.top + ca.height - orig.y));
            }
            rec.x = Math.round(x);
            rec.y = Math.round(y);
            rec.w = Math.round(w);
            rec.h = Math.round(h);
            applyGeometry(rec);
        };

        const removeListeners = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
        };

        const finish = () => {
            removeListeners();
            if (!moved) return;
            rec.el?.classList.remove('is-resizing');
            endInteraction(rec);
            emitChange();
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
    }

    /* ---------------- 对外操作 ---------------- */

    function openApp(appId, opts = {}) {
        if (destroyed) return null;
        const meta = getMeta(appId);
        if (!meta) return null;
        let profileId = typeof opts.profileId === 'string' ? opts.profileId : '';
        if (!meta.multiInstanceByProfile) profileId = '';
        const key = makeInstanceKey('app', appId, profileId);
        if (!key) return null;
        const existing = records.get(key);
        if (existing) {
            if (opts.focus && typeof opts.focus === 'object') existing.focus = opts.focus;
            if (opts.activate !== false) {
                if (existing.minimized) restore(key);
                else focus(key);
            }
            // 窗口已打开时点组件卡 / 直达：重挂一次消费 focus，开窗即定位选中
            if (existing.focus && !existing.minimized) refresh(key);
            return key;
        }
        const wa = getWorkArea();
        const ca = getCanvasArea();
        const g = opts.geom && typeof opts.geom === 'object' ? opts.geom : null;
        const tier = TIER_IDS.includes(opts.tier) ? opts.tier : (g && TIER_IDS.includes(g.tier) ? g.tier : 'regular');
        const size = TIER_SIZES[tier];
        let w = Math.min(size.w, ca.width);
        let h = Math.min(size.h, ca.height);
        if (g && Number.isFinite(Number(g.w))) w = clampNumber(g.w, WINDOW_MIN_W, ca.width);
        if (g && Number.isFinite(Number(g.h))) h = clampNumber(g.h, WINDOW_MIN_H, ca.height);
        if (Number.isFinite(Number(opts.w))) w = clampNumber(opts.w, WINDOW_MIN_W, ca.width);
        if (Number.isFinite(Number(opts.h))) h = clampNumber(opts.h, WINDOW_MIN_H, ca.height);
        let x;
        let y;
        if (g && Number.isFinite(Number(g.x))) {
            // 已保存位置按整块画布约束（自由拖拽覆盖到栏上不拉回）
            x = clampNumber(g.x, ca.left, ca.left + Math.max(0, ca.width - w));
            y = clampNumber(g.y, ca.top, ca.top + Math.max(0, ca.height - h));
        } else {
            // 新窗初始位置落在预留后的工作区（三区时避开左右两栏）
            const visCount = ordered().filter((r) => !r.minimized).length;
            const step = visCount % 6;
            x = clampNumber(wa.left + 72 + step * 30, wa.left, wa.left + Math.max(0, wa.width - w));
            y = clampNumber(wa.top + 24 + step * 26, wa.top, wa.top + Math.max(0, wa.height - h));
        }
        const rec = makeRecord({ key, appId, profileId, x, y, w, h, tier, minimized: false, zOrder: nextZ(), focus: opts.focus || null });
        records.set(key, rec);
        if (opts.activate !== false) focusedKey = key;
        mountRecord(rec);
        updateZIndexes();
        if (opts.activate !== false) emitFocus();
        emitChange();
        return key;
    }

    function minimize(key) {
        const rec = records.get(key);
        if (!rec || rec.minimized) return false;
        const prevFocus = focusedKey;
        unmountDom(rec);
        rec.minimized = true;
        rec.pending = true;
        if (focusedKey === key) focusedKey = pickTopVisibleKey(key);
        updateZIndexes();
        if (prevFocus !== focusedKey) emitFocus();
        emitChange();
        return true;
    }

    function restore(key) {
        const rec = records.get(key);
        if (!rec) return false;
        if (!rec.minimized && rec.mounted) return focus(key);
        rec.minimized = false;
        rec.pending = false;
        focusedKey = key;
        rec.zOrder = nextZ();
        mountRecord(rec);
        updateZIndexes();
        emitFocus();
        emitChange();
        return true;
    }

    function toggleMinimize(key) {
        const rec = records.get(key);
        if (!rec) return false;
        return rec.minimized ? restore(key) : minimize(key);
    }

    function minimizeAll() {
        const visible = ordered().filter((r) => !r.minimized);
        if (visible.length === 0) return 0;
        const prevFocus = focusedKey;
        let n = 0;
        for (const rec of visible) {
            unmountDom(rec);
            rec.minimized = true;
            rec.pending = true;
            n += 1;
        }
        if (focusedKey && records.get(focusedKey)?.minimized) focusedKey = null;
        updateZIndexes();
        if (prevFocus !== focusedKey) emitFocus();
        emitChange();
        return n;
    }

    function close(key) {
        const rec = records.get(key);
        if (!rec) return false;
        // 宿主关闭级联预留钩子：返回需要一并关闭的实例键数组（P1b 工具窗挂这里）
        const extras = [];
        for (const hook of Array.from(closeHooks)) {
            try {
                const res = hook({ key: rec.key, appId: rec.appId, profileId: rec.profileId });
                if (Array.isArray(res)) extras.push(...res);
            } catch (err) {
                try { console.error('[stbs workbench] 关闭钩子异常', err); } catch { /* ignore */ }
            }
        }
        const prevFocus = focusedKey;
        unmountDom(rec);
        records.delete(key);
        interactions.delete(key);
        if (focusedKey === key) focusedKey = pickTopVisibleKey(key);
        updateZIndexes();
        if (prevFocus !== focusedKey) emitFocus();
        emitChange();
        for (const ek of extras) {
            if (ek && ek !== key && records.has(ek)) close(ek);
        }
        return true;
    }

    function closeAll() {
        for (const key of Array.from(records.keys())) close(key);
        return records.size === 0;
    }

    function zoom(key) {
        const rec = records.get(key);
        if (!rec) return false;
        if (rec.tier === 'large') return setTier(key, rec.lastNonLargeTier || 'regular');
        rec.lastNonLargeTier = rec.tier === 'large' ? 'regular' : rec.tier;
        return setTier(key, 'large');
    }

    function setTier(key, tier) {
        const rec = records.get(key);
        if (!rec || !TIER_IDS.includes(tier)) return false;
        const ca = getCanvasArea();
        const size = TIER_SIZES[tier];
        rec.w = Math.min(size.w, ca.width);
        rec.h = Math.min(size.h, ca.height);
        rec.x = clampNumber(rec.x, ca.left, ca.left + Math.max(0, ca.width - rec.w));
        rec.y = clampNumber(rec.y, ca.top, ca.top + Math.max(0, ca.height - rec.h));
        rec.tier = tier;
        if (tier !== 'large') rec.lastNonLargeTier = tier;
        applyGeometry(rec);
        emitChange();
        return true;
    }

    function moveTo(key, x, y) {
        const rec = records.get(key);
        if (!rec) return false;
        const ca = getCanvasArea();
        rec.x = clampNumber(x, ca.left, ca.left + Math.max(0, ca.width - rec.w));
        rec.y = clampNumber(y, ca.top, ca.top + Math.max(0, ca.height - rec.h));
        applyGeometry(rec);
        emitChange();
        return true;
    }

    function resizeTo(key, w, h) {
        const rec = records.get(key);
        if (!rec) return false;
        const ca = getCanvasArea();
        rec.w = clampNumber(w, WINDOW_MIN_W, ca.width);
        rec.h = clampNumber(h, WINDOW_MIN_H, ca.height);
        rec.x = clampNumber(rec.x, ca.left, ca.left + Math.max(0, ca.width - rec.w));
        rec.y = clampNumber(rec.y, ca.top, ca.top + Math.max(0, ca.height - rec.h));
        applyGeometry(rec);
        emitChange();
        return true;
    }

    function snap(key, side) {
        const rec = records.get(key);
        if (!rec) return false;
        if (side !== 'left' && side !== 'right') return false;
        if (!TIER_IDS.includes(rec.tier)) rec.tier = 'regular';
        const wa = getWorkArea();
        const half = Math.floor(wa.width / 2);
        rec.w = half;
        rec.h = wa.height;
        rec.x = side === 'right' ? wa.left + wa.width - half : wa.left;
        rec.y = wa.top;
        rec.snapSide = side;
        applyGeometry(rec);
        emitChange();
        return true;
    }

    function tile() {
        const visible = ordered().filter((r) => !r.minimized && r.mounted);
        if (visible.length === 0) return false;
        const wa = getWorkArea();
        const n = visible.length;
        const cols = n <= 3 ? n : Math.ceil(Math.sqrt(n));
        const rows = Math.ceil(n / cols);
        const cellW = Math.floor((wa.width - TILE_GAP * (cols - 1)) / cols);
        const cellH = Math.floor((wa.height - TILE_GAP * (rows - 1)) / rows);
        visible.forEach((rec, i) => {
            const c = i % cols;
            const r = Math.floor(i / cols);
            rec.x = wa.left + c * (cellW + TILE_GAP);
            rec.y = wa.top + r * (cellH + TILE_GAP);
            rec.w = cellW;
            rec.h = cellH;
            applyGeometry(rec);
        });
        emitChange();
        return true;
    }

    /**
     * P3：布局预设（tile 平铺 / split 左右对照 / three 三栏 / preview 预览优先）。
     * - split / three：取聚焦窗 + 最近窗口占满整高，多出的可见窗最小化到 Dock
     * - preview：所有可见窗在左侧一列纵向堆叠，右侧留空露出壁纸预览
     */
    function applyLayoutPreset(name) {
        const preset = String(name || '');
        if (preset === 'tile') return tile();
        const wa = getWorkArea();
        const vis = ordered().filter((r) => !r.minimized);
        if (vis.length === 0) return false;
        const focused = vis.find((r) => r.key === focusedKey);
        const order = focused ? [focused, ...vis.filter((r) => r.key !== focusedKey)] : vis.slice().reverse();
        const place = (rec, x, y, w, h) => {
            rec.x = Math.round(x);
            rec.y = Math.round(y);
            rec.w = Math.round(Math.max(WINDOW_MIN_W, w));
            rec.h = Math.round(Math.max(WINDOW_MIN_H, h));
            applyGeometry(rec);
        };
        if (preset === 'split' || preset === 'three') {
            // 对照 / 三栏占满整块画布（含三区右侧预览栏）：预览优先是留给预览的专用预设
            const ca = getCanvasArea();
            const maxN = preset === 'split' ? 2 : 3;
            const take = order.slice(0, maxN);
            const rest = vis.filter((r) => !take.includes(r));
            const n = take.length;
            const cw = Math.floor((ca.width - TILE_GAP * (n - 1)) / n);
            take.forEach((rec, i) => place(rec, ca.left + i * (cw + TILE_GAP), ca.top, cw, ca.height));
            rest.forEach((rec) => minimize(rec.key));
            emitChange();
            return true;
        }
        if (preset === 'preview') {
            const n = order.length;
            const colW = Math.min(wa.width, Math.max(WINDOW_MIN_W, Math.min(Math.round(wa.width * 0.44), wa.width - 260)));
            const eachH = Math.floor((wa.height - TILE_GAP * (n - 1)) / n);
            order.forEach((rec, i) => place(rec, wa.left, wa.top + i * (eachH + TILE_GAP), colW, Math.max(WINDOW_MIN_H, eachH)));
            emitChange();
            return true;
        }
        return false;
    }

    /**
     * 窗口局部刷新（D15）：只重建该窗口内容，保留窗口元素、位置与滚动。
     */
    function refresh(key) {
        const rec = records.get(key);
        if (!rec || !rec.mounted || !rec.bodyEl || rec._refreshing) return false;
        rec._refreshing = true;
        try {
        const mountFn = getMount(rec.appId);
        if (typeof mountFn !== 'function') return false;
        const top = rec.bodyEl.scrollTop;
        // 刷新前记住列表容器（左栏列表）的滚动位置，重挂载后还原，避免选中/开关后跳回顶部
        const savedScrolls = Array.from(rec.bodyEl.querySelectorAll('.wbv-list, .wbch-list')).map((el) => ({ top: el.scrollTop, left: el.scrollLeft }));
        rec.bodyEl.textContent = '';
        let asyncMount = null;
        try {
            asyncMount = mountFn(rec.bodyEl, createDeps(rec));
        } catch (err) {
            try { console.error('[stbs workbench] 窗口刷新失败', rec.key, err); } catch { /* ignore */ }
        }
        // 局部刷新重建内容后同样补一次增强，避免刷新一轮 select 退回原生样式
        // mount 可能为 async，完成后再补一次兜底
        enhanceBubbleSelects(rec.bodyEl);
        Promise.resolve(asyncMount).catch((err) => {
            try { console.error('[stbs workbench] 窗口异步刷新失败', rec.key, err); } catch { /* ignore */ }
        }).then(() => {
            if (rec.mounted && rec.bodyEl) {
                enhanceBubbleSelects(rec.bodyEl);
                rec.bodyEl.scrollTop = top;
            }
        });
        rec.bodyEl.scrollTop = top;
        Array.from(rec.bodyEl.querySelectorAll('.wbv-list, .wbch-list')).forEach((el, i) => {
            const sv = savedScrolls[i];
            if (!sv) return;
            try { el.scrollTop = sv.top; el.scrollLeft = sv.left; } catch { /* ignore */ }
        });
        applyTitle(rec);
        return true;
        } finally {
            rec._refreshing = false;
        }
    }

    function refreshTitles() {
        for (const rec of records.values()) applyTitle(rec);
    }

    function restoreFromWorkspace(ws) {
        if (!ws || !Array.isArray(ws.windows)) return 0;
        const list = ws.windows.slice().sort((a, b) => (Number(a.z) || 0) - (Number(b.z) || 0));
        let maxZ = zCounter;
        for (const item of list) {
            if (!item || typeof item !== 'object') continue;
            const meta = getMeta(item.appId);
            if (!meta) continue;
            const key = makeInstanceKey('app', item.appId, item.profileId || '');
            if (!key || records.has(key)) continue;
            const z = Number.isFinite(Number(item.z)) ? Number(item.z) : 12;
            maxZ = Math.max(maxZ, z);
            const rec = makeRecord({
                key,
                appId: item.appId,
                profileId: item.profileId || '',
                x: item.x,
                y: item.y,
                w: item.w,
                h: item.h,
                tier: item.tier,
                minimized: item.minimized === true,
                zOrder: z,
            });
            constrainRecord(rec);
            records.set(key, rec);
            if (rec.minimized) {
                // D19：最小化项不立即创建 DOM，保留 workspace 记录并标 pending，待 Dock 激活再挂载
                rec.pending = true;
                continue;
            }
            mountRecord(rec);
        }
        zCounter = maxZ;
        const wsFocus = typeof ws.focused === 'string' ? ws.focused : '';
        const focusRec = wsFocus ? records.get(wsFocus) : null;
        if (focusRec && !focusRec.minimized) {
            focusedKey = focusRec.key;
            focusRec.zOrder = nextZ();
        } else {
            const top = ordered().filter((r) => !r.minimized).pop();
            focusedKey = top ? top.key : null;
            if (top) top.zOrder = nextZ();
        }
        updateZIndexes();
        emitFocus();
        return records.size;
    }

    function snapshotWindows() {
        return ordered().map((rec) => ({
            key: rec.key,
            appId: rec.appId,
            profileId: rec.profileId,
            x: Math.round(rec.x),
            y: Math.round(rec.y),
            w: Math.round(rec.w),
            h: Math.round(rec.h),
            tier: rec.tier,
            minimized: rec.minimized === true,
            z: rec.key === focusedKey ? Z_WINDOW_FOCUS : (Number.isFinite(rec._z) ? rec._z : Z_WINDOW_MIN),
        }));
    }

    /** P4b：画布尺寸 / 形态变化后把窗口拉回画布内（窗口化拖到小画布、三区切换时用） */
    function reflow() {
        let n = 0;
        for (const rec of records.values()) {
            const before = { x: rec.x, y: rec.y, w: rec.w, h: rec.h };
            constrainRecord(rec);
            if (before.x !== rec.x || before.y !== rec.y || before.w !== rec.w || before.h !== rec.h) {
                applyGeometry(rec);
                n += 1;
            }
        }
        if (n > 0) emitChange();
        return n;
    }

    function getState() {
        return {
            focused: focusedKey,
            workArea: getWorkArea(),
            canvas: getCanvasArea(),
            windows: ordered().map((rec) => ({
                key: rec.key,
                appId: rec.appId,
                profileId: rec.profileId,
                x: Math.round(rec.x),
                y: Math.round(rec.y),
                w: Math.round(rec.w),
                h: Math.round(rec.h),
                tier: rec.tier,
                minimized: rec.minimized,
                pending: rec.pending,
                mounted: rec.mounted,
                z: rec.key === focusedKey ? Z_WINDOW_FOCUS : (Number.isFinite(rec._z) ? rec._z : Z_WINDOW_MIN),
                subtitle: rec.subtitle || '',
            })),
        };
    }

    function getTopKey() {
        if (focusedKey && records.has(focusedKey)) return focusedKey;
        const vis = ordered().filter((r) => !r.minimized);
        if (vis.length) return vis[vis.length - 1].key;
        const all = ordered();
        return all.length ? all[all.length - 1].key : null;
    }

    /**
     * Esc 栈：关闭当前最前窗口，返回被关闭的实例键；无窗口时返回 null（由壳决定是否退出工作台）。
     */
    function escapeTop() {
        const key = getTopKey();
        if (!key) return null;
        close(key);
        return key;
    }

    function registerCloseHook(fn) {
        if (typeof fn !== 'function') return () => {};
        closeHooks.add(fn);
        return () => closeHooks.delete(fn);
    }

    function bindWindowEvents(rec, el) {
        el.querySelectorAll('[data-win-act]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const act = btn.dataset.winAct;
                if (act === 'close') close(rec.key);
                else if (act === 'minimize') minimize(rec.key);
                else if (act === 'zoom') zoom(rec.key);
            });
        });
        const bar = el.querySelector('[data-win-bar]');
        if (bar) {
            bar.addEventListener('pointerdown', (e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                if (e.target.closest?.('[data-win-act]')) return;
                beginDrag(rec, e);
            });
            bar.addEventListener('dblclick', (e) => {
                if (e.target.closest?.('[data-win-act]')) return;
                zoom(rec.key);
            });
        }
        el.querySelectorAll('[data-win-rz]').forEach((handle) => {
            handle.addEventListener('pointerdown', (e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                beginResize(rec, handle.dataset.winRz, e);
            });
        });
    }

    const onLayerPointerDown = (e) => {
        if (destroyed) return;
        const el = e.target.closest?.('.stbs-win');
        if (!el) return;
        const key = el.dataset.key;
        if (key && key !== focusedKey && records.has(key)) focus(key);
    };
    if (layer) layer.addEventListener('pointerdown', onLayerPointerDown, true);

    function destroy() {
        destroyed = true;
        if (layer) layer.removeEventListener('pointerdown', onLayerPointerDown, true);
        for (const rec of records.values()) {
            if (rec.el) rec.el.remove();
            rec.el = null;
            rec.bodyEl = null;
            rec.mounted = false;
        }
        records.clear();
        interactions.clear();
        closeHooks.clear();
        focusedKey = null;
    }

    return {
        getWorkArea,
        openApp,
        focus,
        close,
        closeAll,
        minimize,
        restore,
        toggleMinimize,
        minimizeAll,
        zoom,
        setTier,
        moveTo,
        resizeTo,
        snap,
        tile,
        applyLayoutPreset,
        refresh,
        refreshTitles,
        reflow,
        getCanvasArea,
        restoreFromWorkspace,
        snapshotWindows,
        getState,
        getFocusedKey: () => focusedKey,
        getRecord: (key) => records.get(key) || null,
        has: (key) => records.has(key),
        findByApp: (appId, profileId) => {
            for (const rec of records.values()) {
                if (rec.appId !== appId) continue;
                if (profileId !== undefined && rec.profileId !== profileId) continue;
                return rec;
            }
            return null;
        },
        listWindows: () => ordered(),
        isInteracting: () => interactions.size > 0,
        isInteractingWith: (key) => interactions.has(key),
        escapeTop,
        registerCloseHook,
        destroy,
    };
}
