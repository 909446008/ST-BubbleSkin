/**
 * ST-BubbleSkin · 桌面组件层（P4b，D26）
 * - 浮在壁纸之上、窗口之下（z-index 2），只读信息位：不拨开关、不写业务数据
 * - 默认左栏纵向列；整卡拖标题栏（8px 网格 + 邻近对齐线）、右下角调尺寸、折叠、× 收进组件库
 * - 「组件」入口打开组件库换卡 / 整理 / 恢复默认布局；布局态只存 workspace.widgets
 * - 三区（D25）：画布 ≥1440 自动显示组件列 + 右预览栏；1080–1439 默认隐藏，可由「组件」手动打开叠在壁纸上
 * - 懒挂载：层不可见时不建卡 DOM，首次可见才渲染
 */

import { getWorkspace, updateWorkspace } from './workspace-store.js';
import { getSettings, DEMO_CHAR_NAME, DEMO_CHAR_2_NAME } from './settings.js';
import { getAiProfiles } from './ai-client.js';
import { getImageProfiles } from './image-profiles.js';
import { getAvatarQueueSnapshot } from './avatar-queue.js';
import { getDraft, LEGACY_DRAFT_KEYS } from './draft-registry.js';
import { resolveCharacterVisual } from './palettes.js';
import { resolveBubbleMotion, MOTION_PRESETS } from './motion.js';
import { buildDynamicDefaultSample } from './preview-sample.js';
import { testParseText } from './parser.js';
import { collectWidgetCharItems } from './ui-wb-chars-view.js';
import { observeContainer } from './form-factor.js';
import { WIDGET_REGISTRY, getWidgetDef } from './widget-registry.js';
import {
    extractFormatRules, collectFormatRows, collectCharRows, buildStatusSummary,
    collectAnomalies, buildCombination, judgeUnconfigured,
} from './widget-data.js';

export const THREE_ZONE_MIN_WIDTH = 1440;
export const THREE_ZONE_LEFT_RESERVE = 320;
export const THREE_ZONE_RIGHT_RESERVE = 364;
export const WIDGET_COL_X = 16;
export const WIDGET_COL_Y = 56;
export const WIDGET_COL_W = 300;
export const WIDGET_GAP = 12;
export const WIDGET_SNAP = 8;
export const WIDGET_COLLAPSED_H = 44;
export const WIDGET_COLUMN_MAX_W = 360;

const TOOL_DRAFT_KEYS = Object.freeze({
    style: 'tool:ai-style:main',
    palettes: 'tool:ai-palette:main',
    format: 'tool:ai-format:main',
});

function esc(v) {
    return String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function clampNum(v, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return min;
    if (max < min) return min;
    return Math.min(max, Math.max(min, n));
}

function snap8(v) {
    return Math.round(v / WIDGET_SNAP) * WIDGET_SNAP;
}

/* ---------------- 只读上下文（每次 refresh 现算，不缓存业务数据） ---------------- */

function collectBubbleCounts() {
    const map = {};
    try {
        document.querySelectorAll('#chat .stbs-bubble[data-stbs-norm]').forEach((el) => {
            if (el.dataset.stbsIsUser === '1') return;
            const name = el.dataset.stbsName || el.dataset.stbsNorm || '';
            if (!name) return;
            map[name] = (map[name] || 0) + 1;
        });
    } catch { /* ignore */ }
    return map;
}

function buildWidgetContext() {
    const s = getSettings();
    let chars = [];
    try { chars = collectCharRows(collectWidgetCharItems(), collectBubbleCounts()); } catch { chars = []; }
    const rules = extractFormatRules(s.ruleGroups);
    const styleDraft = getDraft(TOOL_DRAFT_KEYS.style, 'style') || getDraft(LEGACY_DRAFT_KEYS.style, 'style') || null;
    const paletteDraft = getDraft(TOOL_DRAFT_KEYS.palettes, 'palettes') || getDraft(LEGACY_DRAFT_KEYS.palettes, 'palettes') || null;
    const formatDraft = getDraft(TOOL_DRAFT_KEYS.format, 'format') || getDraft(LEGACY_DRAFT_KEYS.format, 'format') || null;
    const demo1 = s.demoProfile?.displayName || DEMO_CHAR_NAME;
    const demo2 = s.demoProfile2?.displayName || DEMO_CHAR_2_NAME;
    let sampleText = '';
    try {
        if (formatDraft && formatDraft.sampleOutput) sampleText = formatDraft.sampleOutput;
        else sampleText = (s.previewSampleText && s.previewSampleText.trim())
            ? s.previewSampleText
            : buildDynamicDefaultSample(s.ruleGroups, demo1, demo2);
    } catch { sampleText = ''; }
    let parsed = [];
    try { parsed = testParseText(sampleText, s.ruleGroups) || []; } catch { parsed = []; }
    const format = collectFormatRows({ rules, parsed, sampleAvailable: Boolean(String(sampleText || '').trim()) });
    const status = buildStatusSummary({ charCount: chars.length, formatRows: format.rows, settings: s });
    let aiProfiles = [];
    let imageProfiles = [];
    try { aiProfiles = getAiProfiles(); } catch { aiProfiles = []; }
    try { imageProfiles = getImageProfiles(); } catch { imageProfiles = []; }
    const unconf = judgeUnconfigured({ aiProfiles, imageProfiles, settings: s });
    let failedCount = 0;
    try {
        const snap = getAvatarQueueSnapshot();
        failedCount = (snap.records || []).filter((r) => r && r.status === 'error').length;
    } catch { failedCount = 0; }
    const cloudPending = Array.isArray(s.cloudMirrorIds?.orphans) ? s.cloudMirrorIds.orphans.length : 0;
    const anomalies = collectAnomalies({
        formatRows: format.rows,
        drafts: { style: Boolean(styleDraft), palettes: Boolean(paletteDraft), format: Boolean(formatDraft) },
        ai: unconf.ai,
        image: unconf.image,
        queue: { failedCount },
        cloud: { pending: cloudPending },
    });

    // 当前生效组合（放右预览栏顶一行，不做卡）
    let combo = null;
    try {
        const prof = s.demoProfile || {};
        const vis = resolveCharacterVisual({ rawName: demo1, isUnknown: false, profileOverride: prof });
        const mo = resolveBubbleMotion({ type: 'dialogue', rawName: demo1, styleId: vis.style?.id || 'pill', profileOverride: prof });
        const motionName = (MOTION_PRESETS.find((x) => x.id === mo.id) || {}).name || mo.id;
        const firstMood = (parsed.find((it) => it && it.kind === 'bubble' && it.mood) || {}).mood || '';
        const pcol = vis.palette ? (vis.palette.dark || vis.palette) : null;
        const dots = pcol ? [pcol.accent, pcol.bg, pcol.text].filter(Boolean) : [];
        combo = buildCombination({
            style: vis.style || { name: '圆润泡泡' },
            palette: vis.palette || { name: '未选' },
            motion: { name: motionName },
            mood: { name: firstMood || '默认', sample: true },
            dots,
        });
    } catch { combo = buildCombination({}); }

    return { chars, format: format.rows, formatCounts: format, status, anomalies, combo };
}

/* ---------------- 组件层控制器 ---------------- */

export function createDesktopWidgets(options = {}) {
    const root = options.root || null;
    const layerEl = options.layerEl || null;
    const comboEl = options.comboEl || null;
    const libEl = options.libEl || null;
    const libBtn = options.libBtn || null;
    const openApp = typeof options.openApp === 'function' ? options.openApp : () => {};
    const notify = typeof options.notify === 'function' ? options.notify : () => {};

    let destroyed = false;
    let layout = null;
    let ctx = null;
    let dragState = null;
    let guides = [];
    let guidesEl = null;
    let libOpen = false;
    let forcedOpen = false;
    let manualHidden = false;
    let ro = null;
    const pulseTimers = new Map();

    function isThreeZone() {
        return Boolean(root && (Number(root.clientWidth) || 0) >= THREE_ZONE_MIN_WIDTH);
    }

    function layerOpen() {
        if (manualHidden) return false;
        return isThreeZone() || forcedOpen;
    }

    function defaultLayoutMap() {
        const map = {};
        let y = WIDGET_COL_Y;
        for (const def of WIDGET_REGISTRY) {
            const h = def.defaultCollapsed ? WIDGET_COLLAPSED_H : def.defaultSize.h;
            map[def.id] = {
                id: def.id,
                x: WIDGET_COL_X,
                y,
                w: def.defaultSize.w,
                h: def.defaultSize.h,
                collapsed: def.defaultCollapsed === true,
                visible: true,
            };
            y += h + WIDGET_GAP;
        }
        return map;
    }

    function ensureLayout() {
        if (layout) return layout;
        const defaults = defaultLayoutMap();
        const stored = getWorkspace()?.widgets;
        const list = Array.isArray(stored) ? stored : [];
        const out = {};
        for (const def of WIDGET_REGISTRY) {
            const base = defaults[def.id];
            const old = list.find((r) => r && r.id === def.id);
            if (old) {
                out[def.id] = {
                    id: def.id,
                    x: clampNum(old.x, 0, 8000),
                    y: clampNum(old.y, WIDGET_COL_Y, 8000),
                    w: clampNum(old.w, def.minSize.w, 2400),
                    h: clampNum(old.h, def.minSize.h, 2000),
                    collapsed: old.collapsed === true,
                    visible: old.visible !== false,
                };
            } else {
                out[def.id] = { ...base };
            }
        }
        layout = out;
        return layout;
    }

    function serializeLayout(rec) {
        return {
            id: rec.id,
            x: Math.round(rec.x),
            y: Math.round(rec.y),
            w: Math.round(rec.w),
            h: Math.round(rec.h),
            collapsed: rec.collapsed === true,
            visible: rec.visible !== false,
        };
    }

    function persist() {
        if (!layout) return;
        try {
            const list = WIDGET_REGISTRY.map((d) => layout[d.id]).filter(Boolean).map(serializeLayout);
            updateWorkspace({ widgets: list });
        } catch { /* ignore */ }
    }

    function cardHeight(rec) {
        return rec.collapsed ? WIDGET_COLLAPSED_H : rec.h;
    }

    function applyCardBox(card, rec) {
        card.style.transform = `translate3d(${Math.round(rec.x)}px, ${Math.round(rec.y)}px, 0)`;
        card.style.width = `${Math.round(rec.w)}px`;
        card.style.height = rec.collapsed ? '' : `${Math.round(rec.h)}px`;
        card.classList.toggle('is-collapsed', Boolean(rec.collapsed));
        const body = card.querySelector('.stbs-wg-body');
        if (body) body.hidden = Boolean(rec.collapsed);
        const btn = card.querySelector('[data-wg-act="collapse"]');
        if (btn) {
            btn.textContent = rec.collapsed ? '＋' : '－';
            btn.title = rec.collapsed ? '展开' : '折叠';
            btn.setAttribute('aria-label', rec.collapsed ? '展开' : '折叠');
            btn.setAttribute('aria-expanded', rec.collapsed ? 'false' : 'true');
        }
    }

    function hideGuides() {
        guides = [];
        if (guidesEl) guidesEl.innerHTML = '';
    }

    function showGuides(lines) {
        if (!guidesEl) return;
        guidesEl.innerHTML = lines.map((g) => `<i class="stbs-wg-guide is-${g.axis}" style="${g.axis === 'v' ? 'left' : 'top'}:${Math.round(g.pos)}px"></i>`).join('');
    }

    function computeGuides(rec, nx, ny) {
        const w = rec.w;
        const h = cardHeight(rec);
        const cw = Number(root?.clientWidth) || 1440;
        const ch = Number(root?.clientHeight) || 900;
        const vTargets = [0, WIDGET_COL_X, cw - THREE_ZONE_RIGHT_RESERVE, cw];
        const hTargets = [WIDGET_COL_Y, ch];
        for (const def of WIDGET_REGISTRY) {
            if (def.id === rec.id) continue;
            const o = layout[def.id];
            if (!o || !o.visible) continue;
            vTargets.push(o.x, o.x + o.w / 2, o.x + o.w);
            hTargets.push(o.y, o.y + cardHeight(o) / 2, o.y + cardHeight(o));
        }
        const TH = 6;
        let bestX = null;
        for (const edge of [nx, nx + w / 2, nx + w]) {
            for (const t of vTargets) {
                const d = t - edge;
                if (Math.abs(d) <= TH && (bestX === null || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, pos: t };
            }
        }
        let bestY = null;
        for (const edge of [ny, ny + h / 2, ny + h]) {
            for (const t of hTargets) {
                const d = t - edge;
                if (Math.abs(d) <= TH && (bestY === null || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, pos: t };
            }
        }
        const lines = [];
        let x = nx;
        let y = ny;
        if (bestX) { x = nx + bestX.d; lines.push({ axis: 'v', pos: bestX.pos }); }
        if (bestY) { y = ny + bestY.d; lines.push({ axis: 'h', pos: bestY.pos }); }
        return { x, y, lines };
    }

    function clampCard(rec) {
        const cw = Math.max(360, Number(root?.clientWidth) || 1440);
        const ch = Math.max(320, Number(root?.clientHeight) || 900);
        const def = getWidgetDef(rec.id);
        rec.w = Math.round(clampNum(rec.w, def?.minSize.w || 160, Math.max(def?.minSize.w || 160, cw - 8)));
        rec.h = Math.round(clampNum(rec.h, def?.minSize.h || 80, Math.max(def?.minSize.h || 80, ch - WIDGET_COL_Y - 8)));
        rec.x = Math.round(clampNum(rec.x, 0, Math.max(0, cw - 80)));
        rec.y = Math.round(clampNum(rec.y, WIDGET_COL_Y, Math.max(WIDGET_COL_Y, ch - 44)));
    }

    function clampAll() {
        if (!layout) return;
        for (const def of WIDGET_REGISTRY) {
            const rec = layout[def.id];
            if (!rec) continue;
            clampCard(rec);
        }
    }

    /* ---------------- 拖动 / 缩放 ---------------- */

    function startDrag(rec, card, downEvent) {
        if (destroyed) return;
        const startX = Number(downEvent.clientX) || 0;
        const startY = Number(downEvent.clientY) || 0;
        const origX = rec.x;
        const origY = rec.y;
        let moved = false;
        dragState = rec.id;

        const onMove = (ev) => {
            const dx = (Number(ev.clientX) || 0) - startX;
            const dy = (Number(ev.clientY) || 0) - startY;
            if (!moved && Math.hypot(dx, dy) < 3) return;
            if (!moved) { moved = true; card.classList.add('is-dragging'); }
            let nx = snap8(origX + dx);
            let ny = snap8(origY + dy);
            const snapped = computeGuides(rec, nx, ny);
            nx = snapped.x;
            ny = snapped.y;
            const cw = Number(root?.clientWidth) || 1440;
            const ch = Number(root?.clientHeight) || 900;
            rec.x = Math.round(clampNum(nx, 0, Math.max(0, cw - 80)));
            rec.y = Math.round(clampNum(ny, WIDGET_COL_Y, Math.max(WIDGET_COL_Y, ch - 40)));
            applyCardBox(card, rec);
            showGuides(snapped.lines);
        };
        const remove = () => window.removeEventListener('pointermove', onMove);
        const finish = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            card.classList.remove('is-dragging');
            hideGuides();
            dragState = null;
            if (moved) { clampCard(rec); applyCardBox(card, rec); persist(); }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
        void remove;
    }

    function startResize(rec, card, downEvent) {
        if (destroyed) return;
        const def = getWidgetDef(rec.id);
        const minW = def?.minSize.w || 160;
        const minH = def?.minSize.h || 80;
        const startX = Number(downEvent.clientX) || 0;
        const startY = Number(downEvent.clientY) || 0;
        const origW = rec.w;
        const origH = rec.h;
        let moved = false;
        dragState = rec.id;
        downEvent.preventDefault?.();
        downEvent.stopPropagation?.();

        const onMove = (ev) => {
            const dx = (Number(ev.clientX) || 0) - startX;
            const dy = (Number(ev.clientY) || 0) - startY;
            if (!moved && Math.hypot(dx, dy) < 2) return;
            if (!moved) { moved = true; card.classList.add('is-resizing'); }
            const cw = Number(root?.clientWidth) || 1440;
            const ch = Number(root?.clientHeight) || 900;
            const maxW = Math.max(minW, cw - rec.x);
            const maxH = Math.max(minH, ch - rec.y - 8);
            rec.w = Math.round(clampNum(snap8(origW + dx), minW, maxW));
            rec.h = Math.round(clampNum(snap8(origH + dy), minH, maxH));
            applyCardBox(card, rec);
        };
        const remove = () => window.removeEventListener('pointermove', onMove);
        const finish = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            card.classList.remove('is-resizing');
            dragState = null;
            if (moved) { applyCardBox(card, rec); persist(); }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
        void remove;
    }

    /* ---------------- 直达 ---------------- */

    function openTarget(appId, focus) {
        const app = String(appId || '').trim();
        if (!app) return;
        const opts = {};
        if (focus) opts.focus = focus;
        try { openApp(app, opts); } catch { /* ignore */ }
    }

    function handleLayerClick(e) {
        const actBtn = e.target.closest?.('[data-wg-act]');
        if (actBtn) {
            e.stopPropagation();
            const card = actBtn.closest('.stbs-wg');
            const id = card?.dataset.widget || '';
            const rec = id && ensureLayout()[id];
            if (!rec) return;
            const act = actBtn.dataset.wgAct;
            if (act === 'collapse') {
                rec.collapsed = !rec.collapsed;
                applyCardBox(card, rec);
                persist();
            } else if (act === 'close') {
                rec.visible = false;
                persist();
                renderCards();
                if (libOpen) renderLibrary();
                notify('已收进组件库，可在「组件」里加回');
            }
            return;
        }
        const target = e.target.closest?.('[data-wg-app]');
        if (!target) return;
        e.stopPropagation();
        let focus = null;
        const raw = target.dataset.wgFocus;
        if (raw) {
            try { focus = JSON.parse(decodeURIComponent(raw)); } catch { focus = null; }
        }
        openTarget(target.dataset.wgApp, focus);
    }

    /* ---------------- 渲染 ---------------- */

    function initGuides() {
        if (guidesEl || !layerEl) return;
        guidesEl = document.createElement('div');
        guidesEl.className = 'stbs-wg-guides';
        guidesEl.id = 'stbs-wg-guides';
        guidesEl.setAttribute('aria-hidden', 'true');
        layerEl.appendChild(guidesEl);
    }

    function renderCards() {
        if (!layerEl || destroyed) return;
        ensureLayout();
        if (!ctx) ctx = buildWidgetContext();
        layerEl.querySelectorAll('.stbs-wg').forEach((el) => el.remove());
        for (const def of WIDGET_REGISTRY) {
            const rec = layout[def.id];
            if (!rec || !rec.visible) continue;
            let html = '';
            try {
                if (typeof def.when === 'function' && !def.when(ctx)) continue;
                html = def.render(ctx);
            } catch (err) {
                try { console.warn('[stbs widgets] 组件渲染失败', def.id, err); } catch { /* ignore */ }
                html = '<div class="stbs-wg-empty">组件渲染失败</div>';
            }
            const card = document.createElement('section');
            card.className = `stbs-wg${rec.collapsed ? ' is-collapsed' : ''}`;
            card.dataset.widget = def.id;
            card.setAttribute('role', 'region');
            card.setAttribute('aria-label', def.title);
            let note = '';
            try { note = typeof def.headNote === 'function' ? String(def.headNote(ctx) || '') : ''; } catch { note = ''; }
            card.innerHTML = `<header class="stbs-wg-head" data-wg-head="1">
                    <span class="stbs-wg-title">${esc(def.title)}</span>
                    ${note ? `<span class="stbs-wg-headnote" title="${esc(note)}">${esc(note)}</span>` : ''}
                    <span class="stbs-wg-acts">
                        <button type="button" class="stbs-wg-act" data-wg-act="collapse" title="${rec.collapsed ? '展开' : '折叠'}" aria-label="${rec.collapsed ? '展开' : '折叠'}" aria-expanded="${rec.collapsed ? 'false' : 'true'}">${rec.collapsed ? '＋' : '－'}</button>
                        <button type="button" class="stbs-wg-act is-close" data-wg-act="close" title="收进组件库" aria-label="收进组件库">×</button>
                    </span>
                </header>
                <div class="stbs-wg-body"${rec.collapsed ? ' hidden' : ''}>${html}</div>
                <div class="stbs-wg-rz" data-wg-rz="se" title="调整大小" aria-hidden="true"></div>`;
            applyCardBox(card, rec);
            layerEl.insertBefore(card, guidesEl || null);
        }
    }

    function renderCombo() {
        if (!comboEl) return;
        if (!isThreeZone()) {
            comboEl.hidden = true;
            comboEl.innerHTML = '';
            try { root?.style.removeProperty('--stbs-wp-col-head-h'); } catch { /* ignore */ }
            return;
        }
        if (!ctx) ctx = buildWidgetContext();
        const combo = ctx.combo || { chips: [], dots: [] };
        comboEl.hidden = false;
        comboEl.innerHTML = `<span class="stbs-wg-combo-label">当前生效</span>${combo.chips.map((c) => `<button type="button" class="stbs-wg-combo-chip" data-wg-app="${esc(c.appId)}" title="打开${esc(c.label)}"><em>${esc(c.label)}</em><span>${esc(c.value)}</span></button>`).join('')}${combo.dots.map((d) => `<i class="stbs-wg-dotc" style="background:${esc(d)}" aria-hidden="true"></i>`).join('')}`;
        const h = Math.round(comboEl.offsetHeight || 32);
        try { root?.style.setProperty('--stbs-wp-col-head-h', `${Math.max(28, h)}px`); } catch { /* ignore */ }
    }

    function renderLibrary() {
        if (!libEl) return;
        ensureLayout();
        const rows = WIDGET_REGISTRY.map((def) => {
            const rec = layout[def.id];
            const on = rec ? rec.visible !== false : true;
            return `<button type="button" class="stbs-wg-lib-row" data-wg-lib="toggle" data-id="${esc(def.id)}" aria-pressed="${on ? 'true' : 'false'}">
                <span class="stbs-wg-lib-name">${esc(def.title)}</span>
                <span class="stbs-wg-lib-state${on ? ' is-on' : ''}">${on ? '显示中' : '已收起'}</span>
            </button>`;
        }).join('');
        const openNow = layerOpen();
        libEl.innerHTML = `<div class="stbs-wb-menu-title">桌面组件</div>
            <div class="stbs-wg-lib-list">${rows}</div>
            <div class="stbs-wb-menu-sep"></div>
            <button type="button" class="stbs-wg-lib-act" data-wg-lib="arrange"><span>整理</span><span class="stbs-wg-lib-sub">全部回到左栏列</span></button>
            <button type="button" class="stbs-wg-lib-act" data-wg-lib="reset"><span>恢复默认布局</span><span class="stbs-wg-lib-sub">坐标 / 尺寸 / 折叠 / 显隐</span></button>
            <button type="button" class="stbs-wg-lib-act" data-wg-lib="layer"><span>${openNow ? '收起组件层' : '显示组件层'}</span><span class="stbs-wg-lib-sub">本次会话</span></button>`;
    }

    function syncChrome() {
        if (!root || destroyed) return;
        const three = isThreeZone();
        root.classList.toggle('is-three-zone', three);
        const open = layerOpen();
        if (layerEl) layerEl.classList.toggle('is-open', open);
        if (libBtn) {
            libBtn.setAttribute('aria-expanded', libOpen ? 'true' : 'false');
            libBtn.classList.toggle('is-open', libOpen);
        }
        if (libEl) libEl.hidden = !libOpen;
        renderCombo();
    }

    function refresh() {
        if (destroyed || !root) return;
        if (dragState) return;
        syncChrome();
        const open = layerOpen();
        const needCards = open || libOpen;
        if (!needCards) {
            // 懒挂载：不可见时不派生业务数据、不建卡
            return;
        }
        ctx = buildWidgetContext();
        if (open) {
            initGuides();
            renderCards();
        }
        if (libOpen) renderLibrary();
    }

    /* ---------------- 组件库与整理 ---------------- */

    function openLibrary() {
        ensureLayout();
        libOpen = true;
        if (!isThreeZone()) forcedOpen = true;
        manualHidden = false;
        syncChrome();
        ctx = buildWidgetContext();
        initGuides();
        renderCards();
        renderLibrary();
    }

    function closeLibrary() {
        libOpen = false;
        syncChrome();
    }

    function toggleLibrary(force) {
        const next = typeof force === 'boolean' ? force : !libOpen;
        if (next) openLibrary(); else closeLibrary();
        return next;
    }

    function arrange() {
        ensureLayout();
        let y = WIDGET_COL_Y;
        for (const def of WIDGET_REGISTRY) {
            const rec = layout[def.id];
            if (!rec || !rec.visible) continue;
            rec.x = WIDGET_COL_X;
            rec.y = y;
            rec.w = Math.min(rec.w, WIDGET_COLUMN_MAX_W);
            y += cardHeight(rec) + WIDGET_GAP;
        }
        persist();
        if (layerOpen()) renderCards();
        if (libOpen) renderLibrary();
        return true;
    }

    function resetDefaults() {
        try { updateWorkspace({ widgets: [] }); } catch { /* ignore */ }
        layout = null;
        ensureLayout();
        persist();
        if (layerOpen()) renderCards();
        if (libOpen) renderLibrary();
        return true;
    }

    function handleLibraryClick(e) {
        const btn = e.target.closest?.('[data-wg-lib]');
        if (!btn) return;
        e.stopPropagation();
        const act = btn.dataset.wgLib;
        if (act === 'toggle') {
            const id = btn.dataset.id;
            const rec = ensureLayout()[id];
            if (!rec) return;
            rec.visible = !rec.visible;
            persist();
            ctx = buildWidgetContext();
            renderCards();
            renderLibrary();
            return;
        }
        if (act === 'arrange') { arrange(); return; }
        if (act === 'reset') { resetDefaults(); notify('已恢复默认组件布局'); return; }
        if (act === 'layer') {
            if (layerOpen()) {
                manualHidden = true;
                forcedOpen = false;
            } else {
                manualHidden = false;
                forcedOpen = true;
            }
            syncChrome();
            if (layerOpen()) { ctx = buildWidgetContext(); initGuides(); renderCards(); }
            renderLibrary();
        }
    }

    function setThreeZone(value) {
        // 兼容接口：外部可强制切换，但以画布宽度为准时传 null/undefined 重新计算
        if (typeof value === 'boolean') {
            root?.classList.toggle('is-three-zone', value);
        }
        refresh();
    }

    /* ---------------- 绑定与生命周期 ---------------- */

    layerEl?.addEventListener('pointerdown', (e) => {
        if (destroyed) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest?.('[data-wg-act]')) return;
        const rz = e.target.closest?.('[data-wg-rz]');
        if (rz) {
            const card = rz.closest('.stbs-wg');
            const rec = card && ensureLayout()[card.dataset.widget];
            if (rec) startResize(rec, card, e);
            return;
        }
        const head = e.target.closest?.('.stbs-wg-head');
        if (head) {
            const card = head.closest('.stbs-wg');
            const rec = card && ensureLayout()[card.dataset.widget];
            if (rec) startDrag(rec, card, e);
        }
    });
    layerEl?.addEventListener('click', (e) => {
        if (destroyed) return;
        handleLayerClick(e);
    });
    comboEl?.addEventListener('click', (e) => {
        if (destroyed) return;
        handleLayerClick(e);
    });
    libEl?.addEventListener('click', (e) => {
        if (destroyed) return;
        handleLibraryClick(e);
    });

    function mount() {
        ensureLayout();
        root?.classList.toggle('is-three-zone', isThreeZone());
        syncChrome();
        if (root) {
            ro = observeContainer(root, () => {
                if (destroyed) return;
                syncChrome();
                if (layerOpen() || libOpen) refresh();
            }, { debounceMs: 100 });
        }
        refresh();
        return api;
    }

    /** P3「刚发生」轻脉冲：只给对应组件卡加 .is-pulse 类 1.5 秒，零写回；事件由壳层喂入 */
    function pulse(ids) {
        if (destroyed || !root) return 0;
        const want = new Set(Array.isArray(ids) ? ids : [ids]);
        let n = 0;
        root.querySelectorAll('.stbs-wg[data-widget]').forEach((card) => {
            if (!want.has(card.dataset.widget)) return;
            const prev = pulseTimers.get(card);
            if (prev) clearTimeout(prev);
            card.classList.remove('is-pulse');
            void card.offsetWidth;
            card.classList.add('is-pulse');
            const t = setTimeout(() => {
                card.classList.remove('is-pulse');
                pulseTimers.delete(card);
            }, 1560);
            pulseTimers.set(card, t);
            n += 1;
        });
        return n;
    }

    function destroy() {
        destroyed = true;
        for (const t of pulseTimers.values()) { try { clearTimeout(t); } catch { /* ignore */ } }
        pulseTimers.clear();
        try { ro?.disconnect?.(); } catch { /* ignore */ }
        ro = null;
        hideGuides();
        if (layerEl) layerEl.innerHTML = '';
        if (comboEl) comboEl.innerHTML = '';
        layout = null;
        ctx = null;
    }

    function getState() {
        ensureLayout();
        const cards = layerEl ? Array.from(layerEl.querySelectorAll('.stbs-wg')).map((el) => ({
            id: el.dataset.widget,
            rect: (() => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; })(),
            collapsed: el.classList.contains('is-collapsed'),
        })) : [];
        return {
            threeZone: isThreeZone(),
            layerOpen: layerOpen(),
            libraryOpen: libOpen,
            forcedOpen,
            manualHidden,
            layout: JSON.parse(JSON.stringify(layout)),
            cards,
            comboText: comboEl ? String(comboEl.textContent || '') : '',
        };
    }

    const api = {
        mount,
        refresh,
        pulse,
        destroy,
        setThreeZone,
        toggleLibrary,
        openLibrary,
        closeLibrary,
        isLibraryOpen: () => libOpen,
        isLayerOpen: () => layerOpen(),
        arrange,
        resetDefaults,
        clampAll,
        getState,
    };
    return api;
}
