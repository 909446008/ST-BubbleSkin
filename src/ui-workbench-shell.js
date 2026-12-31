/**
 * ST-BubbleSkin · 桌面工作台壳
 * - 根 #stbs-workbench-root（position:fixed; inset:0; z-index:100030; isolation:isolate），根内全部 1–90 变量
 * - 菜单栏：B 标 + 聚焦 App 名 +「窗口」菜单（已开窗口 / 平铺 / 全部收起 / 退出）；右侧队列徽章占位、自动/浅/深、皮肤、悬浮入口、总开关
 * - Dock：12 App 图标 + 运行小圆点（顺序读 workspace.dockOrder），点击打开 / 聚焦 / 从 Dock 还原
 * - 壁纸层铺底（ui-wallpaper-preview.js）、窗口实例管理（ui-window-manager.js）、浮层宿主（ui-overlay-host.js）
 * - 本模块不静态依赖 ui.js：12 App 的挂载由 ui.js 通过 app-registry.registerAppMount 注入，开关动作由 initWorkbench 注入
 */

import { APP_REGISTRY, getAppMeta, getAppMount } from './app-registry.js';
import { getWorkspace, loadWorkspace, updateWorkspace, flushWorkspace, resetLayout } from './workspace-store.js';
import { on as onBus, emit as emitBus } from './view-bus.js';
import { getSettings } from './settings.js';
import { getAvatarQueueSnapshot, subscribeAvatarQueue } from './avatar-queue.js';
import { getAiProfiles } from './ai-client.js';
import { getImageProfiles } from './image-profiles.js';
import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { createWindowManager } from './ui-window-manager.js';
import { makeInstanceKey } from './instance-key.js';
import { createWallpaperPreview } from './ui-wallpaper-preview.js';
import { WORKBENCH_ROOT_ID, bindWorkbenchOverlayHost, releaseWorkbenchOverlayHost } from './ui-overlay-host.js';
import { FF_BREAKPOINTS } from './form-factor.js';

export const WORKBENCH_MIN_WIDTH = FF_BREAKPOINTS.desktop;

const DOCK_ICONS = {
    visual: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/></svg>',
    styles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h16a1 1 0 0 1 1 1V16a1 1 0 0 1-1 1H9.5L4.5 20.5V17H4a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1Z"/><path d="M8 10h8M8 13h5"/></svg>',
    palettes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2c3.4 4.1 5.8 7 5.8 10.2a5.8 5.8 0 0 1-11.6 0C6.2 10.2 8.6 7.3 12 3.2Z"/><path d="M9.4 14.2a2.7 2.7 0 0 0 2.4 2.4"/></svg>',
    chars: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M2.8 19.8c.6-3.5 3.1-5.4 6.2-5.4s5.6 1.9 6.2 5.4"/><circle cx="17.4" cy="9" r="2.3"/><path d="M16.4 14.7c2.5.3 4.2 2 4.7 5.1"/></svg>',
    mood: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 14.2c1 1.6 2.4 2.3 4 2.3s3-.7 4-2.3"/><circle cx="9" cy="10" r="0.9" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="0.9" fill="currentColor" stroke="none"/></svg>',
    rules: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H7.5A2.5 2.5 0 0 0 5 6.5v3A2.5 2.5 0 0 1 2.5 12 2.5 2.5 0 0 1 5 14.5v3A2.5 2.5 0 0 0 7.5 20H9"/><path d="M15 4h1.5A2.5 2.5 0 0 1 19 6.5v3a2.5 2.5 0 0 0 2.5 2.5 2.5 2.5 0 0 0-2.5 2.5v3a2.5 2.5 0 0 1-2.5 2.5H15"/><path d="M10.5 9.5h3M10.5 14.5h3"/></svg>',
    gallery: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17l5-4.4 4 3.4 3-2.5 4 3.5"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19L15 9"/><path d="M14.5 3.8l.9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9.9-2.2Z"/><path d="M19 12.6l.7 1.5 1.5.7-1.5.7-.7 1.5-.7-1.5-1.5-.7 1.5-.7.7-1.5Z"/></svg>',
    models: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2.4"/><rect x="9.6" y="9.6" width="4.8" height="4.8" rx="1"/><path d="M9 2.8V6M15 2.8V6M9 18v3.2M15 18v3.2M2.8 9H6M2.8 15H6M18 9h3.2M18 15h3.2"/></svg>',
    tts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.4L12 6v12l-4.6-3.5H4v-5Z"/><path d="M15.4 9.2a4 4 0 0 1 0 5.6"/><path d="M18 6.6a7.4 7.4 0 0 1 0 10.8"/></svg>',
    prompts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4.5h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7.5L6 19.8V16.5H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z"/><path d="M8 9h8M8 12h5.5"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.1"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.7 1.7 0 0 0-1.4 1Z"/></svg>',
};

const DESK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="2.4"/><rect x="6" y="7.5" width="5.6" height="9" rx="1"/><rect x="13.4" y="7.5" width="4.6" height="4" rx="1"/><path d="M13.4 13.4h4.6"/></svg>';

function renderDeskButton() {
    return `<span class="stbs-wb-dock-sep" aria-hidden="true"></span>
    <button type="button" class="stbs-wb-desk-btn" id="stbs-wb-desk-btn" title="总览桌面（点击壁纸空白也一样）" aria-pressed="false">
        <span class="stbs-wb-dock-ico" aria-hidden="true">${DESK_ICON}</span>
        <span class="stbs-wb-dock-label">桌面</span>
        <span class="stbs-wb-dock-run" aria-hidden="true"></span>
    </button>`;
}

const LEGACY_NAV_MAP = {
    visual: 'visual',
    styles: 'styles',
    palettes: 'palettes',
    chars: 'chars',
    mood: 'mood',
    rules: 'rules',
    sets: 'gallery',
    gallery: 'gallery',
    image: 'image',
    models: 'models',
    tts: 'tts',
    prompts: 'prompts',
    settings: 'settings',
};
const LEGACY_AI_MAP = { model: 'models', image: 'image', tts: 'tts', prompts: 'prompts' };

let runtime = null;
let state = null;
let busOff = null;
let queueUnsub = null;

/**
 * 注入宿主动作（由 ui.js 在 initUI 中调用一次；本模块不反向依赖 ui.js）。
 */
export function initWorkbench(actions = {}) {
    runtime = { ...(runtime || {}), ...(actions || {}) };
    if (isWorkbenchOpen()) {
        updateHeader();
        syncThemeClass(getEffMode() === 'light');
    }
    return true;
}

export function isWorkbenchEligible() {
    if (typeof window === 'undefined') return false;
    return (Number(window.innerWidth) || 0) >= WORKBENCH_MIN_WIDTH;
}

export function isWorkbenchOpen() {
    return Boolean(state && state.root && state.root.isConnected);
}

function getEffMode() {
    if (typeof runtime?.getEffectiveThemeMode === 'function') {
        try { return runtime.getEffectiveThemeMode() === 'light' ? 'light' : 'dark'; } catch { /* ignore */ }
    }
    const mode = getSettings().themeMode || 'auto';
    return mode === 'light' ? 'light' : 'dark';
}

function resolveSubtitle(rec) {
    try {
        if (rec.appId === 'models') {
            const s = getSettings();
            const list = getAiProfiles();
            const cur = (rec.profileId && list.find((p) => p.id === rec.profileId))
                || list.find((p) => p.id === (s.aiDefaultProfileId || '')) || list[0];
            return cur?.name || '';
        }
        if (rec.appId === 'chars') return rec.profileId === 'users' ? '用户' : '';
        if (rec.appId === 'image') {
            const s = getSettings();
            const list = getImageProfiles();
            const cur = (rec.profileId && list.find((p) => p.id === rec.profileId))
                || list.find((p) => p.id === (s.imageDefaultProfileId || '')) || list[0];
            return cur?.name || '';
        }
    } catch { /* ignore */ }
    return '';
}

function renderDockButton(appId) {
    const meta = getAppMeta(appId);
    if (!meta) return '';
    return `<button type="button" class="stbs-wb-dock-btn" data-app="${escapeHtml(meta.id)}" title="${escapeHtml(meta.title)}" aria-pressed="false">
        <span class="stbs-wb-dock-ico" aria-hidden="true">${DOCK_ICONS[meta.id] || ''}</span>
        <span class="stbs-wb-dock-label">${escapeHtml(meta.title)}</span>
        <span class="stbs-wb-dock-run" aria-hidden="true"></span>
    </button>`;
}

function buildRoot(dockOrder) {
    const root = document.createElement('div');
    root.id = WORKBENCH_ROOT_ID;
    root.className = 'stbs-wb-root';
    root.setAttribute('role', 'application');
    root.setAttribute('aria-label', 'BubbleSkin 工作台');
    root.innerHTML = `
        <div class="stbs-wb-wallpaper" id="stbs-wb-wallpaper" aria-hidden="true"></div>
        <div class="stbs-wb-menubar" id="stbs-wb-menubar" role="menubar">
            <div class="stbs-wb-mb-left">
                <span class="stbs-wb-logo" aria-hidden="true">B</span>
                <span class="stbs-wb-focus-name" id="stbs-wb-focus-name">桌面</span>
                <div class="stbs-wb-menu-wrap">
                    <button type="button" class="stbs-wb-mb-btn stbs-wb-menu-btn" id="stbs-wb-window-menu-btn" aria-haspopup="true" aria-expanded="false">窗口</button>
                    <div class="stbs-wb-menu" id="stbs-wb-window-menu" role="menu" hidden></div>
                </div>
            </div>
            <div class="stbs-wb-mb-right">
                <button type="button" class="stbs-wb-mb-btn stbs-wb-queue" id="stbs-wb-queue-btn" title="头像生成队列"><span class="stbs-wb-queue-dot" aria-hidden="true"></span><span>队列</span><span class="stbs-wb-queue-count" id="stbs-wb-queue-count"></span></button>
                <span class="stbs-wb-mb-sep" aria-hidden="true"></span>
                <div class="stbs-wb-seg" id="stbs-wb-theme-seg" role="group" aria-label="外观模式">
                    <button type="button" data-tm="auto" title="跟随系统外观">自动</button>
                    <button type="button" data-tm="light" title="浅色模式">浅</button>
                    <button type="button" data-tm="dark" title="深色模式">深</button>
                </div>
                <button type="button" class="stbs-wb-mb-btn" id="stbs-wb-skin-btn" title="面板皮肤">皮肤</button>
                <button type="button" class="stbs-wb-mb-btn" id="stbs-wb-fab-btn" title="悬浮入口">悬浮</button>
                <button type="button" class="stbs-wb-master" id="stbs-wb-master-btn" title="气泡渲染总开关">已开启</button>
            </div>
        </div>
        <div class="stbs-wb-windows" id="stbs-wb-windows"></div>
        <div class="stbs-wb-snap" id="stbs-wb-snap" hidden></div>
        <div class="stbs-wb-dock" id="stbs-wb-dock" role="toolbar" aria-label="应用">
            ${dockOrder.map((id) => renderDockButton(id)).join('')}
            ${renderDeskButton()}
        </div>
        <div class="stbs-wb-toasts" id="stbs-wb-toasts" aria-live="polite"></div>
    `;
    return root;
}

/* ---------------- 打开 / 关闭 ---------------- */

export function openWorkbench(options = {}) {
    if (typeof document === 'undefined') return false;
    if (isWorkbenchOpen()) {
        if (options.appId) openApp(options.appId, options);
        return true;
    }
    if (options.force !== true && !isWorkbenchEligible()) return false;

    const ws = loadWorkspace();
    const root = buildRoot(ws.dockOrder);
    document.body.appendChild(root);
    bindWorkbenchOverlayHost(root);

    const s = {
        root,
        layer: root.querySelector('#stbs-wb-windows'),
        dockEl: root.querySelector('#stbs-wb-dock'),
        snapEl: root.querySelector('#stbs-wb-snap'),
        menuEl: root.querySelector('#stbs-wb-window-menu'),
        openMenu: false,
        toastTimer: null,
        wallpaper: null,
        wm: null,
        onKeydown: null,
        overview: false,
        ovItems: [],
        ovTimer: null,
        ovPointer: null,
        ovBlockClick: false,
    };
    state = s;

    s.wallpaper = createWallpaperPreview({
        host: root.querySelector('#stbs-wb-wallpaper'),
        getEffMode: () => getEffMode(),
        getScenario: () => { try { return runtime?.getWallpaperScenario?.() || {}; } catch { return {}; } },
        getDrafts: () => { try { return runtime?.getWallpaperDrafts?.() || {}; } catch { return {}; } },
    });
    s.wallpaper.mount(root.querySelector('#stbs-wb-wallpaper'));
    wallpaperSig = computeWallpaperSig();
    scenarioSig = computeScenarioSig();

    s.wm = createWindowManager({
        root,
        layer: s.layer,
        snapIndicator: s.snapEl,
        getMeta: (appId) => getAppMeta(appId),
        getMount: (appId) => getAppMount(appId),
        createDeps: (rec) => createWindowDeps(rec),
        resolveSubtitle: (rec) => resolveSubtitle(rec),
        onInteracting: (active) => {
            try { state?.wallpaper?.setInteracting(Boolean(active)); } catch { /* ignore */ }
            try {
                const on = Boolean(active);
                document.body.classList.toggle('stbs-wb-interacting', on);
                if (!on) {
                    const sel = window.getSelection?.();
                    if (sel && !sel.isCollapsed && state?.root && sel.anchorNode && state.root.contains(sel.anchorNode)) sel.removeAllRanges();
                }
            } catch { /* ignore */ }
        },
        onChange: () => handleStateChange(),
    });

    s.wm.registerCloseHook((info) => {
        try { runtime?.onHostWindowClosing?.(info); } catch (err) { console.error('[stbs workbench] 宿主关闭回调异常', err); }
        return [];
    });

    s.onKeydown = (e) => handleKeydown(e);
    document.addEventListener('keydown', s.onKeydown);

    bindShellEvents(s);

    busOff = onBus('config:changed', () => handleConfigChanged());
    // 焦点变化只在「壁纸场景真的变了」（角色 / 心情 / 规则 / 图库等）时重绘，且气泡重建已禁入场动画
    const offFocus = onBus('focus:changed', () => handleFocusChanged());
    const offDraft = onBus('draft:changed', () => {
        try { s.wallpaper?.requestRedraw('draft'); } catch { /* ignore */ }
    });
    const prevOffFocus = s.busOffFocus;
    s.busOffFocus = () => { try { offFocus?.(); } catch { /* ignore */ } try { offDraft?.(); } catch { /* ignore */ } try { prevOffFocus?.(); } catch { /* ignore */ } };
    queueUnsub = subscribeAvatarQueue((snap) => updateQueueBadge(snap));
    updateQueueBadge(getAvatarQueueSnapshot());

    syncThemeClass(getEffMode() === 'light');
    s.wm.restoreFromWorkspace(ws);
    updateHeader();
    updateQueueBadge(getAvatarQueueSnapshot());

    if (options.appId) openApp(options.appId, options);
    else handleStateChange();

    // 工作台打开后的挂载点：队列挂件等由 ui.js 注入（纯视图层，不在此处依赖具体 App）
    try { runtime?.onWorkbenchOpened?.(root); } catch (err) { console.error('[stbs workbench] 打开回调异常', err); }

    try { window.__stbsWorkbench = workbenchApi; } catch { /* ignore */ }
    return true;
}

export function closeWorkbench() {
    if (!state) return false;
    const s = state;
    try { persistWorkspace(); } catch { /* ignore */ }
    state = null;
    try { document.removeEventListener('keydown', s.onKeydown); } catch { /* ignore */ }
    if (busOff) { try { busOff(); } catch { /* ignore */ } busOff = null; }
    if (s.busOffFocus) { try { s.busOffFocus(); } catch { /* ignore */ } s.busOffFocus = null; }
    if (queueUnsub) { try { queueUnsub(); } catch { /* ignore */ } queueUnsub = null; }
    if (s.toastTimer) { clearTimeout(s.toastTimer); s.toastTimer = null; }
    if (s.ovTimer) { clearTimeout(s.ovTimer); s.ovTimer = null; }
    s.overview = false; s.ovItems = []; s.ovPointer = null;
    try { s.wallpaper?.destroy(); } catch { /* ignore */ }
    try { s.wm?.destroy(); } catch { /* ignore */ }
    releaseWorkbenchOverlayHost(s.root);
    try { s.root.remove(); } catch { /* ignore */ }
    try { flushWorkspace(); } catch { /* ignore */ }
    try { if (window.__stbsWorkbench === workbenchApi) delete window.__stbsWorkbench; } catch { /* ignore */ }
    try { runtime?.onWorkbenchClosed?.(); } catch (err) { console.error('[stbs workbench] 关闭回调异常', err); }
    return true;
}

/* ---------------- 壳内事件与状态同步 ---------------- */

function bindShellEvents(s) {
    const root = s.root;

    root.querySelector('#stbs-wb-window-menu-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleWindowMenu();
    });

    s.menuEl?.addEventListener('click', (e) => {
        const item = e.target.closest?.('[data-win-key],[data-menu-act]');
        if (!item) return;
        const winKey = item.dataset.winKey || '';
        const act = item.dataset.menuAct || '';
        toggleWindowMenu(false);
        if (winKey) {
            const rec = state?.wm.getRecord(winKey);
            if (rec) {
                if (rec.minimized) state.wm.restore(winKey);
                else state.wm.focus(winKey);
            }
            return;
        }
        if (act === 'overview') {
            toggleOverview();
        } else if (act === 'tile') {
            if (!state?.wm.tile()) notifyWorkbench('当前没有可平铺的窗口');
        } else if (act === 'minimize-all') {
            if (state?.overview) exitOverview();
            if (!state?.wm.minimizeAll()) notifyWorkbench('当前没有打开的窗口');
        } else if (act === 'exit') {
            closeWorkbench();
        }
    });

    root.addEventListener('pointerdown', (e) => {
        if (state?.openMenu && !e.target.closest?.('.stbs-wb-menu-wrap')) toggleWindowMenu(false);
    }, true);

    s.dockEl?.addEventListener('click', (e) => {
        const btn = e.target.closest?.('.stbs-wb-dock-btn, .stbs-wb-desk-btn');
        if (!btn) return;
        if (btn.id === 'stbs-wb-desk-btn') { toggleOverview(); return; }
        handleDockClick(btn.dataset.app);
    });

    bindOverviewEvents(s);

    root.querySelectorAll('#stbs-wb-theme-seg button').forEach((btn) => {
        btn.addEventListener('click', () => {
            const tm = btn.dataset.tm || 'auto';
            try { runtime?.applyThemeMode?.(tm); } catch (err) { console.error('[stbs workbench] 切换外观失败', err); }
            updateHeader();
            notifyWorkbench(tm === 'auto' ? '自动外观' : (tm === 'light' ? '浅色模式' : '深色模式'));
        });
    });

    root.querySelector('#stbs-wb-skin-btn')?.addEventListener('click', () => {
        let mode = '';
        try { mode = runtime?.togglePanelSkin?.() || ''; } catch (err) { console.error('[stbs workbench] 切换皮肤失败', err); }
        updateHeader();
        if (mode) notifyWorkbench(mode === 'host' ? '面板皮肤：跟随酒馆' : '面板皮肤：内置皮肤');
    });

    root.querySelector('#stbs-wb-fab-btn')?.addEventListener('click', () => {
        let on = true;
        try { on = runtime?.toggleFabVisible?.(); } catch (err) { console.error('[stbs workbench] 切换悬浮入口失败', err); }
        updateHeader();
        notifyWorkbench(on ? '已显示悬浮入口' : '已隐藏悬浮入口');
    });

    root.querySelector('#stbs-wb-master-btn')?.addEventListener('click', () => {
        let on = true;
        try { on = runtime?.toggleEnabled?.(); } catch (err) { console.error('[stbs workbench] 切换总开关失败', err); }
        updateHeader();
        notifyWorkbench(on ? '已开启' : '已停用');
    });

    root.querySelector('#stbs-wb-queue-btn')?.addEventListener('click', () => {
        let handled = false;
        try { handled = Boolean(runtime?.onQueueBadgeClick?.()); } catch { handled = false; }
        if (!handled) notifyWorkbench('暂无队列任务');
    });
}

function syncThemeClass(isLight) {
    if (!isWorkbenchOpen()) return;
    state.root.classList.toggle('stbs-ui-light', Boolean(isLight));
    const masterBtn = state.root.querySelector('#stbs-wb-master-btn');
    if (masterBtn) masterBtn.classList.toggle('is-light', Boolean(isLight));
}

function updateHeader() {
    if (!isWorkbenchOpen()) return;
    const s = state;
    const root = s.root;
    const sset = getSettings();
    const focusedKey = s.wm.getFocusedKey();
    const rec = focusedKey ? s.wm.getRecord(focusedKey) : null;
    const nameEl = root.querySelector('#stbs-wb-focus-name');
    if (nameEl) nameEl.textContent = rec ? rec.title : '桌面';
    try {
        const openCount = (s.wm.listWindows?.() || []).filter((r) => !r.minimized).length;
        root.classList.toggle('has-windows', openCount > 0);
    } catch { /* ignore */ }

    const tm = sset.themeMode || 'auto';
    root.querySelectorAll('#stbs-wb-theme-seg button').forEach((b) => {
        const active = b.dataset.tm === tm;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const skinBtn = root.querySelector('#stbs-wb-skin-btn');
    if (skinBtn) {
        const host = (sset.panelSkinMode || 'host') !== 'builtin';
        skinBtn.classList.toggle('is-on', host);
        skinBtn.setAttribute('aria-pressed', host ? 'true' : 'false');
        skinBtn.title = host ? '面板皮肤：跟随酒馆（点击切至内置）' : '面板皮肤：内置皮肤（点击跟随酒馆）';
    }
    const fabBtn = root.querySelector('#stbs-wb-fab-btn');
    if (fabBtn) {
        const on = sset.fabVisible !== false;
        fabBtn.classList.toggle('is-on', on);
        fabBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        fabBtn.title = on ? '悬浮入口：已显示（点击隐藏）' : '悬浮入口：已隐藏（点击显示）';
    }
    const masterBtn = root.querySelector('#stbs-wb-master-btn');
    if (masterBtn) {
        masterBtn.classList.toggle('is-off', !sset.enabled);
        masterBtn.textContent = sset.enabled ? '已开启' : '已停用';
        masterBtn.title = sset.enabled ? '气泡渲染已开启（点击停用）' : '气泡渲染已停用（点击开启）';
    }
    renderDockStates();
}

function renderDockStates() {
    if (!isWorkbenchOpen()) return;
    const focused = state.wm.getFocusedKey();
    state.root.querySelectorAll('.stbs-wb-dock-btn').forEach((btn) => {
        const appId = btn.dataset.app;
        const rec = state.wm.findByApp(appId);
        const running = Boolean(rec && !rec.minimized);
        const minimized = Boolean(rec && rec.minimized);
        const active = Boolean(rec && rec.key === focused);
        btn.classList.toggle('is-running', running);
        btn.classList.toggle('is-minimized', minimized);
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const deskBtn = state.root.querySelector('#stbs-wb-desk-btn');
    if (deskBtn) {
        deskBtn.classList.toggle('is-active', Boolean(state.overview));
        deskBtn.setAttribute('aria-pressed', state.overview ? 'true' : 'false');
        deskBtn.classList.toggle('is-running', Boolean(state.overview));
    }
}

function renderDock() {
    if (!isWorkbenchOpen()) return;
    state.dockEl.innerHTML = getWorkspace().dockOrder.map((id) => renderDockButton(id)).join('') + renderDeskButton();
    renderDockStates();
}

function toggleWindowMenu(force) {
    if (!isWorkbenchOpen()) return;
    const s = state;
    const menu = s.menuEl;
    const btn = s.root.querySelector('#stbs-wb-window-menu-btn');
    if (!menu || !btn) return;
    const next = typeof force === 'boolean' ? force : menu.hidden;
    s.openMenu = next;
    menu.hidden = !next;
    btn.setAttribute('aria-expanded', next ? 'true' : 'false');
    btn.classList.toggle('is-open', next);
    if (next) renderWindowMenu();
}

function renderWindowMenu() {
    if (!isWorkbenchOpen()) return;
    const menu = state.menuEl;
    if (!menu) return;
    const wins = state.wm.listWindows();
    const items = wins.length
        ? wins.slice().reverse().map((rec) => `<button type="button" class="stbs-wb-menu-item" role="menuitem" data-win-key="${escapeHtml(rec.key)}">
                <span class="stbs-wb-menu-item-name">${escapeHtml(rec.title)}</span>
                ${rec.subtitle ? `<span class="stbs-wb-menu-item-sub">${escapeHtml(rec.subtitle)}</span>` : ''}
                ${rec.minimized ? '<span class="stbs-wb-menu-item-tag">已收起</span>' : ''}
            </button>`).join('')
        : '<div class="stbs-wb-menu-empty">暂无打开的窗口</div>';
    menu.innerHTML = `
        <div class="stbs-wb-menu-title">已开窗口</div>
        <div class="stbs-wb-menu-list">${items}</div>
        <div class="stbs-wb-menu-sep"></div>
        <button type="button" class="stbs-wb-menu-item" role="menuitem" data-menu-act="overview"><span class="stbs-wb-menu-item-name">${state.overview ? '恢复窗口' : '总览桌面'}</span></button>
        <button type="button" class="stbs-wb-menu-item" role="menuitem" data-menu-act="tile"><span class="stbs-wb-menu-item-name">平铺窗口</span></button>
        <button type="button" class="stbs-wb-menu-item" role="menuitem" data-menu-act="minimize-all"><span class="stbs-wb-menu-item-name">全部收起</span></button>
        <div class="stbs-wb-menu-sep"></div>
        <button type="button" class="stbs-wb-menu-item is-danger" role="menuitem" data-menu-act="exit"><span class="stbs-wb-menu-item-name">退出工作台</span></button>
    `;
}

function updateQueueBadge(snap) {
    if (!isWorkbenchOpen()) return;
    const btn = state.root.querySelector('#stbs-wb-queue-btn');
    const cnt = state.root.querySelector('#stbs-wb-queue-count');
    if (!btn || !cnt) return;
    const activeCount = Number(snap?.activeCount) || 0;
    const active = activeCount > 0;
    btn.classList.toggle('is-active', active);
    const total = Math.max(1, Number(snap?.batchTotal) || 0);
    const done = Number(snap?.batchDone) || 0;
    cnt.textContent = active ? `${Math.min(done + 1, total)}/${total}` : '';
}

function persistWorkspace() {
    if (!state?.wm) return;
    const wins = state.wm.snapshotWindows();
    const geom = { ...(getWorkspace().winGeom || {}) };
    for (const w of wins) geom[w.key] = { x: w.x, y: w.y, w: w.w, h: w.h, tier: w.tier };
    updateWorkspace({ windows: wins, focused: state.wm.getFocusedKey(), winGeom: geom });
    emitBus('workspace:changed', {});
}

function handleStateChange() {
    if (!isWorkbenchOpen()) return;
    persistWorkspace();
    updateHeader();
    if (state.openMenu) renderWindowMenu();
}

// 不影响壁纸预览的设置字段（点这些开关不必重建壁纸，避免桌面闪一下）
const WALLPAPER_IGNORE_KEYS = new Set([
    'cloudMirrorIds', 'panelSkinMode', 'fabVisible', 'fabPos', 'renderLimit', 'olderFloorMode', 'modalRect',
    'aliasAiInfer', 'aliasSessionCache',
    'aiProfiles', 'aiDefaultProfileId', 'aiRoutes', 'aiPrompts',
    'imageProfiles', 'imageDefaultProfileId', 'imageAutoReadContext',
    'lockedAvatarKeys', 'avatarHistoryLimitPerChar', 'profilesMigratedV221',
    'memorySync', 'chatCharacterInfo', 'tts', 'formatInject', 'formatPromptOverride', 'rulePromptOverride',
    'userMatchPersona', 'userMatchSelf', 'userMatchYou', 'userMatchPronouns',
]);
let wallpaperSig = '';
let scenarioSig = '';

function computeScenarioSig() {
    try { return JSON.stringify(runtime?.getWallpaperScenario?.() || {}); } catch { return ''; }
}

function handleFocusChanged() {
    if (!isWorkbenchOpen()) return;
    if (state?.overview) return;
    const sig = computeScenarioSig();
    if (sig !== scenarioSig) {
        scenarioSig = sig;
        state.wallpaper?.requestRedraw('scenario');
    }
}

function computeWallpaperSig() {
    try {
        const s = getSettings();
        const out = {};
        for (const k of Object.keys(s)) {
            if (WALLPAPER_IGNORE_KEYS.has(k)) continue;
            out[k] = s[k];
        }
        return JSON.stringify(out);
    } catch { return ''; }
}

function handleConfigChanged() {
    if (!isWorkbenchOpen()) return;
    const s = state;
    const active = document.activeElement;
    const editableWin = (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && active.closest?.('.stbs-win')) || null;
    for (const rec of s.wm.listWindows()) {
        if (!rec.mounted) continue;
        if (editableWin && rec.el && (rec.el === editableWin || rec.el.contains(editableWin))) continue;
        if (s.wm.isInteractingWith(rec.key)) continue;
        s.wm.refresh(rec.key);
    }
    s.wm.refreshTitles();
    const sig = computeWallpaperSig();
    if (sig !== wallpaperSig) {
        wallpaperSig = sig;
        s.wallpaper?.requestRedraw('config');
    }
    updateHeader();
}

function handleKeydown(e) {
    if (!isWorkbenchOpen()) return;
    if (!e || e.key !== 'Escape') return;
    if (e.defaultPrevented) return;
    if (shouldIgnoreEscClose(e)) return;
    const s = state;
    if (s.openMenu) {
        toggleWindowMenu(false);
        e.stopPropagation();
        return;
    }
    if (hasBlockingOverlay(s.root)) return;
    if (s.overview) {
        exitOverview();
        e.stopPropagation();
        return;
    }
    let toolClosed = false;
    try { toolClosed = Boolean(runtime?.escapeTopToolWindow?.()); } catch { toolClosed = false; }
    if (toolClosed) {
        e.stopPropagation();
        return;
    }
    const closed = s.wm.escapeTop();
    if (closed) {
        e.stopPropagation();
        return;
    }
    e.stopPropagation();
    closeWorkbench();
}

function hasBlockingOverlay(root) {
    if (!root) return false;
    return Boolean(root.querySelector('.stbs-av-lightbox-mask, #stbs-qdrawer-mask, .stbs-csel-portal, .stbs-avset-dlg-mask, .stbs-inject-menu, .stbs-cs-pop'));
}

/* ---------------- 桌面总览（D24） ---------------- */

function isBlankDesktopTarget(s, t) {
    if (!s || !t) return false;
    const el = t.nodeType === 1 ? t : t.parentElement;
    if (!el) return false;
    if (el.closest?.('.stbs-bubble')) return false;
    if (el === s.root) return true;
    if (el.closest?.('.stbs-wb-wallpaper')) return true;
    if (el.id === 'stbs-wb-wallpaper-body' || el.id === 'stbs-wb-windows') return true;
    return false;
}

function collectOverviewItems() {
    const s = state;
    const items = [];
    const rr = s.root.getBoundingClientRect();
    for (const rec of s.wm.listWindows()) {
        if (rec.minimized || !rec.mounted || !rec.el) continue;
        items.push({ kind: 'app', key: rec.key, el: rec.el, x: rec.x, y: rec.y, w: rec.w, h: rec.h, prev: rec.el.style.transform || '' });
    }
    s.root.querySelectorAll('.stbs-tool-win').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        items.push({ kind: 'tool', key: el.dataset.key || '', el, x: r.left - rr.left, y: r.top - rr.top, w: r.width, h: r.height, prev: el.style.transform || '' });
    });
    return items;
}

/**
 * 进入桌面总览：所有已打开（非最小化）窗口按原相对位置等比缩进工作区，
 * 只改 transform（不重排、不重绘壁纸、不写 workspace），退出逐像素还原。
 */
export function enterOverview() {
    if (!isWorkbenchOpen()) return false;
    const s = state;
    if (s.overview) return true;
    if (s.ovTimer) { clearTimeout(s.ovTimer); s.ovTimer = null; }
    s.root.classList.remove('is-ov-leaving');
    const items = collectOverviewItems();
    // 没有窗口时点桌面不做任何事，也不再弹「当前没有打开的窗口」提示
    if (items.length === 0) return false;
    const wa = s.wm.getWorkArea();
    // 桌面上点一下：所有窗口滑到最近的水平边缘外，把整个桌面与壁纸预览露出来
    s.overview = true;
    s.ovItems = items;
    s.ovPointer = null;
    s.root.classList.add('is-overview');
    void s.root.offsetWidth;
    items.forEach((it) => {
        const centerX = it.x + it.w / 2;
        const goLeft = centerX < wa.left + wa.width / 2;
        const targetX = goLeft ? -(it.w + 36) : (wa.width + 36);
        it.el.style.transform = `translate3d(${Math.round(targetX)}px, ${Math.round(it.y)}px, 0)`;
    });
    renderDockStates();
    emitBus('overview:changed', { active: true });
    return true;
}

export function exitOverview() {
    if (!isWorkbenchOpen()) return false;
    const s = state;
    if (!s.overview) return false;
    s.overview = false;
    s.ovPointer = null;
    s.root.classList.add('is-ov-leaving');
    const items = s.ovItems;
    s.ovItems = [];
    for (const it of items) {
        try { it.el.style.transform = it.prev || ''; } catch { /* ignore */ }
    }
    if (s.ovTimer) clearTimeout(s.ovTimer);
    s.ovTimer = setTimeout(() => {
        s.ovTimer = null;
        try {
            if (state === s) {
                s.root.classList.remove('is-overview', 'is-ov-leaving');
                renderDockStates();
            }
        } catch { /* ignore */ }
    }, 260);
    renderDockStates();
    emitBus('overview:changed', { active: false });
    return true;
}

export function toggleOverview() {
    if (!isWorkbenchOpen()) return false;
    if (state.overview) return exitOverview();
    return enterOverview();
}

export function isOverviewOpen() {
    return Boolean(state?.overview);
}

function bindOverviewEvents(s) {
    const root = s.root;
    root.addEventListener('pointerdown', (e) => {
        if (state !== s) return;
        const t = e.target;
        if (s.overview) {
            const win = t?.closest?.('.stbs-win');
            if (win) {
                e.preventDefault();
                e.stopPropagation();
                s.ovBlockClick = true;
                setTimeout(() => { if (state === s) s.ovBlockClick = false; }, 420);
                const key = win.dataset.key || '';
                exitOverview();
                if (key && s.wm.has(key)) s.wm.focus(key);
                return;
            }
            const tool = t?.closest?.('.stbs-tool-win');
            if (tool) {
                e.preventDefault();
                e.stopPropagation();
                s.ovBlockClick = true;
                setTimeout(() => { if (state === s) s.ovBlockClick = false; }, 420);
                exitOverview();
                return;
            }
            if (t?.closest?.('.stbs-bubble')) return;
        }
        if (isBlankDesktopTarget(s, t)) {
            s.ovPointer = { id: e.pointerId, x: Number(e.clientX) || 0, y: Number(e.clientY) || 0, button: e.button, pointerType: e.pointerType || '' };
        } else {
            s.ovPointer = null;
        }
    }, true);

    root.addEventListener('pointerup', (e) => {
        if (state !== s) return;
        const p = s.ovPointer;
        if (!p) return;
        s.ovPointer = null;
        if (p.id !== e.pointerId) return;
        if (p.pointerType === 'mouse' && p.button !== 0) return;
        if (Math.hypot((Number(e.clientX) || 0) - p.x, (Number(e.clientY) || 0) - p.y) > 4) return;
        if (!isBlankDesktopTarget(s, e.target)) return;
        toggleOverview();
    }, true);

    root.addEventListener('pointercancel', () => { if (state === s) s.ovPointer = null; }, true);
    root.addEventListener('click', (e) => {
        if (state === s && s.ovBlockClick) {
            e.stopPropagation();
            e.preventDefault();
        }
    }, true);
}

/* ---------------- 窗口挂载依赖 ---------------- */

function createWindowDeps(rec) {
    return {
        appId: rec.appId,
        instanceKey: rec.key,
        profileId: rec.profileId,
        notify: (msg, type) => notifyWorkbench(msg, type),
        refresh: () => { if (isWorkbenchOpen()) state.wm.refresh(rec.key); },
        requestWallpaperRedraw: () => requestWorkbenchWallpaper(),
        navigate: (mainId, subId) => navigateWorkbench(mainId, subId),
        openApp: (appId) => openApp(appId),
        onRerenderAll: () => { try { runtime?.onRerenderAll?.(); } catch (err) { console.error('[stbs workbench] 重绘回调异常', err); } },
    };
}

/* ---------------- 对外动作 ---------------- */

/**
 * 打开 App 窗口；同 instanceKey 已存在时聚焦（或从 Dock 还原），不新开。
 * P1a：模型 / 生图先单例（profileId 置空），P2 再按方案多开。
 */
export function openApp(appId, opts = {}) {
    if (!isWorkbenchOpen()) return null;
    if (state.overview) exitOverview();
    const meta = getAppMeta(appId);
    if (!meta) return null;
    const profileId = typeof opts.profileId === 'string' ? opts.profileId : '';
    let geom = opts.geom;
    if (!geom) {
        try {
            const key = makeInstanceKey('app', appId, profileId);
            const saved = key ? getWorkspace().winGeom?.[key] : null;
            if (saved) geom = saved;
        } catch { /* ignore */ }
    }
    return state.wm.openApp(appId, { ...opts, profileId, geom });
}

export function handleDockClick(appId) {
    if (!isWorkbenchOpen()) return null;
    if (state.overview) exitOverview();
    const rec = state.wm.findByApp(appId);
    if (rec) {
        if (rec.minimized) { state.wm.restore(rec.key); return rec.key; }
        state.wm.focus(rec.key);
        return rec.key;
    }
    return openApp(appId);
}

export function requestWorkbenchWallpaper(reason = 'canvas') {
    if (!isWorkbenchOpen()) return false;
    return Boolean(state.wallpaper?.requestRedraw(reason));
}

export function refreshWorkbenchFocused() {
    if (!isWorkbenchOpen()) return false;
    const key = state.wm.getFocusedKey();
    let n = 0;
    if (key && state.wm.refresh(key)) n += 1;
    state.wallpaper?.requestRedraw('focused');
    return n > 0;
}

/**
 * 按领域刷新已挂载窗口 + 节流重绘壁纸（D15/D20）。
 */
export function refreshWorkbenchDomains(domains = ['all']) {
    if (!isWorkbenchOpen()) return 0;
    const list = Array.isArray(domains) ? domains : [domains];
    const all = list.length === 0 || list.includes('all');
    let n = 0;
    for (const rec of state.wm.listWindows()) {
        if (!rec.mounted) continue;
        const meta = getAppMeta(rec.appId);
        const hit = all || list.includes(rec.appId) || (meta && meta.domains.some((d) => list.includes(d)));
        if (!hit) continue;
        if (state.wm.refresh(rec.key)) n += 1;
    }
    state.wallpaper?.requestRedraw(`domains:${list.join(',')}`);
    return n;
}

export function syncWorkbenchTheme({ isLight = false } = {}) {
    if (!isWorkbenchOpen()) return false;
    syncThemeClass(isLight);
    updateHeader();
    return true;
}

export function notifyWorkbench(msg, type = 'info') {
    const text = String(msg || '').trim();
    if (!text || !isWorkbenchOpen()) return false;
    const host = state.root.querySelector('#stbs-wb-toasts');
    if (!host) return false;
    const prev = host.lastElementChild;
    if (prev && prev.dataset.msg === text) return true;
    while (host.children.length >= 2) host.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = `stbs-wb-toast is-${type}`;
    el.dataset.msg = text;
    el.textContent = text;
    host.appendChild(el);
    requestAnimationFrame(() => { try { el.classList.add('is-show'); } catch { /* ignore */ } });
    setTimeout(() => {
        el.classList.remove('is-show');
        setTimeout(() => el.remove(), 260);
    }, type === 'error' ? 3200 : 2100);
    return true;
}

export function navigateWorkbench(mainId, subId = null) {
    if (!isWorkbenchOpen()) return null;
    let appId = '';
    if (mainId === 'ai') appId = LEGACY_AI_MAP[subId] || 'models';
    else appId = LEGACY_NAV_MAP[mainId] || '';
    if (!appId) return null;
    return openApp(appId);
}

/**
 * 恢复默认布局：清空 workspace 存储、关闭全部窗口、Dock 回到默认顺序。
 */
export function resetWorkbenchLayout() {
    resetLayout();
    if (!isWorkbenchOpen()) return true;
    if (state.overview) exitOverview();
    state.wm.closeAll();
    renderDock();
    persistWorkspace();
    updateHeader();
    return true;
}

export function getWorkbenchSnapshot() {
    if (!isWorkbenchOpen()) return { open: false };
    const st = state.wm.getState();
    return {
        open: true,
        focused: st.focused,
        overview: Boolean(state.overview),
        workArea: st.workArea,
        windows: st.windows,
        wallpaper: state.wallpaper ? state.wallpaper.getStats() : null,
        dockOrder: state.root.querySelectorAll('.stbs-wb-dock-btn').length
            ? Array.from(state.root.querySelectorAll('.stbs-wb-dock-btn')).map((b) => b.dataset.app)
            : [],
        workspace: getWorkspace(),
    };
}

const workbenchApi = {
    closeWorkbench,
    openApp,
    navigateWorkbench,
    requestWorkbenchWallpaper,
    refreshWorkbenchDomains,
    getWorkbenchSnapshot,
    notifyWorkbench,
    toggleOverview,
    enterOverview,
    exitOverview,
    isOverviewOpen,
};
