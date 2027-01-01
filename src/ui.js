/**
 * ST-BubbleSkin v2.32.0 · 界面交互层
 */

import { escapeHtml, detectHostThemeMode, sampleHostChatSurface, invalidateHostSurfaceCache, bindSoftConfirm, normalizeName } from './utils.js';
import {
    getSettings,
    saveSettings,
    exportSettingsBundle,
    importSettingsBundle,
    DEMO_CHAR_KEY,
    DEMO_CHAR_NAME,
    DEMO_CHAR_2_KEY,
    DEMO_CHAR_2_NAME,
} from './settings.js';
import {
    getAllPalettes,
    getAllStyles,
    validatePalette,
    normalizeImportedPalette,
    exportPalettePackJson,
} from './palettes.js';
import {
    getAllMotions,
    syncMotionRootClasses,
} from './motion.js';
import {
    injectCustomStylesCss,
} from './styles.js';
import {
    getAiConfigSummary,
} from './ai-client.js';
import {
    testParseText,
    buildBubbleElement,
} from './parser.js';
import { bindPanelGestures } from './panel-gestures.js';
import { renderCharsUnifiedSub, renderUsersUnifiedSub } from './ui-characters.js';
import { FF_BREAKPOINTS } from './form-factor.js';
import { renderCharsMoodSub as renderCharsMoodPanel } from './ui-moods.js';
import { bindAvatarQueueHooks, subscribeAvatarQueue, getAvatarQueueSnapshot } from './avatar-queue.js';
import { openQueueDrawer, refreshQueueDrawer, closeQueueDrawer, isQueueDrawerOpen } from './ui-queue-drawer.js';
import { renderInlineAiStyleCard, renderInlineAiPaletteCard, renderInlineAiFormatCard, getAiStyleDraft } from './ui-ai-inline.js';
import { enhanceBubbleSelects, closeActiveBubbleSelect } from './ui-select.js';
import { emitBridgeEvent } from './bridge.js';
import { mountFab, updateFabQueueVisual, flashFabDoneDot } from './ui-fab.js';
import { renderAiModelHubSub as renderAiModelPanel, getEditingAiProfileId } from './ui-models.js';
import { renderAiImageEngineSub, getEditingImageProfileId } from './ui-image-gen.js';
import { renderAiPromptsSub, selectPromptTask } from './ui-prompts.js';
import { openAvatarLibraryDialog, renderAvatarLibraryPanel } from './ui-avatar-lightbox.js';
import { renderThoughtAvatarPicker, renderMoodDisplayPicker, renderNarrationStylePicker, renderScenePresetPicker, renderAlignModePicker, renderTypographyPickers, renderStreamingStatusControl } from './ui-visual-pickers.js';
import { createAlignTracker } from './layout.js';
import { syncPanelSkin, syncPreviewCanvasHostTheme } from './host-skin.js';
import { buildDynamicDefaultSample, replaceActorInSampleText, generateAiPreviewSample } from './preview-sample.js';
import { renderVisualStylesSub } from './ui-visual-styles.js';
import { bindQuickPopoverTrigger, closeQuickPopover } from './ui-quick-pop.js';
import { installQuickLook } from './ui-wb-quicklook.js';
import { renderRemotePaletteBrowser } from './ui-remote-browsers.js';
import { renderRulesPromptSub, renderRulesUnifiedSub } from './ui-rules.js';
import { renderTtsSettingsCard } from './ui-tts.js';
import { getTtsConfig } from './tts.js';
import { renderAvatarSetsSub, openAvatarSetsTab, setAvatarSetsFocus } from './ui-avatar-sets.js';
import { renderWorkbenchGallery, setGalleryView } from './ui-workbench-gallery.js';
import {
    openToolWindow,
    closeToolWindow,
    closeToolWindowsForHost,
    escapeTopToolWindow,
    attachToolRoot,
    detachToolRoot,
    getToolWindowSnapshot,
    getOpenToolWindow,
} from './ui-workbench-tools.js';
import { mountQueueWidget } from './ui-workbench-queue-widget.js';
import { getDraft, hasDraft, LEGACY_DRAFT_KEYS } from './draft-registry.js';
import { renderCharacterAvatarSection } from './ui-char-avatars.js';
import { makeToolInstanceKey } from './instance-key.js';
import { registerAppMount } from './app-registry.js';
import {
    initWorkbench,
    openWorkbench,
    requestWorkbenchWallpaper,
    isWorkbenchOpen,
    isWorkbenchEligible,
    refreshWorkbenchFocused,
    notifyWorkbench,
    syncWorkbenchTheme,
    navigateWorkbench,
    resetWorkbenchLayout,
} from './ui-workbench-shell.js';

const APP_VERSION = 'v2.33.11';

const TOOL_DRAFT_KEYS = Object.freeze({
    'ai-style': 'tool:ai-style:main',
    'ai-palette': 'tool:ai-palette:main',
    'ai-format': 'tool:ai-format:main',
});

let queueWidgetDestroy = null;
let pendingFormatExtra = null;

const MAIN_TABS = [
    {
        id: 'visual',
        icon: '◐',
        label: '外观',
        subs: [
            { id: 'base', label: '通用' },
            { id: 'motion', label: '动效' },
            { id: 'styles', label: '样式' },
            { id: 'palettes', label: '配色' },
        ],
    },
    {
        id: 'rules',
        icon: '⌘',
        label: '规则',
        subs: [
            { id: 'prompt', label: '提示词' },
            { id: 'rules', label: '解析规则' },
        ],
    },
    {
        id: 'chars',
        icon: '◎',
        label: '角色',
        subs: [
            { id: 'list', label: '角色列表' },
            { id: 'users', label: '用户映射' },
            { id: 'mood', label: '心情色标' },
        ],
    },
    {
        id: 'sets',
        icon: '❖',
        label: '套系',
        subs: [
            { id: 'list', label: '头像套系' },
        ],
    },
    {
        id: 'ai',
        icon: '✦',
        label: 'AI 助手',
        subs: [
            { id: 'model', label: '模型' },
            { id: 'image', label: '生图' },
            { id: 'tts', label: '语音' },
            { id: 'prompts', label: '提示词' },
        ],
    },
];

let onRerenderAll = () => {};
let activeMainTab = 'visual';
let activeSubByMain = {
    visual: 'base',
    rules: 'prompt',
    chars: 'list',
    sets: 'list',
    ai: 'model',
};

let modalOverlay = null;
let prevBodyOverflow = '';
let mobileCanvasCollapsed = true;
let cleanupGestures = null;
let queueUiSyncTimer = null;

let manualStyleDraft = null;
let aiStylePreviewPaletteIdx = 0;
let toastTimer = null;

let previewFilter = 'all'; // all | dialogue | thought
let previewEditorOpen = false;
let previewFocusStyleId = '';
let previewFocusPaletteId = '';
let previewFocusMotionId = '';
let previewFocusChar = '';
let previewStreamDemo = false;
let previewStreamDemoTimer = null;
const previewSlotState = { nextIdx: 0 };
let paletteSearch = '';
let paletteFilter = 'all'; // all | enabled | custom

function notify(msg, type = 'info') {
    const text = String(msg || '').trim();
    if (!text) return;
    if (isWorkbenchOpen()) notifyWorkbench(text, type);
    if (type === 'error') {
        try {
            if (typeof globalThis.toastr !== 'undefined' && typeof globalThis.toastr.error === 'function') {
                globalThis.toastr.error(text, 'BubbleSkin');
            }
        } catch { /* ignore */ }
    }
    const host = modalOverlay?.querySelector('#stbs-modal');
    if (host) {
        let el = host.querySelector('#stbs-inline-toast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'stbs-inline-toast';
            el.className = 'stbs-inline-toast';
            host.appendChild(el);
        }
        el.textContent = text;
        el.className = `stbs-inline-toast is-show is-${type}`;
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.classList.remove('is-show'); }, type === 'error' ? 3200 : 2100);
    }
}

function downloadJson(filename, dataObj) {
    const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openAvatarQueueTab() {
    activeMainTab = 'chars';
    activeSubByMain.chars = 'queue';
    if (modalOverlay) renderModalContent({ resetScroll: true });
    else openSettingsModal();
}

function syncHeaderQueuePill(snap) {
    const pill = modalOverlay?.querySelector('#stbs-hdr-qpill');
    if (!pill) return;
    if (snap.activeCount > 0) {
        pill.style.display = 'inline-flex';
        pill.textContent = `生图 ${Math.min(snap.batchDone + 1, snap.batchTotal)}/${snap.batchTotal}`;
    } else {
        pill.style.display = 'none';
    }
}

export function initUI({ rerenderAll }) {
    onRerenderAll = rerenderAll;
    mountFab({
        onOpenSettings: openPanelEntry,
        onOpenQueue: openAvatarQueueTab,
        onSyncVisibility: syncFabVisibility,
    });
    mountWandMenu();
    mountDrawerEntry();
    installQuickLook();
    bindAvatarQueueHooks({
        onAvatarApplied: (task, ref) => {
            // 套系编辑器发起的生图：生成完成后写回套系条目，兑现「完成后自动同步到套系」
            if (task?.avatarSetId && ref) {
                import('./avatar-sets.js').then((m) => m.setAvatarSetEntry(task.avatarSetId, task.targetName || task.targetNorm, task.slotId || '__main__', ref)).catch(() => {});
            }
            onRerenderAll();
            if (modalOverlay && activeMainTab === 'chars') {
                const activeEl = document.activeElement;
                const editingInput = activeEl && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName);
                if (!editingInput) renderModalContent();
            }
        },
        onBatchComplete: (summary) => {
            if (summary.succeeded > 0 || summary.hasError) flashFabDoneDot(Boolean(summary.hasError));
        },
    });
    subscribeAvatarQueue((snap) => {
        updateFabQueueVisual(snap);
        syncHeaderQueuePill(snap);
        if (isQueueDrawerOpen()) {
            if (queueUiSyncTimer) clearTimeout(queueUiSyncTimer);
            queueUiSyncTimer = setTimeout(() => {
                queueUiSyncTimer = null;
                refreshQueueDrawer(snap);
            }, 90);
        }
    });
    updateFabQueueVisual(getAvatarQueueSnapshot());
    bindQuickPopoverTrigger({
        getEffectiveThemeMode,
        notify,
        onRerenderAll: () => onRerenderAll(),
        openCharsTab: () => {
            if (isWorkbenchEligible()) {
                openWorkbench({ appId: 'chars' });
                return;
            }
            activeMainTab = 'chars';
            activeSubByMain.chars = 'list';
            openSettingsModal();
        },
        openSetsTab: (focus) => {
            if (openGalleryAlbum(focus || '')) return;
            openAvatarSetsTab({ focus });
            activeMainTab = 'sets';
            activeSubByMain.sets = 'list';
            openSettingsModal();
        },
    });
    registerWorkbenchAppMounts();
    initWorkbench({
        getEffectiveThemeMode: () => getEffectiveThemeMode(),
        applyThemeMode: (tm) => {
            const s = getSettings();
            s.themeMode = tm === 'light' || tm === 'dark' ? tm : 'auto';
            saveSettings();
            syncUITheme({ forceHost: true });
            emitBridgeEvent('theme_changed', { themeMode: s.themeMode, effMode: getEffectiveThemeMode() });
        },
        togglePanelSkin: () => {
            const s = getSettings();
            s.panelSkinMode = (s.panelSkinMode || 'host') === 'host' ? 'builtin' : 'host';
            saveSettings();
            syncUITheme({ forceHost: true });
            emitBridgeEvent('theme_changed', { panelSkinMode: s.panelSkinMode, effMode: getEffectiveThemeMode() });
            return s.panelSkinMode;
        },
        toggleFabVisible: () => {
            const s = getSettings();
            s.fabVisible = !s.fabVisible;
            saveSettings();
            syncFabVisibility();
            return s.fabVisible;
        },
        toggleEnabled: () => {
            const s = getSettings();
            s.enabled = !s.enabled;
            saveSettings();
            syncFabVisibility();
            return s.enabled;
        },
        onRerenderAll: () => { try { onRerenderAll(); } catch (e) { /* ignore */ } },
        onWorkbenchOpened: (root) => {
            try { attachToolRoot(root, { notify: (msg, type) => notifyWorkbench(msg, type) }); } catch { /* ignore */ }
            try {
                if (queueWidgetDestroy) queueWidgetDestroy();
                queueWidgetDestroy = mountQueueWidget(root, {
                    onShowInAlbum: () => { openGalleryAlbum(''); },
                });
            } catch (err) { console.warn('[stbs workbench] 队列挂件挂载失败', err); }
        },
        onWorkbenchClosed: () => {
            try { if (queueWidgetDestroy) queueWidgetDestroy(); } catch { /* ignore */ }
            queueWidgetDestroy = null;
            try { detachToolRoot(); } catch { /* ignore */ }
            pendingFormatExtra = null;
            syncUITheme();
            syncFabVisibility();
            if (modalOverlay) renderModalContent();
        },
        escapeTopToolWindow: () => escapeTopToolWindow(),
        onHostWindowClosing: ({ key, appId }) => { closeToolWindowsForHost({ hostKey: key || '', hostAppId: appId || '' }); },
        onQueueBadgeClick: () => {
            const btn = document.getElementById('stbs-wb-qw-toggle');
            if (!btn) return false;
            btn.click();
            return true;
        },
        getWallpaperScenario: () => computeWallpaperScenario(),
        getWallpaperDrafts: () => computeWallpaperDrafts(),
        onWallpaperBubbleClick: (info) => handleWallpaperBubbleClick(info),
    });
    // 启动闭包按需化：工作台 11 视图改为动态 import，首屏渲染后空闲预热，
    // 打开工作台时不再有冷加载卡顿，也不阻塞宿主聊天气泡首屏
    setTimeout(prefetchWorkbenchViews, 300);
}

const WORKBENCH_VIEW_FILES = [
    './ui-wb-visual-view.js', './ui-wb-styles-view.js', './ui-wb-palettes-view.js',
    './ui-wb-chars-view.js', './ui-wb-mood-view.js', './ui-wb-rules-view.js',
    './ui-wb-models-view.js', './ui-wb-image-view.js', './ui-wb-tts-view.js',
    './ui-wb-prompts-view.js', './ui-wb-settings-view.js',
];
let viewPrefetch = null;
function prefetchWorkbenchViews() {
    if (!viewPrefetch) viewPrefetch = Promise.allSettled(WORKBENCH_VIEW_FILES.map((f) => import(f)));
    return viewPrefetch;
}

/* ==========================================================================
 * 0.1 P1b 工作台：套系路由、工具窗、壁纸联动
 * ========================================================================== */
function openGalleryAlbum(focusName = '') {
    setGalleryView({ tab: 'album', focusName });
    if (!isWorkbenchEligible()) return false;
    openWorkbench({ appId: 'gallery' });
    try { refreshWorkbenchFocused(); } catch { /* ignore */ }
    return true;
}

function wbRedrawWallpaper(reason = 'ui') {
    try { requestWorkbenchWallpaper(reason); } catch { /* ignore */ }
}

function currentPreviewCharName() {
    const s = getSettings();
    if (previewFocusChar === DEMO_CHAR_KEY) return s.demoProfile?.displayName || DEMO_CHAR_NAME;
    if (previewFocusChar === DEMO_CHAR_2_KEY) return s.demoProfile2?.displayName || DEMO_CHAR_2_NAME;
    return previewFocusChar || s.demoProfile?.displayName || DEMO_CHAR_NAME;
}

function computeWallpaperScenario() {
    if (!isWorkbenchOpen()) return { mode: 'default' };
    let focused = '';
    try { focused = window.__stbsWorkbench?.getWorkbenchSnapshot?.()?.focused || ''; } catch { focused = ''; }
    const appId = focused.startsWith('app:') ? String(focused.split(':')[1] || '') : '';
    if (appId === 'chars') return { mode: 'chars', name: currentPreviewCharName() };
    if (appId === 'mood') return { mode: 'mood', name: currentPreviewCharName() };
    if (appId === 'rules') return { mode: 'rules' };
    if (appId === 'gallery') return { mode: 'gallery' };
    if (appId === 'visual' || appId === 'styles' || appId === 'palettes') return { mode: 'multi' };
    return { mode: 'default' };
}

function computeWallpaperDrafts() {
    const style = getDraft(TOOL_DRAFT_KEYS['ai-style'], 'style') || getDraft(LEGACY_DRAFT_KEYS.style, 'style') || null;
    const palettes = getDraft(TOOL_DRAFT_KEYS['ai-palette'], 'palettes') || getDraft(LEGACY_DRAFT_KEYS.palettes, 'palettes') || null;
    const format = getDraft(TOOL_DRAFT_KEYS['ai-format'], 'format') || getDraft(LEGACY_DRAFT_KEYS.format, 'format') || null;
    return { style, palettes, format };
}

function handleWallpaperBubbleClick(info) {
    const name = String(info?.name || '').trim();
    if (!name || name === '未知') return;
    const s = getSettings();
    const demo1 = s.demoProfile?.displayName || DEMO_CHAR_NAME;
    const demo2 = s.demoProfile2?.displayName || DEMO_CHAR_2_NAME;
    if (normalizeName(name) === normalizeName(demo1)) previewFocusChar = DEMO_CHAR_KEY;
    else if (normalizeName(name) === normalizeName(demo2)) previewFocusChar = DEMO_CHAR_2_KEY;
    else previewFocusChar = name;
    previewFocusStyleId = '';
    previewFocusPaletteId = '';
    previewFocusMotionId = '';
    try { openWorkbench({ appId: 'chars' }); } catch { /* ignore */ }
    const focusName = name;
    const mark = () => {
        const root = document.getElementById('stbs-workbench-root');
        if (!root) return;
        const rows = Array.from(root.querySelectorAll('.stbs-win[data-app="chars"] .stbs-char-row, .stbs-win[data-app="chars"] .wbch-item'));
        const row = rows.find((r) => normalizeName(r.dataset.charName || '') === normalizeName(focusName));
        if (!row) return;
        row.classList.add('is-wall-focus');
        try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { /* ignore */ }
        setTimeout(() => { try { row.classList.remove('is-wall-focus'); } catch { /* ignore */ } }, 2200);
    };
    mark();
    setTimeout(mark, 120);
}

function openAiStyleTool() {
    const key = TOOL_DRAFT_KEYS['ai-style'];
    return openToolWindow({
        toolId: 'ai-style',
        target: 'main',
        title: 'AI 生成样式',
        hostAppId: 'styles',
        width: 420,
        height: 600,
        draftKey: key,
        draftKind: 'style',
        mount: (body, ctx) => {
            const slot = document.createElement('div');
            slot.className = 'stbs-tool-slot';
            body.appendChild(slot);
            renderInlineAiStyleCard(slot, {
                createAiStatusBanner,
                draftKey: key,
                onSwapPalette: () => { aiStylePreviewPaletteIdx++; wbRedrawWallpaper('draft'); },
                onPreviewChanged: () => { wbRedrawWallpaper('draft'); },
                onSaved: () => {
                    onRerenderAll();
                    refreshWorkbenchDomains(['styles', 'palettes']);
                    ctx.refresh();
                    wbRedrawWallpaper('saved');
                },
                onClose: () => closeToolWindow(ctx.key),
                notify,
            });
        },
    });
}

function openAiPaletteTool() {
    const key = TOOL_DRAFT_KEYS['ai-palette'];
    return openToolWindow({
        toolId: 'ai-palette',
        target: 'main',
        title: 'AI 生成配色',
        hostAppId: 'palettes',
        width: 430,
        height: 640,
        draftKey: key,
        draftKind: 'palettes',
        mount: (body, ctx) => {
            const slot = document.createElement('div');
            slot.className = 'stbs-tool-slot';
            body.appendChild(slot);
            renderInlineAiPaletteCard(slot, {
                effMode: getEffectiveThemeMode(),
                createAiStatusBanner,
                draftKey: key,
                onImported: () => {
                    onRerenderAll();
                    refreshWorkbenchDomains(['palettes', 'styles']);
                    ctx.refresh();
                    wbRedrawWallpaper('saved');
                },
                onClose: () => closeToolWindow(ctx.key),
                notify,
            });
        },
    });
}

function openAiFormatTool() {
    const key = TOOL_DRAFT_KEYS['ai-format'];
    return openToolWindow({
        toolId: 'ai-format',
        target: 'main',
        title: 'AI 格式工坊',
        hostAppId: 'rules',
        width: 460,
        height: 680,
        draftKey: key,
        draftKind: 'format',
        mount: (body, ctx) => {
            const slot = document.createElement('div');
            slot.className = 'stbs-tool-slot';
            body.appendChild(slot);
            renderInlineAiFormatCard(slot, {
                effMode: getEffectiveThemeMode(),
                createAiStatusBanner,
                draftKey: key,
                onApplied: () => {
                    onRerenderAll();
                    refreshWorkbenchDomains(['rules']);
                    ctx.refresh();
                    wbRedrawWallpaper('saved');
                },
                onApplyPrompt: (promptText) => {
                    try { pendingFormatExtra?.onApplyPrompt?.(promptText); } catch { /* ignore */ }
                },
                onClose: () => closeToolWindow(ctx.key),
                notify,
            });
        },
    });
}

function openAvatarStationTool(target) {
    if (!target || typeof target !== 'object') return null;
    const t = target;
    return openToolWindow({
        toolId: 'avatar-station',
        target: t.target || 'unknown',
        title: `头像工位 · ${t.displayName || ''}`,
        hostAppId: 'chars',
        width: 430,
        height: 650,
        draftKind: '',
        mount: (body, ctx) => {
            const sec = document.createElement('div');
            sec.className = 'stbs-tool-avatar';
            body.appendChild(sec);
            renderCharacterAvatarSection(sec, {
                kind: t.kind,
                profile: t.profile,
                norm: t.norm,
                displayName: t.displayName,
                genderText: t.genderText,
                ensureOv: t.ensureOv,
                onOpenQueueTab: () => openQueueDrawer({ notify }),
                onChanged: () => {
                    onRerenderAll();
                    refreshWorkbenchDomains(['chars']);
                    wbRedrawWallpaper('avatar');
                    ctx.refresh();
                },
                notify,
            });
        },
    });
}

function openPanelEntry() {
    if (isWorkbenchEligible()) {
        openWorkbench();
        return;
    }
    openSettingsModal();
}

/* ==========================================================================
 * 0. 桌面工作台 App 挂载（P1a：复用现有渲染内容，不重写表单）
 * ========================================================================== */
function wbRerender(deps) {
    return () => {
        try {
            if (deps && typeof deps.refresh === 'function') deps.refresh();
            else refreshWorkbenchFocused();
        } catch { /* ignore */ }
    };
}

function wbRefreshFocused() {
    try { refreshWorkbenchFocused(); } catch { /* ignore */ }
}

function wbSetPreviewChar(target) {
    const cur = getSettings();
    const pickedName = (typeof target === 'object' && target)
        ? String(target.name || '').trim()
        : (target === DEMO_CHAR_KEY ? (cur.demoProfile?.displayName || DEMO_CHAR_NAME) : (target === DEMO_CHAR_2_KEY ? (cur.demoProfile2?.displayName || DEMO_CHAR_2_NAME) : String(target || '').trim()));
    previewFocusChar = (typeof target === 'object' && target?.key) ? target.key : pickedName;
    if (pickedName) {
        const baseSample = (cur.previewSampleText && cur.previewSampleText.trim())
            ? cur.previewSampleText
            : buildDynamicDefaultSample(cur.ruleGroups, cur.demoProfile?.displayName || DEMO_CHAR_NAME, cur.demoProfile2?.displayName || DEMO_CHAR_2_NAME);
        const rep = replaceActorInSampleText(baseSample, pickedName, cur.ruleGroups, previewSlotState);
        if (rep.changed) {
            cur.previewSampleText = rep.text;
            saveSettings();
            const ta = modalOverlay?.querySelector('#stbs-canvas-ta');
            if (ta && previewEditorOpen) ta.value = rep.text;
        }
    }
    previewFocusStyleId = '';
    previewFocusPaletteId = '';
    previewFocusMotionId = '';
}

function registerWorkbenchAppMounts() {
    registerAppMount('visual', async (host, deps) => {

        const { renderWorkbenchVisualView } = await import('./ui-wb-visual-view.js');        host.innerHTML = '';
        const rerender = wbRerender(deps);
        renderWorkbenchVisualView(host, {
            mode: getEffectiveThemeMode(),
            notify,
            onRerenderAll,
            renderLiveCanvas: wbRefreshFocused,
            syncFabVisibility,
            syncMotionRootClasses,
            exportConfig: () => { downloadJson('BubbleSkin-config.json', exportSettingsBundle()); notify('已导出配置'); },
            importConfigFile: async (file) => {
                importSettingsBundle(JSON.parse(await file.text()));
                emitBridgeEvent('settings_imported', {});
                syncFabVisibility();
                onRerenderAll();
                rerender();
            },
            openAvatarLibrary: () => {
                if (isWorkbenchEligible()) { openWorkbench({ appId: 'gallery' }); return; }
                openAvatarLibraryDialog({ notify });
            },
            triggerRuleReparse,
            previewFocusMotionId,
            setPreviewFocusMotionId: (v) => { previewFocusMotionId = v; },
            setPreviewFocusStyleId: (v) => { previewFocusStyleId = v; },
            previewStreamDemo,
            toggleStreamPreview: () => {
                if (previewStreamDemoTimer) { clearTimeout(previewStreamDemoTimer); previewStreamDemoTimer = null; }
                previewStreamDemo = !previewStreamDemo;
                if (previewStreamDemo) {
                    previewStreamDemoTimer = setTimeout(() => {
                        previewStreamDemo = false;
                        previewStreamDemoTimer = null;
                        try { refreshWorkbenchFocused(); } catch { /* ignore */ }
                    }, 6000);
                }
                return previewStreamDemo;
            },
        });
    });

    registerAppMount('styles', async (host, deps) => {

        const { renderWorkbenchStylesView } = await import('./ui-wb-styles-view.js');        host.innerHTML = '';
        const rerender = wbRerender(deps);
        renderWorkbenchStylesView(host, {
            mode: getEffectiveThemeMode(),
            previewFocusStyleId,
            previewFocusPaletteId,
            setPreviewFocusStyleId: (v) => { previewFocusStyleId = v; },
            setManualStyleDraft: (v) => { manualStyleDraft = v; },
            applyPreviewOverrides,
            renderLiveCanvas: wbRefreshFocused,
            renderModalContent: rerender,
            onRerenderAll,
            openInlineAiStyle: () => openAiStyleTool(),
            downloadJson,
            notify,
        });
    });

    registerAppMount('palettes', async (host) => {

        const { renderWorkbenchPalettesView } = await import('./ui-wb-palettes-view.js');        host.innerHTML = '';
        renderWorkbenchPalettesView(host, {
            mode: getEffectiveThemeMode(),
            previewFocusPaletteId,
            setPreviewFocusPaletteId: (v) => { previewFocusPaletteId = v; },
            applyPreviewOverrides,
            renderLiveCanvas: wbRefreshFocused,
            onRerenderAll,
            openAiPalette: () => openAiPaletteTool(),
            downloadJson,
            notify,
        });
    });

    registerAppMount('chars', async (host, deps) => {

        const { renderWorkbenchCharsView } = await import('./ui-wb-chars-view.js');        host.innerHTML = '';
        const rerender = wbRerender(deps);
        // P4b 窗口直达：组件卡点角色 → 同窗口选中并聚焦预览（focus 由窗口管理器消费一次）
        const focus = deps && deps.focus && typeof deps.focus === 'object' ? deps.focus : null;
        if (focus && focus.kind === 'char' && focus.name) {
            try { wbSetPreviewChar(focus.name); } catch { /* ignore */ }
        }
        const props = {
            mode: getEffectiveThemeMode(),
            focus,
            initialKind: deps && deps.profileId === 'users' ? 'users' : '',
            openInNewWindow: (kind) => { try { openWorkbench({ appId: 'chars', profileId: kind === 'users' ? 'users' : '' }); } catch { /* ignore */ } },
            previewFocusChar,
            setPreviewChar: (target) => { wbSetPreviewChar(target); rerender(); },
            notify,
            onRerenderAll,
            renderModalContent: rerender,
            onOpenQueueTab: () => openQueueDrawer({ notify }),
            onOpenSetsTab: (nm) => { try { openGalleryAlbum(nm || ''); } catch { /* ignore */ } },
            openAlbum: (nm) => { try { openGalleryAlbum(nm || ''); } catch { /* ignore */ } },
            onOpenAvatarStation: (target) => {
                try { openAvatarStationTool({ ...target, ensureOv: target.ensureOv }); } catch (err) { console.warn('[stbs workbench] 头像工位打开失败', err); }
            },
        };
        renderWorkbenchCharsView(host, props);
        enhanceBubbleSelects(host);
    });

    registerAppMount('mood', async (host) => {

        const { renderWorkbenchMoodView } = await import('./ui-wb-mood-view.js');        host.innerHTML = '';
        renderWorkbenchMoodView(host, { mode: getEffectiveThemeMode(), notify, onRerenderAll });
    });

    registerAppMount('rules', async (host, deps) => {

        const { renderWorkbenchRulesView } = await import('./ui-wb-rules-view.js');        host.innerHTML = '';
        renderWorkbenchRulesView(host, {
            mode: getEffectiveThemeMode(),
            focus: deps && deps.focus && typeof deps.focus === 'object' ? deps.focus : null,
            notify,
            onRerenderAll,
            triggerRuleReparse,
            renderLiveCanvas: wbRefreshFocused,
            createAiStatusBanner,
            openInlineAiFormat: (slot, extra = {}) => {
                pendingFormatExtra = extra || null;
                return openAiFormatTool();
            },
            openStitchPromptEditor: () => {
                selectPromptTask('promptStitch');
                try { navigateWorkbench('ai', 'prompts'); } catch { /* ignore */ }
            },
        });
    });

    registerAppMount('gallery', async (host, deps) => {
        const rerender = wbRerender(deps);
        await renderWorkbenchGallery(host, {
            notify,
            onRerenderAll,
            renderModalContent: rerender,
            refreshRelated: (domains) => {
                try { refreshWorkbenchDomains(domains); } catch { /* ignore */ }
                wbRedrawWallpaper('gallery');
            },
            getMode: getEffectiveThemeMode,
        });
    });

    registerAppMount('models', async (host, deps) => {

        const { renderWorkbenchModelsView } = await import('./ui-wb-models-view.js');        host.innerHTML = '';
        renderWorkbenchModelsView(host, {
            profileId: deps?.profileId || '',
            notify,
            onRerenderAll,
            refresh: wbRerender(deps),
            openProfileWindow: (pid) => { try { openWorkbench({ appId: 'models', profileId: pid }); } catch { /* ignore */ } },
        });
    });

    registerAppMount('image', async (host, deps) => {

        const { renderWorkbenchImageView } = await import('./ui-wb-image-view.js');        host.innerHTML = '';
        renderWorkbenchImageView(host, {
            profileId: deps?.profileId || '',
            notify,
            onRerenderAll,
            refresh: wbRerender(deps),
            openProfileWindow: (pid) => { try { openWorkbench({ appId: 'image', profileId: pid }); } catch { /* ignore */ } },
        });
    });

    registerAppMount('tts', async (host) => {

        const { renderWorkbenchTtsView } = await import('./ui-wb-tts-view.js');        host.innerHTML = '';
        renderWorkbenchTtsView(host, { notify, onRerenderAll });
    });

    registerAppMount('prompts', async (host) => {

        const { renderWorkbenchPromptsView } = await import('./ui-wb-prompts-view.js');        host.innerHTML = '';
        renderWorkbenchPromptsView(host, { notify });
    });

    registerAppMount('settings', async (host, deps) => {

        const { renderWorkbenchSettingsView } = await import('./ui-wb-settings-view.js');        host.innerHTML = '';
        const rerender = wbRerender(deps);
        renderWorkbenchSettingsView(host, {
            appVersion: APP_VERSION,
            notify,
            resetLayout: () => { resetWorkbenchLayout(); },
            exportConfig: () => { downloadJson('BubbleSkin-config.json', exportSettingsBundle()); notify('已导出配置'); },
            importConfigFile: async (file) => {
                importSettingsBundle(JSON.parse(await file.text()));
                emitBridgeEvent('settings_imported', {});
                syncFabVisibility();
                onRerenderAll();
                rerender();
            },
        });
    });
}

function getEffectiveThemeMode() {
    const mode = getSettings().themeMode || 'auto';
    return mode === 'auto' ? detectHostThemeMode() : mode;
}

function navigateTo(mainId, subId = null) {
    if (isWorkbenchOpen()) {
        navigateWorkbench(mainId, subId);
        return;
    }
    activeMainTab = mainId;
    if (subId) activeSubByMain[mainId] = subId;
    renderModalContent({ resetScroll: true });
}

/* ==========================================================================
 * 1. 悬浮入口 (FAB)
 * ========================================================================== */
export function syncFabVisibility() {
    const fab = document.getElementById('stbs-fab');
    if (!fab) return;
    const s = getSettings();
    const effMode = getEffectiveThemeMode();
    fab.classList.toggle('stbs-fab-hidden', !s.fabVisible);
    fab.classList.toggle('stbs-fab-paused', !s.enabled);
    fab.classList.toggle('stbs-ui-light', effMode === 'light');
    fab.title = s.enabled ? 'BubbleSkin 设置' : 'BubbleSkin 已停用';
}

export function syncUITheme({ forceHost = false } = {}) {
    if (forceHost) invalidateHostSurfaceCache();
    const effMode = getEffectiveThemeMode();
    const isLight = effMode === 'light';
    document.documentElement.classList.toggle('stbs-ui-theme-light', isLight);
    if (modalOverlay) modalOverlay.classList.toggle('stbs-ui-light', isLight);
    syncWorkbenchTheme({ isLight });
    const qp = document.getElementById('stbs-quick-pop');
    if (qp) qp.classList.toggle('stbs-ui-light', isLight);
    const fab = document.getElementById('stbs-fab');
    if (fab) fab.classList.toggle('stbs-ui-light', isLight);
    syncPanelSkin({ panelSkinMode: getSettings().panelSkinMode || 'host', effMode, force: forceHost });
}

/* ==========================================================================
 * 2. 扩展菜单与设置抽屉入口
 * ========================================================================== */
function mountWandMenu() {
    const tryInject = () => {
        const menu = document.getElementById('extensionsMenu');
        if (!menu || document.getElementById('stbs-wand-item')) return;
        const item = document.createElement('div');
        item.id = 'stbs-wand-item';
        item.className = 'list-group-item flex-container flexGap5 interactable';
        item.tabIndex = 0;
        item.innerHTML = `<i class="fa-solid fa-comments"></i><span>BubbleSkin</span>`;
        item.addEventListener('click', () => openSettingsModal());
        menu.appendChild(item);
    };
    tryInject();
    const obs = new MutationObserver(() => tryInject());
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => obs.disconnect(), 15000);
}

function mountDrawerEntry() {
    const tryInject = () => {
        const container = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
        if (!container || document.getElementById('stbs-drawer-entry')) return;
        const wrap = document.createElement('div');
        wrap.id = 'stbs-drawer-entry';
        wrap.className = 'inline-drawer';
        wrap.innerHTML = `
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>BubbleSkin</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <div class="stbs-drawer-box">
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" class="menu_button" id="stbs-drawer-open">打开设置</button>
                    </div>
                </div>
            </div>
        `;
        container.appendChild(wrap);
        wrap.querySelector('#stbs-drawer-open').addEventListener('click', () => openSettingsModal());
    };
    tryInject();
    setTimeout(tryInject, 2500);
}

/* ==========================================================================
 * 4. 设置面板
 * ========================================================================== */
function getFabToggleSvg(visible) {
    if (visible) {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7" stroke-dasharray="3 2.5"/><path d="M4.5 4.5l15 15"/></svg>';
}

function getPanelSkinSvg(isHost) {
    if (isHost) {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4.5A4.5 4.5 0 0 0 12 3Z"/><circle cx="8.5" cy="9.5" r="1" fill="currentColor"/><circle cx="7.5" cy="13.5" r="1" fill="currentColor"/><circle cx="12.5" cy="7.5" r="1" fill="currentColor"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M4 9.5h16"/><path d="M9.5 9.5V20"/></svg>';
}

function getTtsAutoSvg(on) {
    if (on) return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.2a9.5 9.5 0 0 1 0 13.6"/></svg>';
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';
}

function syncHeaderSkinAndFab() {
    if (!modalOverlay) return;
    const s = getSettings();
    const tts = getTtsConfig();
    const ttsBtn = modalOverlay.querySelector('#stbs-tts-auto-toggle');
    if (ttsBtn) {
        const autoOn = Boolean(tts.enabled && tts.autoPlayNewFloor);
        ttsBtn.innerHTML = getTtsAutoSvg(autoOn);
        ttsBtn.classList.toggle('is-active', autoOn);
        ttsBtn.title = autoOn ? '新楼层自动朗读：已开启（点击关闭）' : '新楼层自动朗读：已关闭（点击开启）';
    }
    const fabBtn = modalOverlay.querySelector('#stbs-fab-toggle');
    if (fabBtn) {
        const fabOn = s.fabVisible !== false;
        fabBtn.innerHTML = getFabToggleSvg(fabOn);
        fabBtn.classList.toggle('is-active', fabOn);
        fabBtn.classList.toggle('is-dim', !fabOn);
        fabBtn.title = fabOn ? '悬浮入口：已显示（点击隐藏）' : '悬浮入口：已隐藏（点击显示）';
    }
    const optFab = modalOverlay.querySelector('#stbs-opt-fab');
    if (optFab) optFab.checked = s.fabVisible !== false;
    const pskinBtn = modalOverlay.querySelector('#stbs-pskin-toggle');
    if (pskinBtn) {
        const isHost = (s.panelSkinMode || 'host') !== 'builtin';
        pskinBtn.innerHTML = getPanelSkinSvg(isHost);
        pskinBtn.classList.toggle('is-active', isHost);
        pskinBtn.title = isHost ? '面板皮肤：跟随酒馆（点击切至内置）' : '面板皮肤：内置皮肤（点击跟随酒馆）';
    }
}

export function openSettingsModal() {
    closeQuickPopover();
    invalidateHostSurfaceCache();
    if (modalOverlay) {
        syncUITheme({ forceHost: true });
        renderModalContent();
        return;
    }

    modalOverlay = document.createElement('div');
    modalOverlay.id = 'stbs-modal-overlay';
    modalOverlay.innerHTML = `
        <div id="stbs-modal" role="dialog" aria-label="BubbleSkin 设置">
            <div class="stbs-sheet-grabber" title="上下拖动调整高度"></div>
            <div class="stbs-m-head">
                <div class="stbs-m-title">
                    <span>BubbleSkin</span>
                    <span class="stbs-m-ver">${APP_VERSION}</span>
                </div>
                <div class="stbs-hdr-actions">
                    <button type="button" class="stbs-hdr-qpill" id="stbs-hdr-qpill" style="display:none;" title="头像生成队列"></button>
                    <button type="button" class="stbs-icon-btn" id="stbs-tts-auto-toggle" title="新楼层自动朗读"></button>
                    <button type="button" class="stbs-icon-btn" id="stbs-fab-toggle" title="显示或隐藏悬浮入口"></button>
                    <button type="button" class="stbs-icon-btn" id="stbs-pskin-toggle" title="切换面板皮肤"></button>
                    <span class="stbs-hdr-sep"></span>
                    <div class="stbs-theme-seg" id="stbs-theme-seg" role="group" aria-label="外观模式">
                        <button type="button" data-tm="auto" title="跟随系统外观">自动</button>
                        <button type="button" data-tm="light" title="浅色模式">浅</button>
                        <button type="button" data-tm="dark" title="深色模式">深</button>
                    </div>
                    <button type="button" class="stbs-master-toggle" id="stbs-master-toggle"></button>
                    <button type="button" class="stbs-m-close" id="stbs-m-close" aria-label="关闭">×</button>
                </div>
            </div>

            <div class="stbs-m-tabs" id="stbs-m-tabs">
                ${MAIN_TABS.map((t) => `<button type="button" class="stbs-m-tab" data-main="${t.id}">${t.label}</button>`).join('')}
            </div>

            <div class="stbs-m-workspace">
                <div class="stbs-m-left">
                    <div class="stbs-subbar">
                        <div class="stbs-seg" id="stbs-sub-seg"></div>
                    </div>
                    <div class="stbs-m-body" id="stbs-m-body"></div>
                </div>
                <aside class="stbs-m-canvas ${mobileCanvasCollapsed ? 'is-collapsed' : ''}" id="stbs-m-canvas">
                    <div class="stbs-canvas-head">
                        <span id="stbs-canvas-title">预览</span>
                        <div style="display:flex; align-items:center; gap:5px;">
                            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-canvas-reset-focus" style="display:none;">重置</button>
                            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-canvas-swap-pal" style="display:none;">换配色</button>
                            <button type="button" class="stbs-btn stbs-btn-sm stbs-canvas-toggle" id="stbs-canvas-toggle">${mobileCanvasCollapsed ? '展开 ▾' : '收起 ▴'}</button>
                        </div>
                    </div>
                    <div class="stbs-canvas-bar">
                        <div class="stbs-pills" id="stbs-canvas-filter">
                            <button type="button" class="stbs-pill" data-f="all">全部</button>
                            <button type="button" class="stbs-pill" data-f="dialogue">对白</button>
                            <button type="button" class="stbs-pill" data-f="thought">心声</button>
                        </div>
                        <div style="display:flex; gap:5px; align-items:center;">
                            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-canvas-host-bg" title="切换是否继承当前酒馆聊天区背景与字体">酒馆底色</button>
                            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-canvas-ai-sample" title="随机从人物库选 2–5 人按当前规则由 AI 生成样例">AI 样例</button>
                            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-canvas-edit-btn">编辑样例</button>
                        </div>
                    </div>
                    <div class="stbs-canvas-editor" id="stbs-canvas-editor" style="display:none;">
                        <textarea class="stbs-textarea" id="stbs-canvas-ta" style="min-height:92px;"></textarea>
                        <div class="stbs-row">
                            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-canvas-sample-reset">恢复默认样例</button>
                            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-canvas-sample-done">完成</button>
                        </div>
                    </div>
                    <div class="stbs-canvas-body" id="stbs-canvas-body"></div>
                </aside>
            </div>

            <div class="stbs-m-dock" id="stbs-m-dock">
                ${MAIN_TABS.map((t) => `<button type="button" data-main="${t.id}"><span>${t.icon}</span><span>${t.label}</span></button>`).join('')}
            </div>

            <div class="stbs-rz stbs-rz-e" data-dir="e"></div>
            <div class="stbs-rz stbs-rz-w" data-dir="w"></div>
            <div class="stbs-rz stbs-rz-s" data-dir="s"></div>
            <div class="stbs-rz stbs-rz-se" data-dir="se"></div>
            <div class="stbs-rz stbs-rz-sw" data-dir="sw"></div>
        </div>
    `;

    prevBodyOverflow = document.body.style.overflow;
    if (window.innerWidth <= FF_BREAKPOINTS.phone) document.body.style.overflow = 'hidden';
    document.body.appendChild(modalOverlay);

    const modalEl = modalOverlay.querySelector('#stbs-modal');
    cleanupGestures = bindPanelGestures(modalOverlay, modalEl, { onClose: closeSettingsModal });

    modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay && window.innerWidth <= FF_BREAKPOINTS.phone) closeSettingsModal();
    });
    modalOverlay.querySelector('#stbs-m-close').onclick = closeSettingsModal;
    modalOverlay.querySelector('#stbs-hdr-qpill').onclick = () => openQueueDrawer({ notify });
    syncHeaderQueuePill(getAvatarQueueSnapshot());

    modalOverlay.querySelector('#stbs-tts-auto-toggle').onclick = () => {
        const t = getTtsConfig();
        const next = !(t.enabled && t.autoPlayNewFloor);
        if (next) t.enabled = true;
        t.autoPlayNewFloor = next;
        saveSettings();
        syncHeaderSkinAndFab();
        const chk = modalOverlay.querySelector('#stbs-tts-auto');
        if (chk) chk.checked = next;
        notify(next ? '已开启新楼层自动朗读' : '已关闭自动朗读');
    };

    modalOverlay.querySelector('#stbs-fab-toggle').onclick = () => {
        const s = getSettings();
        s.fabVisible = !s.fabVisible;
        saveSettings();
        syncFabVisibility();
        syncHeaderSkinAndFab();
        notify(s.fabVisible ? '已显示悬浮入口' : '已隐藏悬浮入口');
    };

    modalOverlay.querySelector('#stbs-pskin-toggle').onclick = () => {
        const s = getSettings();
        const isHost = (s.panelSkinMode || 'host') !== 'builtin';
        s.panelSkinMode = isHost ? 'builtin' : 'host';
        saveSettings();
        syncUITheme({ forceHost: true });
        syncHeaderSkinAndFab();
        emitBridgeEvent('theme_changed', { panelSkinMode: s.panelSkinMode, effMode: getEffectiveThemeMode() });
        notify(s.panelSkinMode === 'host' ? '面板皮肤：跟随酒馆' : '面板皮肤：内置皮肤');
    };

    modalOverlay.querySelectorAll('#stbs-theme-seg button').forEach((btn) => {
        btn.onclick = () => {
            const tm = btn.dataset.tm || 'auto';
            const s = getSettings();
            s.themeMode = tm;
            if (tm === 'auto') {
                s.previewFollowHostTheme = true;
            } else {
                s.themeManual = tm;
                if (s.previewFollowHostTheme !== false && tm !== sampleHostChatSurface().mode) {
                    s.previewFollowHostTheme = false;
                }
            }
            saveSettings();
            syncUITheme();
            syncFabVisibility();
            emitBridgeEvent('theme_changed', { themeMode: tm, effMode: getEffectiveThemeMode() });
            onRerenderAll();
            renderModalContent();
            notify(tm === 'auto' ? '自动外观' : (tm === 'light' ? '浅色模式' : '深色模式'));
        };
    });

    modalOverlay.querySelector('#stbs-master-toggle').onclick = () => {
        const s = getSettings();
        s.enabled = !s.enabled;
        saveSettings();
        syncFabVisibility();
        onRerenderAll();
        renderModalContent();
        notify(s.enabled ? '已开启' : '已停用');
    };

    modalOverlay.querySelectorAll('[data-main]').forEach((btn) => {
        btn.onclick = () => {
            const nextMain = btn.dataset.main;
            if (nextMain === 'sets' && isWorkbenchOpen()) {
                closeSettingsModal();
                openGalleryAlbum('');
                return;
            }
            if (activeMainTab === nextMain) return;
            activeMainTab = nextMain;
            renderModalContent({ resetScroll: true });
        };
    });

    modalOverlay.querySelector('#stbs-canvas-toggle').onclick = () => {
        mobileCanvasCollapsed = !mobileCanvasCollapsed;
        const canvas = modalOverlay.querySelector('#stbs-m-canvas');
        const btn = modalOverlay.querySelector('#stbs-canvas-toggle');
        canvas.classList.toggle('is-collapsed', mobileCanvasCollapsed);
        btn.textContent = mobileCanvasCollapsed ? '展开 ▾' : '收起 ▴';
    };

    modalOverlay.querySelector('#stbs-canvas-swap-pal').onclick = () => {
        aiStylePreviewPaletteIdx++;
        renderLiveCanvas();
    };
    const getDynamicDefault = () => {
        const cur = getSettings();
        return buildDynamicDefaultSample(
            cur.ruleGroups,
            cur.demoProfile?.displayName || DEMO_CHAR_NAME,
            cur.demoProfile2?.displayName || DEMO_CHAR_2_NAME,
        );
    };
    const getEffectiveSample = () => {
        const cur = getSettings();
        return (cur.previewSampleText && cur.previewSampleText.trim()) ? cur.previewSampleText : getDynamicDefault();
    };

    bindSoftConfirm(modalOverlay.querySelector('#stbs-canvas-reset-focus'), () => {
        previewFocusStyleId = '';
        previewFocusPaletteId = '';
        previewFocusMotionId = '';
        previewFocusChar = '';
        previewSlotState.nextIdx = 0;
        const cur = getSettings();
        if (cur.previewSampleText) { cur.previewSampleText = ''; saveSettings(); }
        if (editorTa && previewEditorOpen) editorTa.value = getDynamicDefault();
        renderModalContent();
        notify('已重置预览样例');
    }, { confirmText: '确认重置' });
    modalOverlay.querySelectorAll('#stbs-canvas-filter .stbs-pill').forEach((btn) => {
        btn.onclick = () => {
            previewFilter = btn.dataset.f;
            renderLiveCanvas();
        };
    });
    const expandMobileCanvasIfNeeded = () => {
        if (!mobileCanvasCollapsed) return;
        mobileCanvasCollapsed = false;
        modalOverlay?.querySelector('#stbs-m-canvas')?.classList.remove('is-collapsed');
        const tBtn = modalOverlay?.querySelector('#stbs-canvas-toggle');
        if (tBtn) tBtn.textContent = '收起 ▴';
    };
    modalOverlay.querySelector('#stbs-canvas-host-bg').onclick = () => {
        const cur = getSettings();
        cur.previewFollowHostTheme = cur.previewFollowHostTheme === false;
        saveSettings();
        invalidateHostSurfaceCache();
        expandMobileCanvasIfNeeded();
        renderLiveCanvas();
    };
    const editorBox = modalOverlay.querySelector('#stbs-canvas-editor');
    const editorTa = modalOverlay.querySelector('#stbs-canvas-ta');
    modalOverlay.querySelector('#stbs-canvas-ai-sample').onclick = async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = '生成中…';
        try {
            const { text } = await generateAiPreviewSample(getSettings().ruleGroups);
            getSettings().previewSampleText = text;
            saveSettings();
            if (previewEditorOpen) editorTa.value = text;
            renderLiveCanvas();
        } catch (err) {
            notify(`生成样例失败：${err.message}`, 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = 'AI 样例';
        }
    };
    modalOverlay.querySelector('#stbs-canvas-edit-btn').onclick = () => {
        previewEditorOpen = !previewEditorOpen;
        editorBox.style.display = previewEditorOpen ? 'flex' : 'none';
        if (previewEditorOpen) {
            editorTa.value = getEffectiveSample();
        }
    };
    editorTa.oninput = () => {
        getSettings().previewSampleText = editorTa.value;
        saveSettings();
        renderLiveCanvas();
    };
    modalOverlay.querySelector('#stbs-canvas-sample-reset').onclick = () => {
        getSettings().previewSampleText = '';
        previewSlotState.nextIdx = 0;
        saveSettings();
        editorTa.value = getDynamicDefault();
        renderLiveCanvas();
    };
    modalOverlay.querySelector('#stbs-canvas-sample-done').onclick = () => {
        previewEditorOpen = false;
        editorBox.style.display = 'none';
    };

    renderModalContent({ resetScroll: true });
}

export function closeSettingsModal() {
    closeActiveBubbleSelect();
    closeQueueDrawer();
    if (cleanupGestures) {
        cleanupGestures();
        cleanupGestures = null;
    }
    if (modalOverlay) {
        modalOverlay.remove();
        modalOverlay = null;
        document.body.style.overflow = prevBodyOverflow;
        manualStyleDraft = null;
        injectCustomStylesCss();
    }
}

/**
 * 保存 / 应用 / 导入后的统一刷新入口。
 * P0 面板为 legacy 路径：保持旧的刷新顺序（先整块重绘气泡，再渲染面板内容）。
 * 入参 domains 预留给窗口模式的局部刷新，P0 不改变旧行为。
 */
function refreshAfterChange(domains = ['all']) {
    onRerenderAll();
    renderModalContent();
    return domains;
}

function renderModalContent({ resetScroll = false, animatePreview = false, skipPreview = false } = {}) {
    if (!modalOverlay) return;
    closeActiveBubbleSelect();
    syncUITheme();
    syncFabVisibility();

    const s = getSettings();
    const curThemeMode = s.themeMode || 'auto';
    const eff = getEffectiveThemeMode();
    syncHeaderSkinAndFab();

    modalOverlay.querySelectorAll('#stbs-theme-seg button').forEach((b) => {
        b.classList.toggle('active', b.dataset.tm === curThemeMode);
    });

    const mt = modalOverlay.querySelector('#stbs-master-toggle');
    if (mt) {
        mt.classList.toggle('is-off', !s.enabled);
        mt.innerHTML = `<span class="stbs-mt-dot"></span><span>${s.enabled ? '已开启' : '已停用'}</span>`;
    }

    modalOverlay.querySelectorAll('[data-main]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.main === activeMainTab);
    });

    const mainDef = MAIN_TABS.find((t) => t.id === activeMainTab) || MAIN_TABS[0];
    const currentSub = activeSubByMain[mainDef.id] || mainDef.subs[0].id;
    activeSubByMain[mainDef.id] = currentSub;

    const segEl = modalOverlay.querySelector('#stbs-sub-seg');
    segEl.innerHTML = mainDef.subs
        .map((sub) => `<button type="button" data-sub="${sub.id}" class="${sub.id === currentSub ? 'active' : ''}">${sub.label}</button>`)
        .join('');
    segEl.querySelectorAll('button').forEach((btn) => {
        btn.onclick = () => {
            if (activeSubByMain[mainDef.id] === btn.dataset.sub) return;
            activeSubByMain[mainDef.id] = btn.dataset.sub;
            renderModalContent({ resetScroll: true });
        };
    });

    const body = modalOverlay.querySelector('#stbs-m-body');
    const prevScroll = resetScroll ? 0 : body.scrollTop;
    body.innerHTML = '';

    if (activeMainTab === 'visual') {
        if (currentSub === 'base') renderVisualBaseSub(body);
        else if (currentSub === 'motion') renderVisualMotionSub(body);
        else if (currentSub === 'styles') renderVisualStylesSub(body, {
            effMode: getEffectiveThemeMode(),
            previewFocusStyleId,
            previewFocusPaletteId,
            setPreviewFocusStyleId: (v) => { previewFocusStyleId = v; },
            setManualStyleDraft: (v) => { manualStyleDraft = v; },
            applyPreviewOverrides,
            renderLiveCanvas,
            renderModalContent,
            onRerenderAll,
            openInlineAiStyle: (slot) => renderInlineAiStyleCard(slot, {
                createAiStatusBanner,
                onSwapPalette: () => { aiStylePreviewPaletteIdx++; renderLiveCanvas(); },
                onPreviewChanged: () => renderLiveCanvas(),
                onSaved: () => refreshAfterChange(['styles', 'palettes']),
                onClose: () => { slot.innerHTML = ''; slot.dataset.mode = ''; renderLiveCanvas(); },
                notify,
            }),
            downloadJson,
            notify,
        });
        else if (currentSub === 'palettes') renderVisualPalettesSub(body);
    } else if (activeMainTab === 'rules') {
        const ruleDeps = {
            triggerRuleReparse,
            renderLiveCanvas,
            renderModalContent,
            onRerenderAll,
            notify,
            navigateTo,
            createAiStatusBanner,
            openInlineAiFormat: (slot, extra = {}) => renderInlineAiFormatCard(slot, {
                effMode: getEffectiveThemeMode(),
                createAiStatusBanner,
                onApplied: () => refreshAfterChange(['rules']),
                onApplyPrompt: extra.onApplyPrompt,
                onClose: () => { slot.innerHTML = ''; },
                notify,
            }),
            openStitchPromptEditor: () => {
                selectPromptTask('promptStitch');
                navigateTo('ai', 'prompts');
            },
            openCanvasSampleEditor: () => {
                previewFocusChar = '';
                previewFocusStyleId = '';
                previewFocusPaletteId = '';
                previewFocusMotionId = '';
                previewEditorOpen = true;
                if (mobileCanvasCollapsed) {
                    mobileCanvasCollapsed = false;
                    modalOverlay?.querySelector('#stbs-m-canvas')?.classList.remove('is-collapsed');
                    const tBtn = modalOverlay?.querySelector('#stbs-canvas-toggle');
                    if (tBtn) tBtn.textContent = '收起 ▴';
                }
                const box = modalOverlay?.querySelector('#stbs-canvas-editor');
                const ta = modalOverlay?.querySelector('#stbs-canvas-ta');
                if (box && ta) {
                    const cur = getSettings();
                    box.style.display = 'flex';
                    ta.value = (cur.previewSampleText && cur.previewSampleText.trim())
                        ? cur.previewSampleText
                        : buildDynamicDefaultSample(cur.ruleGroups, cur.demoProfile?.displayName || DEMO_CHAR_NAME, cur.demoProfile2?.displayName || DEMO_CHAR_2_NAME);
                    ta.focus();
                }
                renderLiveCanvas();
            },
        };
        if (currentSub === 'prompt') renderRulesPromptSub(body, ruleDeps);
        else renderRulesUnifiedSub(body, ruleDeps);
    } else if (activeMainTab === 'chars') {
        if (currentSub === 'mood') {
            renderCharsMoodPanel(body, { mode: eff, notify, onRerenderAll, renderModalContent });
        } else {
            const charProps = {
                mode: eff,
                previewFocusChar,
                setPreviewChar: (target) => {
                    const cur = getSettings();
                    const pickedName = (typeof target === 'object' && target)
                        ? String(target.name || '').trim()
                        : (target === DEMO_CHAR_KEY ? (cur.demoProfile?.displayName || DEMO_CHAR_NAME) : (target === DEMO_CHAR_2_KEY ? (cur.demoProfile2?.displayName || DEMO_CHAR_2_NAME) : String(target || '').trim()));
                    previewFocusChar = (typeof target === 'object' && target?.key) ? target.key : pickedName;
                    if (pickedName) {
                        const baseSample = (cur.previewSampleText && cur.previewSampleText.trim())
                            ? cur.previewSampleText
                            : buildDynamicDefaultSample(cur.ruleGroups, cur.demoProfile?.displayName || DEMO_CHAR_NAME, cur.demoProfile2?.displayName || DEMO_CHAR_2_NAME);
                        const rep = replaceActorInSampleText(baseSample, pickedName, cur.ruleGroups, previewSlotState);
                        if (rep.changed) {
                            cur.previewSampleText = rep.text;
                            saveSettings();
                            const ta = modalOverlay?.querySelector('#stbs-canvas-ta');
                            if (ta && previewEditorOpen) ta.value = rep.text;
                        }
                    }
                    previewFocusStyleId = '';
                    previewFocusPaletteId = '';
                    previewFocusMotionId = '';
                    renderModalContent();
                },
                notify,
                onRerenderAll,
                renderModalContent,
                onOpenQueueTab: () => openQueueDrawer({ notify }),
                onOpenSetsTab: (nm) => {
                    activeMainTab = 'sets';
                    activeSubByMain.sets = 'list';
                    openAvatarSetsTab({ focus: nm });
                    renderModalContent({ resetScroll: true });
                },
            };
            if (currentSub === 'users') renderUsersUnifiedSub(body, charProps);
            else renderCharsUnifiedSub(body, charProps);
        }
    } else if (activeMainTab === 'sets') {
        renderAvatarSetsSub(body, { notify, onRerenderAll, renderModalContent, mode: eff });
    } else if (activeMainTab === 'ai') {
        if (currentSub === 'model') renderAiModelPanel(body, { notify, renderModalContent, profileId: getEditingAiProfileId() });
        else if (currentSub === 'image') renderAiImageEngineSub(body, { notify, renderModalContent, profileId: getEditingImageProfileId() });
        else if (currentSub === 'tts') renderTtsSettingsCard(body, { rerenderAll: onRerenderAll, notify });
        else if (currentSub === 'prompts') renderAiPromptsSub(body, { notify, renderModalContent });
    }

    enhanceBubbleSelects(body);
    body.scrollTop = prevScroll;
    const hideCanvas = activeMainTab === 'ai' || activeMainTab === 'sets';
    const wsEl = modalOverlay.querySelector('.stbs-m-workspace');
    if (wsEl) wsEl.classList.toggle('is-full-width', hideCanvas);
    if (!skipPreview && !hideCanvas) {
        renderLiveCanvas({ animate: animatePreview });
    }
}

/* ==========================================================================
 * 5. 右侧实时预览
 * ========================================================================== */
function applyPreviewOverrides(el, { styleId = '', palette = null, motionId = '', effMode = 'dark' }) {
    if (styleId) {
        el.className = el.className.replace(/stbs-style-[^\s]+/, `stbs-style-${styleId}`);
    }
    if (motionId) {
        el.className = el.className.replace(/stbs-m-[^\s]+/, `stbs-m-${motionId}`);
    }
    if (palette) {
        const c = palette[effMode] || palette.dark;
        if (c) {
            el.style.setProperty('--stbs-bg', c.bg);
            el.style.setProperty('--stbs-bg2', c.bg2 || c.bg);
            el.style.setProperty('--stbs-text', c.text);
            el.style.setProperty('--stbs-border', c.border);
            el.style.setProperty('--stbs-accent', c.accent);
            el.style.setProperty('--stbs-av-bg', c.avatarBg);
            el.style.setProperty('--stbs-av-text', c.avatarText || '#1e1e2e');
        }
    }
}

function renderLiveCanvas({ animate = false } = {}) {
    if (!modalOverlay) return;
    const body = modalOverlay.querySelector('#stbs-canvas-body');
    const titleEl = modalOverlay.querySelector('#stbs-canvas-title');
    const swapBtn = modalOverlay.querySelector('#stbs-canvas-swap-pal');
    const resetBtn = modalOverlay.querySelector('#stbs-canvas-reset-focus');
    if (!body) return;
    body.classList.toggle('stbs-canvas-static', !animate && !previewStreamDemo);

    modalOverlay.querySelectorAll('#stbs-canvas-filter .stbs-pill').forEach((b) => {
        b.classList.toggle('active', b.dataset.f === previewFilter);
    });

    const s = getSettings();
    const effMode = getEffectiveThemeMode();
    const allPalettes = getAllPalettes();
    const allStyles = getAllStyles();
    const allMotions = getAllMotions();
    const demoDisplay = s.demoProfile?.displayName || DEMO_CHAR_NAME;

    const hostInfo = syncPreviewCanvasHostTheme(body, {
        followHost: s.previewFollowHostTheme !== false,
        effMode,
        hostBtn: modalOverlay.querySelector('#stbs-canvas-host-bg'),
    });
    // 跟随酒馆底色时，预览气泡明暗严格对齐画布实际底色亮度，杜绝深底配浅泡或浅底配暗泡
    const canvasMode = hostInfo.applied ? hostInfo.mode : effMode;

    const inlineAiStyle = getAiStyleDraft();
    const activeDraft = (activeMainTab === 'visual' && activeSubByMain.visual === 'styles')
        ? (inlineAiStyle || manualStyleDraft)
        : null;

    body.innerHTML = '';

    if (activeDraft) {
        injectCustomStylesCss(activeDraft);
        const pal = allPalettes[aiStylePreviewPaletteIdx % Math.max(1, allPalettes.length)];
        titleEl.textContent = `预览 · ${activeDraft.name}`;
        swapBtn.style.display = 'inline-flex';
        resetBtn.style.display = 'none';
        const tip = document.createElement('div');
        tip.className = 'stbs-canvas-narr stbs-narration';
        tip.textContent = `配色：${pal?.name || '默认'}`;
        body.appendChild(tip);
        const items = [
            { type: 'dialogue', mood: '温柔', text: '雨还没停，进来坐会儿再走吧。' },
            { type: 'thought', mood: '警觉', text: '门外的脚步声停在第三级台阶，不是熟客。' },
        ];
        items.forEach((it) => {
            if (previewFilter !== 'all' && it.type !== previewFilter) return;
            const el = buildBubbleElement({
                type: it.type, rawName: demoDisplay, overrideKey: DEMO_CHAR_KEY,
                rawMood: it.mood, bodyText: it.text, themeMode: canvasMode, isPreview: true,
            });
            applyPreviewOverrides(el, { styleId: '__preview__', palette: pal, effMode: canvasMode });
            body.appendChild(el);
        });
        return;
    }

    injectCustomStylesCss();
    swapBtn.style.display = 'none';

    const hasCustomSample = Boolean(s.previewSampleText && s.previewSampleText.trim());
    const focusPal = previewFocusPaletteId ? allPalettes.find((p) => p.id === previewFocusPaletteId) : null;
    const focusStyle = previewFocusStyleId ? allStyles.find((st) => st.id === previewFocusStyleId) : null;
    const focusMotion = previewFocusMotionId ? allMotions.find((mt) => mt.id === previewFocusMotionId) : null;
    const hasFocus = Boolean(focusPal || focusStyle || focusMotion || hasCustomSample);
    resetBtn.style.display = hasFocus ? 'inline-flex' : 'none';
    resetBtn.textContent = hasCustomSample ? '重置样例' : '重置';

    const tags = [
        focusStyle ? focusStyle.name : '',
        focusPal ? focusPal.name : '',
        focusMotion ? focusMotion.name : '',
    ].filter(Boolean);
    titleEl.textContent = tags.length > 0
        ? `预览 · ${tags.join(' / ')}`
        : (s.enabled ? `预览 · ${canvasMode === 'dark' ? '深色' : '浅色'}` : '预览（已停用）');

    // 单源真相：直接拿当前样例文本喂给真实规则解析器与真实角色/用户配置，零暗箱替换
    const demo2Display = s.demoProfile2?.displayName || DEMO_CHAR_2_NAME;
    const rawSample = hasCustomSample
        ? s.previewSampleText
        : buildDynamicDefaultSample(s.ruleGroups, demoDisplay, demo2Display);
    const parsed = testParseText(rawSample, s.ruleGroups);
    const previewAlignTracker = createAlignTracker({ isPreview: true });
    const lastDlgIdx = parsed.reduce((acc, it, idx) => (it.kind === 'bubble' && it.type === 'dialogue' ? idx : acc), -1);
    const lastThtIdx = parsed.reduce((acc, it, idx) => (it.kind === 'bubble' && it.type === 'thought' ? idx : acc), -1);
    parsed.forEach((item, idx) => {
        if (item.kind === 'narration') {
            if (previewFilter !== 'all') return;
            const p = document.createElement('div');
            p.className = 'stbs-canvas-narr stbs-narration';
            p.textContent = item.body;
            body.appendChild(p);
            return;
        }
        if (previewFilter !== 'all' && item.type !== previewFilter) return;
        const isDemoStream = previewStreamDemo && (idx === lastDlgIdx || idx === lastThtIdx);
        const el = buildBubbleElement({
            type: item.type,
            rawName: item.name || '',
            rawMood: item.mood,
            bodyText: item.body,
            streaming: isDemoStream,
            themeMode: canvasMode,
            alignTracker: previewAlignTracker,
            isPreview: true,
        });
        applyPreviewOverrides(el, {
            styleId: previewFocusStyleId,
            palette: focusPal,
            motionId: previewFocusMotionId,
            effMode: canvasMode,
        });
        body.appendChild(el);
    });
}

function createAiStatusBanner(task = '') {
    const summary = getAiConfigSummary(task);
    const div = document.createElement('div');
    div.className = 'stbs-ai-banner';
    div.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:2px; min-width:0;">
            <span>
                <span class="${summary.ready ? 'stbs-status-ok' : 'stbs-status-err'}">${summary.ready ? '● 已配置' : '● 未配置'}</span>
                · <b>${escapeHtml(summary.label)}</b>
            </span>
            <span class="stbs-muted" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(summary.detail)}</span>
        </div>
        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-go-model-hub">模型配置</button>
    `;
    div.querySelector('#stbs-go-model-hub').onclick = () => navigateTo('ai', 'model');
    return div;
}

/* ==========================================================================
 * 6. 外观（base / motion / styles / palettes）
 * ========================================================================== */
function renderVisualBaseSub(body) {
    const s = getSettings();
    const effMode = getEffectiveThemeMode();
    const styles = getAllStyles();

    const llBridge = typeof window !== 'undefined' ? window.STLifeLinkBridge : null;
    const llConnected = Boolean(llBridge?.ready);
    const linkBadge = llConnected
        ? `<span class="stbs-link-pill is-on" title="LifeLink v${escapeHtml(llBridge.version || '')}"><i class="stbs-link-dot"></i>LifeLink</span>`
        : '<span class="stbs-link-pill" title="未检测到 LifeLink"><i class="stbs-link-dot"></i>独立模式</span>';

    const baseCard = document.createElement('div');
    baseCard.className = 'stbs-card';
    baseCard.innerHTML = `
        <div class="stbs-card-title">
            <span style="display:inline-flex; align-items:center; gap:8px;">通用设置 ${linkBadge}</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-cfg-import">导入配置</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-cfg-export">导出配置</button>
            </div>
        </div>
        <div class="stbs-base-switches">
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-enabled" ${s.enabled ? 'checked' : ''} /> 启用气泡渲染</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-user-right" ${s.alignUserRight ? 'checked' : ''} /> 用户消息靠右</label>
        </div>
    `;
    renderThoughtAvatarPicker(baseCard, {
        settings: s,
        effMode,
        onSelect: (val) => {
            if ((getSettings().thoughtAvatarStyle || 'quiet') === val) return;
            getSettings().thoughtAvatarStyle = val;
            saveSettings(); onRerenderAll(); renderModalContent();
        },
    });
    body.appendChild(baseCard);

    baseCard.querySelector('#stbs-opt-enabled').onchange = (e) => {
        getSettings().enabled = e.target.checked;
        saveSettings(); syncFabVisibility(); onRerenderAll(); renderModalContent();
    };
    baseCard.querySelector('#stbs-opt-user-right').onchange = (e) => {
        getSettings().alignUserRight = e.target.checked;
        saveSettings(); onRerenderAll(); renderModalContent();
    };
    baseCard.querySelector('#stbs-cfg-export').onclick = () => {
        downloadJson('BubbleSkin-config.json', exportSettingsBundle());
        notify('已导出配置');
    };
    bindSoftConfirm(baseCard.querySelector('#stbs-cfg-import'), () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.json,application/json';
        inp.onchange = async () => {
            const f = inp.files?.[0];
            if (!f) return;
            try {
                importSettingsBundle(JSON.parse(await f.text()));
                emitBridgeEvent('settings_imported', {});
                syncFabVisibility(); onRerenderAll(); renderModalContent();
                notify('配置已导入（原配置已自动备份）', 'success');
            } catch (err) {
                notify(`导入失败：${err.message}`, 'error');
            }
        };
        inp.click();
    }, { confirmText: '覆盖导入？' });

    const layoutCard = document.createElement('div');
    layoutCard.className = 'stbs-card';
    layoutCard.innerHTML = `
        <div class="stbs-card-title"><span>排版与显示</span></div>
        <div class="stbs-kv-list">
            <div class="stbs-kv-row">
                <span class="stbs-kv-lb">气泡密度</span>
                <div class="stbs-kv-ctrl">
                    <div class="stbs-seg-groove">
                        ${[['compact', '紧凑'], ['normal', '标准'], ['relaxed', '宽松']].map(([k, lb]) => `<button type="button" class="stbs-dens-pill ${(s.density || 'normal') === k ? 'active' : ''}" data-d="${k}">${lb}</button>`).join('')}
                    </div>
                </div>
            </div>
            <div id="stbs-layout-typo-slot"></div>
            <div class="stbs-kv-row">
                <span class="stbs-kv-lb">头像来源</span>
                <div class="stbs-kv-ctrl">
                    <div class="stbs-seg-groove">
                        <button type="button" class="stbs-avm-pill ${(s.avatarMode || 'auto_card') === 'auto_card' ? 'active' : ''}" data-v="auto_card">优先角色图</button>
                        <button type="button" class="stbs-avm-pill ${s.avatarMode === 'glyph' ? 'active' : ''}" data-v="glyph">仅文字</button>
                    </div>
                </div>
            </div>
        </div>
        <div id="stbs-layout-vpick-slot" class="stbs-kv-sep" style="display:flex; flex-direction:column; gap:10px;"></div>
        <div class="stbs-grid-2 stbs-kv-sep">
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-show-av" ${s.showAvatar !== false ? 'checked' : ''} /> 显示头像</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-show-heart" ${s.showGenderBadge !== false ? 'checked' : ''} /> 显示性别角标</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-show-mood" ${s.showMoodBadge !== false ? 'checked' : ''} /> 显示心情色标</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-inline" ${s.inlineExtract !== false ? 'checked' : ''} /> 提取行内混排对白</label>
        </div>
    `;
    renderTypographyPickers(layoutCard.querySelector('#stbs-layout-typo-slot'), {
        settings: s,
        onChange: () => { saveSettings(); onRerenderAll(); renderModalContent(); },
    });
    const vpickSlot = layoutCard.querySelector('#stbs-layout-vpick-slot');
    renderAlignModePicker(vpickSlot, {
        settings: s,
        onSelect: (val) => {
            if ((getSettings().bubbleAlignMode || 'left') === val) return;
            getSettings().bubbleAlignMode = val;
            saveSettings(); onRerenderAll(); renderModalContent();
        },
    });
    renderMoodDisplayPicker(vpickSlot, {
        settings: s,
        effMode,
        onSelect: (val) => {
            if ((getSettings().moodDisplayMode || 'both') === val) return;
            getSettings().moodDisplayMode = val;
            saveSettings(); onRerenderAll(); renderModalContent();
        },
    });
    renderNarrationStylePicker(vpickSlot, {
        settings: s,
        onSelect: (val) => {
            if ((getSettings().narrationStyle || 'none') === val) return;
            getSettings().narrationStyle = val;
            saveSettings(); onRerenderAll(); renderModalContent();
        },
    });
    renderStreamingStatusControl(vpickSlot, {
        settings: s,
        isPreviewing: previewStreamDemo,
        onChange: (rerenderPanel) => {
            saveSettings();
            if (rerenderPanel) renderModalContent();
            else renderLiveCanvas();
        },
        onTogglePreview: () => {
            if (previewStreamDemoTimer) { clearTimeout(previewStreamDemoTimer); previewStreamDemoTimer = null; }
            previewStreamDemo = !previewStreamDemo;
            if (previewStreamDemo) {
                previewStreamDemoTimer = setTimeout(() => {
                    previewStreamDemo = false;
                    previewStreamDemoTimer = null;
                    renderModalContent();
                }, 6000);
            }
            renderModalContent();
        },
    });
    body.appendChild(layoutCard);

    layoutCard.querySelectorAll('.stbs-dens-pill').forEach((btn) => {
        btn.onclick = () => { getSettings().density = btn.dataset.d; saveSettings(); onRerenderAll(); renderModalContent(); };
    });
    layoutCard.querySelectorAll('.stbs-avm-pill').forEach((btn) => {
        btn.onclick = () => { getSettings().avatarMode = btn.dataset.v; saveSettings(); onRerenderAll(); renderModalContent(); };
    });
    layoutCard.querySelector('#stbs-opt-show-av').onchange = (e) => { getSettings().showAvatar = e.target.checked; saveSettings(); onRerenderAll(); };
    layoutCard.querySelector('#stbs-opt-show-heart').onchange = (e) => { getSettings().showGenderBadge = e.target.checked; saveSettings(); onRerenderAll(); };
    layoutCard.querySelector('#stbs-opt-show-mood').onchange = (e) => { getSettings().showMoodBadge = e.target.checked; saveSettings(); onRerenderAll(); };
    layoutCard.querySelector('#stbs-opt-inline').onchange = (e) => { getSettings().inlineExtract = e.target.checked; triggerRuleReparse(); renderLiveCanvas(); };

    const curLimit = Number(s.renderLimit);
    const limitVal = Number.isFinite(curLimit) && curLimit >= 0 ? curLimit : 4;
    const perfCard = document.createElement('div');
    perfCard.className = 'stbs-card';
    perfCard.innerHTML = `
        <div class="stbs-card-title">
            <span>渲染性能</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-open-avlib">头像库</button>
        </div>
        <div class="stbs-row">
            <span style="font-size:12px; color:var(--stbs-ui-muted);">完整渲染最近楼层</span>
            <div class="stbs-pills">
                ${[2, 4, 8, 16, 0].map((n) => `<button type="button" class="stbs-pill stbs-lim-pill ${limitVal === n ? 'active' : ''}" data-n="${n}">${n === 0 ? '不限' : `${n} 层`}</button>`).join('')}
                <input type="number" min="0" max="500" class="stbs-input" id="stbs-opt-limit-num" value="${limitVal}" style="width:66px; padding:4px 6px; text-align:center;" title="0 表示不限" />
            </div>
        </div>
        <div class="stbs-row" style="display:${limitVal === 0 ? 'none' : 'flex'};">
            <span style="font-size:12px; color:var(--stbs-ui-muted);">更早楼层处理</span>
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-older-pill ${s.olderFloorMode !== 'none' ? 'active' : ''}" data-m="lite">轻渲染</button>
                <button type="button" class="stbs-pill stbs-older-pill ${s.olderFloorMode === 'none' ? 'active' : ''}" data-m="none">不渲染</button>
            </div>
        </div>
    `;
    body.appendChild(perfCard);

    perfCard.querySelector('#stbs-open-avlib').onclick = () => {
        openAvatarLibraryDialog({ notify });
    };
    const setLimit = (n) => {
        const v = Math.max(0, Math.min(500, Math.floor(Number(n) || 0)));
        getSettings().renderLimit = v;
        saveSettings(); onRerenderAll(); renderModalContent();
    };
    perfCard.querySelectorAll('.stbs-lim-pill').forEach((btn) => {
        btn.onclick = () => setLimit(btn.dataset.n);
    });
    perfCard.querySelector('#stbs-opt-limit-num').onchange = (e) => setLimit(e.target.value);
    perfCard.querySelectorAll('.stbs-older-pill').forEach((btn) => {
        btn.onclick = () => {
            getSettings().olderFloorMode = btn.dataset.m;
            saveSettings(); onRerenderAll(); renderModalContent();
        };
    });

    const sceneCard = document.createElement('div');
    sceneCard.className = 'stbs-card';
    sceneCard.innerHTML = `
        <div class="stbs-card-title">
            <span>主题预设</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-global-reroll-top">重新随机</button>
        </div>
    `;
    renderScenePresetPicker(sceneCard, {
        settings: s,
        effMode,
        onSelect: (sc) => {
            const cur = getSettings();
            cur.activeScenePreset = sc.id;
            if (!sc.enableStyles) cur.disabledStyles = [];
            else {
                const allow = new Set(sc.enableStyles);
                cur.disabledStyles = styles.map((x) => x.id).filter((id) => !allow.has(id));
            }
            cur.motion.dialogueMode = 'global';
            cur.motion.thoughtMode = 'global';
            cur.motion.dialogueMotion = sc.dlgMotion;
            cur.motion.thoughtMotion = sc.thtMotion;
            previewFocusStyleId = sc.sampleStyle || '';
            previewFocusMotionId = '';
            saveSettings(); syncMotionRootClasses(); onRerenderAll(); renderModalContent();
            notify(`已应用预设：${sc.name}`);
        },
    });
    body.appendChild(sceneCard);
    sceneCard.querySelector('#stbs-global-reroll-top').onclick = () => {
        getSettings().globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('已重新分配外观');
    };
}

function renderVisualMotionSub(body) {
    const m = getSettings().motion;
    const motions = getAllMotions();
    const motionOptHtml = (selected) => motions.map((mt) =>
        `<option value="${escapeHtml(mt.id)}" ${selected === mt.id ? 'selected' : ''}>${escapeHtml(mt.name)}</option>`,
    ).join('');

    const motionCard = document.createElement('div');
    motionCard.className = 'stbs-card';
    motionCard.innerHTML = `
        <div class="stbs-card-title">
            <span>动效设置</span>
            <select class="stbs-select" id="stbs-m-intensity" style="width:auto; min-width:110px;">
                <option value="soft" ${m.intensity === 'soft' ? 'selected' : ''}>强度：轻柔</option>
                <option value="normal" ${m.intensity === 'normal' ? 'selected' : ''}>强度：标准</option>
                <option value="vivid" ${m.intensity === 'vivid' ? 'selected' : ''}>强度：明显</option>
            </select>
        </div>
        <div class="stbs-grid-2">
            <div class="stbs-rule-item">
                <label class="stbs-switch" style="font-weight:700;">
                    <input type="checkbox" id="stbs-m-dlg-on" ${m.dialogueEnabled ? 'checked' : ''} /> 对白动效
                </label>
                <select class="stbs-select" id="stbs-m-dlg-mode">
                    <option value="global" ${m.dialogueMode === 'global' ? 'selected' : ''}>全部统一</option>
                    <option value="per_character" ${m.dialogueMode === 'per_character' ? 'selected' : ''}>按角色区分</option>
                </select>
                <select class="stbs-select" id="stbs-m-dlg-pick" style="display:${m.dialogueMode === 'global' ? 'block' : 'none'};">
                    ${motionOptHtml(m.dialogueMotion)}
                </select>
            </div>
            <div class="stbs-rule-item">
                <label class="stbs-switch" style="font-weight:700;">
                    <input type="checkbox" id="stbs-m-tht-on" ${m.thoughtEnabled ? 'checked' : ''} /> 心声动效
                </label>
                <select class="stbs-select" id="stbs-m-tht-mode">
                    <option value="global" ${m.thoughtMode === 'global' ? 'selected' : ''}>全部统一</option>
                    <option value="per_character" ${m.thoughtMode === 'per_character' ? 'selected' : ''}>按角色区分</option>
                </select>
                <select class="stbs-select" id="stbs-m-tht-pick" style="display:${m.thoughtMode === 'global' ? 'block' : 'none'};">
                    ${motionOptHtml(m.thoughtMotion)}
                </select>
            </div>
        </div>
    `;
    body.appendChild(motionCard);

    const onMotionChanged = () => {
        saveSettings(); syncMotionRootClasses(); onRerenderAll(); renderModalContent();
    };
    motionCard.querySelector('#stbs-m-intensity').onchange = (e) => { getSettings().motion.intensity = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-dlg-on').onchange = (e) => { getSettings().motion.dialogueEnabled = e.target.checked; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-tht-on').onchange = (e) => { getSettings().motion.thoughtEnabled = e.target.checked; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-dlg-mode').onchange = (e) => { getSettings().motion.dialogueMode = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-tht-mode').onchange = (e) => { getSettings().motion.thoughtMode = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-dlg-pick').onchange = (e) => { getSettings().motion.dialogueMotion = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-tht-pick').onchange = (e) => { getSettings().motion.thoughtMotion = e.target.value; onMotionChanged(); };

    const guideCard = document.createElement('div');
    guideCard.className = 'stbs-card';
    guideCard.innerHTML = `
        <div class="stbs-card-title"><span>动效一览（点击预览）</span></div>
        <div class="stbs-grid-2">
            ${motions.map((mt) => `
                <div class="stbs-palette-item is-clickable ${previewFocusMotionId === mt.id ? 'is-previewing' : ''}" data-mid="${escapeHtml(mt.id)}" data-grp="${mt.group}">
                    <div class="stbs-row">
                        <b>${escapeHtml(mt.name)}</b>
                        <span class="stbs-muted">${mt.group === 'thought' ? '心声' : '对白'}</span>
                    </div>
                    <div class="stbs-muted">${escapeHtml(mt.desc || '')}</div>
                </div>
            `).join('')}
        </div>
    `;
    body.appendChild(guideCard);
    guideCard.querySelectorAll('[data-mid]').forEach((item) => {
        item.onclick = () => {
            const id = item.dataset.mid;
            previewFocusMotionId = previewFocusMotionId === id ? '' : id;
            if (previewFocusMotionId && item.dataset.grp === 'thought' && previewFilter === 'dialogue') {
                previewFilter = 'all';
            }
            renderModalContent({ animatePreview: Boolean(previewFocusMotionId) });
        };
    });
}

function renderVisualPalettesSub(body, deps = {}) {
    const s = getSettings();
    const palettes = getAllPalettes();
    const effMode = getEffectiveThemeMode();

    const palCard = document.createElement('div');
    palCard.className = 'stbs-card';
    palCard.innerHTML = `
        <div class="stbs-card-title">
            <span>角色配色（${palettes.length}）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-go-ai-pal">AI 生成</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-open-pal-hub">配色库</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pal-import">导入</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pal-export">导出</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pal-reset">重置</button>
            </div>
        </div>
        <div id="stbs-pal-hub-slot"></div>
        <div class="stbs-filter-bar">
            <input class="stbs-input" id="stbs-pal-search" placeholder="搜索配色" value="${escapeHtml(paletteSearch)}" style="flex:1; min-width:120px;" />
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-pf-btn ${paletteFilter === 'all' ? 'active' : ''}" data-pf="all">全部</button>
                <button type="button" class="stbs-pill stbs-pf-btn ${paletteFilter === 'enabled' ? 'active' : ''}" data-pf="enabled">已启用</button>
                <button type="button" class="stbs-pill stbs-pf-btn ${paletteFilter === 'custom' ? 'active' : ''}" data-pf="custom">自定义</button>
            </div>
        </div>
        <div id="stbs-pal-warn"></div>
        <div class="stbs-grid-2" id="stbs-pal-list"></div>
    `;
    body.appendChild(palCard);

    palCard.querySelector('#stbs-go-ai-pal').onclick = () => {
        if (typeof deps.openAiPalette === 'function') {
            deps.openAiPalette();
            return;
        }
        const slot = palCard.querySelector('#stbs-pal-hub-slot');
        if (slot.dataset.mode === 'ai' && slot.innerHTML) { slot.innerHTML = ''; slot.dataset.mode = ''; return; }
        slot.dataset.mode = 'ai';
        renderInlineAiPaletteCard(slot, {
            effMode,
            createAiStatusBanner,
            onImported: () => refreshAfterChange(['palettes', 'styles']),
            onClose: () => { slot.innerHTML = ''; slot.dataset.mode = ''; },
            notify,
        });
    };
    palCard.querySelector('#stbs-open-pal-hub').onclick = () => {
        const slot = palCard.querySelector('#stbs-pal-hub-slot');
        if (slot.dataset.mode === 'hub' && slot.innerHTML) { slot.innerHTML = ''; slot.dataset.mode = ''; return; }
        slot.dataset.mode = 'hub';
        renderRemotePaletteBrowser(slot, effMode, { notify, onRerenderAll, renderModalContent });
    };

    const listEl = palCard.querySelector('#stbs-pal-list');
    const paintPalList = () => {
        const q = paletteSearch.trim().toLowerCase();
        const filtered = palettes.filter((p) => {
            if (paletteFilter === 'enabled' && !p.enabled) return false;
            if (paletteFilter === 'custom' && p.isBuiltin) return false;
            if (q && !`${p.name} ${p.id}`.toLowerCase().includes(q)) return false;
            return true;
        });
        listEl.innerHTML = '';
        if (filtered.length === 0) {
            listEl.innerHTML = '<div class="stbs-muted">无匹配配色</div>';
            return;
        }
        filtered.forEach((p) => {
            const c = p[effMode] || p.dark;
            const item = document.createElement('div');
            item.className = `stbs-palette-item is-clickable ${p.enabled ? '' : 'disabled'} ${previewFocusPaletteId === p.id ? 'is-previewing' : ''}`;
            item.innerHTML = `
                <div class="stbs-row">
                    <span style="font-weight:700;">${escapeHtml(p.name)}</span>
                    <div style="display:flex; gap:5px; align-items:center;">
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-pal-edit">编辑</button>
                        ${!p.isBuiltin ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-pal-del">删除</button>' : ''}
                        <input type="checkbox" class="stbs-pal-toggle" ${p.enabled ? 'checked' : ''} aria-label="启用" />
                    </div>
                </div>
                <div class="stbs-swatches">
                    <span class="stbs-swatch" style="background:${escapeHtml(c.bg)}" title="${escapeHtml(c.bg)}"></span>
                    <span class="stbs-swatch" style="background:${escapeHtml(c.text)}" title="${escapeHtml(c.text)}"></span>
                    <span class="stbs-swatch" style="background:${escapeHtml(c.border)}" title="${escapeHtml(c.border)}"></span>
                    <span class="stbs-swatch" style="background:${escapeHtml(c.accent)}" title="${escapeHtml(c.accent)}"></span>
                    <span class="stbs-swatch" style="background:${escapeHtml(c.avatarBg)}" title="${escapeHtml(c.avatarBg)}"></span>
                </div>
            `;
            item.onclick = (e) => {
                if (e.target.closest('input, button')) return;
                previewFocusPaletteId = previewFocusPaletteId === p.id ? '' : p.id;
                paintPalList();
                renderLiveCanvas();
            };
            item.querySelector('.stbs-pal-toggle').onchange = (ev) => {
                const cur = getSettings();
                const set = new Set(cur.disabledPalettes || []);
                if (ev.target.checked) set.delete(p.id); else set.add(p.id);
                cur.disabledPalettes = Array.from(set);
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            item.querySelector('.stbs-pal-edit').onclick = () => openPaletteEditor(p, effMode);
            const delBtn = item.querySelector('.stbs-pal-del');
            if (delBtn) {
                bindSoftConfirm(delBtn, () => {
                    const cur = getSettings();
                    cur.customPalettes = (cur.customPalettes || []).filter((x) => x.id !== p.id);
                    if (previewFocusPaletteId === p.id) previewFocusPaletteId = '';
                    saveSettings(); onRerenderAll(); renderModalContent();
                });
            }
            listEl.appendChild(item);
        });
    };
    paintPalList();
    palCard.querySelector('#stbs-pal-search').oninput = (e) => { paletteSearch = e.target.value; paintPalList(); };
    palCard.querySelectorAll('.stbs-pf-btn').forEach((btn) => {
        btn.onclick = () => {
            paletteFilter = btn.dataset.pf;
            palCard.querySelectorAll('.stbs-pf-btn').forEach((b) => b.classList.toggle('active', b === btn));
            paintPalList();
        };
    });

    palCard.querySelector('#stbs-pal-export').onclick = () => {
        downloadJson('BubbleSkin-palettes.json', exportPalettePackJson());
        notify('已导出配色');
    };
    palCard.querySelector('#stbs-pal-reset').onclick = () => {
        const cur = getSettings();
        cur.editedBuiltinPalettes = {};
        cur.disabledPalettes = [];
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('已恢复默认配色');
    };
    palCard.querySelector('#stbs-pal-import').onclick = () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.json,application/json';
        inp.onchange = async () => {
            const f = inp.files?.[0];
            if (!f) return;
            try {
                const raw = JSON.parse(await f.text());
                const arr = Array.isArray(raw) ? raw : (Array.isArray(raw.characterPalettes) ? raw.characterPalettes : [raw]);
                const warnings = [];
                let imported = 0;
                const cur = getSettings();
                const existingCustom = cur.customPalettes || [];
                for (const item of arr) {
                    const check = validatePalette(item);
                    if (!check.valid) {
                        warnings.push(`${item?.name || item?.id || '条目'} 无效：${check.errors.join('；')}`);
                        continue;
                    }
                    warnings.push(...check.warnings);
                    const normPal = normalizeImportedPalette(item);
                    const idx = existingCustom.findIndex((x) => x.id === normPal.id);
                    if (idx >= 0) existingCustom[idx] = normPal; else existingCustom.push(normPal);
                    imported++;
                }
                cur.customPalettes = existingCustom;
                saveSettings(); onRerenderAll(); renderModalContent();
                if (warnings.length > 0) {
                    const warnBox = modalOverlay?.querySelector('#stbs-pal-warn')
                        || document.querySelector('.stbs-win[data-app="palettes"] #stbs-pal-warn');
                    if (warnBox) {
                        warnBox.innerHTML = `<div class="stbs-warn-box"><b>已导入 ${imported} 套配色（${warnings.length} 项对比度提示）</b><br>${warnings.map(escapeHtml).join('<br>')}</div>`;
                    }
                    notify(`已导入 ${imported} 套配色`, 'warning');
                } else {
                    notify(`已导入 ${imported} 套配色`, 'success');
                }
            } catch (err) {
                notify(`解析失败：${err.message}`, 'error');
            }
        };
        inp.click();
    };
}

function openPaletteEditor(palette, mode) {
    const c = palette[mode] || palette.dark;
    const editor = document.createElement('div');
    editor.className = 'stbs-card';
    editor.style.borderColor = '#8b5cf6';
    editor.innerHTML = `
        <div class="stbs-card-title">
            <span>编辑配色 · ${escapeHtml(palette.name)}（${mode === 'dark' ? '深色' : '浅色'}）</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ed-cancel">取消</button>
        </div>
        <div class="stbs-grid-3">
            <label>气泡背景 <input type="color" id="stbs-ed-bg" value="${escapeHtml(c.bg)}" /></label>
            <label>渐变辅色 <input type="color" id="stbs-ed-bg2" value="${escapeHtml(c.bg2 || c.bg)}" /></label>
            <label>正文颜色 <input type="color" id="stbs-ed-text" value="${escapeHtml(c.text)}" /></label>
            <label>边框颜色 <input type="color" id="stbs-ed-border" value="${escapeHtml(c.border)}" /></label>
            <label>强调色 <input type="color" id="stbs-ed-accent" value="${escapeHtml(c.accent)}" /></label>
            <label>头像底色 <input type="color" id="stbs-ed-avbg" value="${escapeHtml(c.avatarBg)}" /></label>
        </div>
        <div class="stbs-row">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ed-save">保存</button>
        </div>
    `;
    const body = modalOverlay?.querySelector('#stbs-m-body')
        || document.querySelector('.stbs-win[data-app="palettes"] .stbs-win-body')
        || document.querySelector('.stbs-win.is-focused .stbs-win-body');
    if (!body) return;
    body.prepend(editor);
    body.scrollTop = 0;

    editor.querySelector('#stbs-ed-cancel').onclick = () => editor.remove();
    editor.querySelector('#stbs-ed-save').onclick = () => {
        const cur = getSettings();
        const updatedMode = {
            ...c,
            bg: editor.querySelector('#stbs-ed-bg').value,
            bg2: editor.querySelector('#stbs-ed-bg2').value,
            text: editor.querySelector('#stbs-ed-text').value,
            border: editor.querySelector('#stbs-ed-border').value,
            accent: editor.querySelector('#stbs-ed-accent').value,
            avatarBg: editor.querySelector('#stbs-ed-avbg').value,
        };
        const updatedPal = { ...palette, [mode]: updatedMode };
        const check = validatePalette(updatedPal);
        if (check.warnings.length > 0) notify(check.warnings[0], 'warning');
        if (palette.isBuiltin) {
            if (!cur.editedBuiltinPalettes) cur.editedBuiltinPalettes = {};
            const prev = cur.editedBuiltinPalettes[palette.id] || {};
            cur.editedBuiltinPalettes[palette.id] = { ...prev, [mode]: updatedMode };
        } else {
            cur.customPalettes = (cur.customPalettes || []).map((x) => (x.id === palette.id ? { ...x, [mode]: updatedMode } : x));
        }
        saveSettings(); emitBridgeEvent('palettes_changed', { paletteId: palette.id }); onRerenderAll(); renderModalContent();
        notify('已保存', 'success');
    };
}

function triggerRuleReparse() {
    saveSettings();
    const ctx = globalThis.SillyTavern?.getContext?.();
    if (ctx && typeof ctx.reloadCurrentChat === 'function') ctx.reloadCurrentChat();
    else onRerenderAll();
}
