/**
 * ST-BubbleSkin v2.29.0 · 界面交互层
 */

import { escapeHtml, normalizeName, toHalfWidth, detectHostThemeMode, sampleHostChatSurface, invalidateHostSurfaceCache, bindSoftConfirm } from './utils.js';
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
    generatePalettesWithAI,
} from './palettes.js';
import {
    getAllMotions,
    syncMotionRootClasses,
} from './motion.js';
import {
    injectCustomStylesCss,
    saveCustomStyleRecipe,
    deleteCustomStyleRecipe,
    exportCustomStylesJson,
    generateStyleWithAI,
} from './styles.js';
import {
    generateFormatAndRulesWithAI,
    applyFormatBundleRules,
    copyTextToClipboard,
} from './prompt-studio.js';
import {
    getAiConfigSummary,
} from './ai-client.js';
import {
    testParseText,
    buildBubbleElement,
} from './parser.js';
import { bindPanelGestures } from './panel-gestures.js';
import { renderVisualStyleEditor } from './style-editor.js';
import { renderCharsUnifiedSub, renderUsersUnifiedSub } from './ui-characters.js';
import { renderCharsMoodSub as renderCharsMoodPanel } from './ui-moods.js';
import { renderAvatarQueueSub } from './ui-avatar-queue.js';
import { bindAvatarQueueHooks, subscribeAvatarQueue, getAvatarQueueSnapshot } from './avatar-queue.js';
import { patchAvatarQueueRowsInPlace } from './ui-avatar-queue.js';
import { mountFab, updateFabQueueVisual, flashFabDoneDot } from './ui-fab.js';
import { renderAiModelHubSub as renderAiModelPanel } from './ui-models.js';
import { renderAiImageEngineSub } from './ui-image-gen.js';
import { renderAiPromptsSub, selectPromptTask } from './ui-prompts.js';
import { openAvatarLibraryDialog } from './ui-avatar-lightbox.js';
import { renderThoughtAvatarPicker, renderMoodDisplayPicker, renderNarrationStylePicker, renderScenePresetPicker, renderAlignModePicker, renderTypographyPickers, renderStreamingStatusControl } from './ui-visual-pickers.js';
import { createAlignTracker } from './layout.js';
import { syncPanelSkin, syncPreviewCanvasHostTheme } from './host-skin.js';
import { buildDynamicDefaultSample, replaceActorInSampleText, generateAiPreviewSample } from './preview-sample.js';
import { bindQuickPopoverTrigger, closeQuickPopover } from './ui-quick-pop.js';
import { renderRemotePaletteBrowser, renderRemoteStyleBrowser } from './ui-remote-browsers.js';
import { renderRulesPromptSub, renderRulesSingleGroupSub, renderRulesBlockAndTestSub } from './ui-rules.js';
import { renderTtsSettingsCard } from './ui-tts.js';
import { getTtsConfig } from './tts.js';

const APP_VERSION = 'v2.29.10';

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
            { id: 'dlg', label: '对白' },
            { id: 'tht', label: '心声' },
            { id: 'block_test', label: '多行与测试' },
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
            { id: 'queue', label: '头像队列' },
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
            { id: 'style', label: '样式' },
            { id: 'palette', label: '配色' },
            { id: 'format', label: '格式' },
        ],
    },
];

let onRerenderAll = () => {};
let activeMainTab = 'visual';
let activeSubByMain = {
    visual: 'base',
    rules: 'prompt',
    chars: 'list',
    ai: 'model',
};

let modalOverlay = null;
let prevBodyOverflow = '';
let mobileCanvasCollapsed = true;
let cleanupGestures = null;
let queueUiSyncTimer = null;

let aiStyleDraft = null;
let manualStyleDraft = null;
let aiStylePreviewPaletteIdx = 0;
let aiPaletteDrafts = [];
let aiFormatDraft = null;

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
    // 常规操作保持安静，不轰炸酒馆 toastr；仅在明确报错时提醒用户
    if (type === 'error') {
        try {
            if (typeof globalThis.toastr !== 'undefined' && typeof globalThis.toastr.error === 'function') {
                globalThis.toastr.error(msg, 'BubbleSkin');
                return;
            }
        } catch { /* ignore */ }
    }
    console.log(`[ST-BubbleSkin][${type}]`, msg);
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
        onOpenSettings: openSettingsModal,
        onOpenQueue: openAvatarQueueTab,
        onSyncVisibility: syncFabVisibility,
    });
    mountWandMenu();
    mountDrawerEntry();
    bindAvatarQueueHooks({
        onAvatarApplied: () => {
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
        if (modalOverlay && activeMainTab === 'chars' && activeSubByMain.chars === 'queue') {
            // 优先原地更新进度文字与百分比，避免整面板重绘导致悬浮按钮反复销毁重建（图标闪烁）
            if (patchAvatarQueueRowsInPlace(snap)) return;
            if (queueUiSyncTimer) clearTimeout(queueUiSyncTimer);
            queueUiSyncTimer = setTimeout(() => {
                queueUiSyncTimer = null;
                if (modalOverlay && activeMainTab === 'chars' && activeSubByMain.chars === 'queue') renderModalContent();
            }, 120);
        }
    });
    updateFabQueueVisual(getAvatarQueueSnapshot());
    bindQuickPopoverTrigger({
        getEffectiveThemeMode,
        notify,
        onRerenderAll: () => onRerenderAll(),
        openCharsTab: () => {
            activeMainTab = 'chars';
            activeSubByMain.chars = 'list';
            openSettingsModal();
        },
    });
}

function getEffectiveThemeMode() {
    const mode = getSettings().themeMode || 'auto';
    return mode === 'auto' ? detectHostThemeMode() : mode;
}

function navigateTo(mainId, subId = null) {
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
                        <button type="button" class="menu_button" id="stbs-drawer-toggle-fab">显示/隐藏悬浮入口</button>
                    </div>
                </div>
            </div>
        `;
        container.appendChild(wrap);
        wrap.querySelector('#stbs-drawer-open').addEventListener('click', () => openSettingsModal());
        wrap.querySelector('#stbs-drawer-toggle-fab').addEventListener('click', () => {
            const s = getSettings();
            s.fabVisible = !s.fabVisible;
            saveSettings();
            syncFabVisibility();
            notify(s.fabVisible ? '已显示悬浮入口' : '已隐藏悬浮入口');
        });
    };
    tryInject();
    setTimeout(tryInject, 2500);
}

/* ==========================================================================
 * 4. 设置面板
 * ========================================================================== */
function getSunMoonSvg(effMode) {
    if (effMode === 'light') {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/></svg>';
}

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
                <div style="display:flex; align-items:center; gap:6px;">
                    <button type="button" class="stbs-hdr-qpill" id="stbs-hdr-qpill" style="display:none;" title="查看头像生成队列"></button>
                    <button type="button" class="stbs-icon-btn" id="stbs-tts-auto-toggle" title="开关新楼层自动朗读"></button>
                    <button type="button" class="stbs-icon-btn" id="stbs-fab-toggle" title="显示或隐藏悬浮入口"></button>
                    <button type="button" class="stbs-icon-btn" id="stbs-pskin-toggle" title="切换面板皮肤"></button>
                    <div class="stbs-theme-group" role="group" aria-label="外观模式">
                        <button type="button" class="stbs-auto-btn" id="stbs-theme-auto" title="跟随系统外观">自动</button>
                        <button type="button" class="stbs-theme-cycle" id="stbs-theme-manual" title="切换浅色与深色"></button>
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
                            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-canvas-reset-focus" style="display:none;">恢复</button>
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
    if (window.innerWidth <= 760) document.body.style.overflow = 'hidden';
    document.body.appendChild(modalOverlay);

    const modalEl = modalOverlay.querySelector('#stbs-modal');
    cleanupGestures = bindPanelGestures(modalOverlay, modalEl, { onClose: closeSettingsModal });

    modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay && window.innerWidth <= 760) closeSettingsModal();
    });
    modalOverlay.querySelector('#stbs-m-close').onclick = closeSettingsModal;
    modalOverlay.querySelector('#stbs-hdr-qpill').onclick = () => navigateTo('chars', 'queue');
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
        notify(s.panelSkinMode === 'host' ? '面板皮肤：跟随酒馆' : '面板皮肤：内置皮肤');
    };

    modalOverlay.querySelector('#stbs-theme-auto').onclick = () => {
        const s = getSettings();
        if (s.themeMode === 'auto') {
            const fallback = (s.themeManual === 'light' || s.themeManual === 'dark')
                ? s.themeManual
                : detectHostThemeMode();
            s.themeMode = fallback;
            s.themeManual = fallback;
            saveSettings();
            syncUITheme();
            syncFabVisibility();
            onRerenderAll();
            renderModalContent();
            notify(fallback === 'light' ? '浅色模式' : '深色模式');
        } else {
            s.themeMode = 'auto';
            s.previewFollowHostTheme = true;
            saveSettings();
            syncUITheme();
            syncFabVisibility();
            onRerenderAll();
            renderModalContent();
            notify('自动外观');
        }
    };

    modalOverlay.querySelector('#stbs-theme-manual').onclick = () => {
        const s = getSettings();
        const curEff = s.themeMode === 'auto' ? detectHostThemeMode() : s.themeMode;
        const next = curEff === 'dark' ? 'light' : 'dark';
        s.themeMode = next;
        s.themeManual = next;
        if (s.previewFollowHostTheme !== false && next !== sampleHostChatSurface().mode) {
            s.previewFollowHostTheme = false;
        }
        saveSettings();
        syncUITheme();
        syncFabVisibility();
        onRerenderAll();
        renderModalContent();
        notify(next === 'light' ? '浅色模式' : '深色模式');
    };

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

    modalOverlay.querySelector('#stbs-canvas-reset-focus').onclick = () => {
        previewFocusStyleId = '';
        previewFocusPaletteId = '';
        previewFocusMotionId = '';
        previewFocusChar = '';
        previewSlotState.nextIdx = 0;
        const cur = getSettings();
        if (cur.previewSampleText) { cur.previewSampleText = ''; saveSettings(); }
        if (editorTa && previewEditorOpen) editorTa.value = getDynamicDefault();
        renderModalContent();
    };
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

function renderModalContent({ resetScroll = false, animatePreview = false, skipPreview = false } = {}) {
    if (!modalOverlay) return;
    syncUITheme();
    syncFabVisibility();

    const s = getSettings();
    const isAuto = (s.themeMode || 'auto') === 'auto';
    const eff = getEffectiveThemeMode();
    syncHeaderSkinAndFab();

    const autoBtn = modalOverlay.querySelector('#stbs-theme-auto');
    if (autoBtn) {
        autoBtn.classList.toggle('active', isAuto);
        autoBtn.title = isAuto ? '跟随外观（点击改为手动）' : '点击跟随外观';
    }
    const manualBtn = modalOverlay.querySelector('#stbs-theme-manual');
    if (manualBtn) {
        manualBtn.innerHTML = getSunMoonSvg(eff);
        manualBtn.classList.toggle('is-auto-following', isAuto);
        manualBtn.title = eff === 'dark' ? '切换为浅色' : '切换为深色';
    }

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
        else if (currentSub === 'styles') renderVisualStylesSub(body);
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
        else if (currentSub === 'dlg') renderRulesSingleGroupSub(body, '对白规则', 'dialogueRules', '对白', ruleDeps);
        else if (currentSub === 'tht') renderRulesSingleGroupSub(body, '心声规则', 'thoughtRules', '心声', ruleDeps);
        else if (currentSub === 'block_test') renderRulesBlockAndTestSub(body, ruleDeps);
    } else if (activeMainTab === 'chars') {
        if (currentSub === 'mood') {
            renderCharsMoodPanel(body, { mode: eff, notify, onRerenderAll, renderModalContent });
        } else if (currentSub === 'queue') {
            renderAvatarQueueSub(body, { notify, renderModalContent });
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
                onOpenQueueTab: () => navigateTo('chars', 'queue'),
            };
            if (currentSub === 'users') renderUsersUnifiedSub(body, charProps);
            else renderCharsUnifiedSub(body, charProps);
        }
    } else if (activeMainTab === 'ai') {
        if (currentSub === 'model') renderAiModelPanel(body, { notify, renderModalContent });
        else if (currentSub === 'image') renderAiImageEngineSub(body, { notify, renderModalContent });
        else if (currentSub === 'tts') renderTtsSettingsCard(body, { rerenderAll: onRerenderAll, notify });
        else if (currentSub === 'prompts') renderAiPromptsSub(body, { notify, renderModalContent });
        else if (currentSub === 'style') renderAiStyleSub(body);
        else if (currentSub === 'palette') renderAiPaletteSub(body);
        else if (currentSub === 'format') renderAiFormatSub(body);
    }

    body.scrollTop = prevScroll;
    const isQuietAdminSub = (activeMainTab === 'ai' && ['model', 'image', 'tts', 'prompts', 'format'].includes(currentSub))
        || (activeMainTab === 'chars' && currentSub === 'queue');
    const canvasBody = modalOverlay.querySelector('#stbs-canvas-body');
    if (!skipPreview && !(isQuietAdminSub && canvasBody && canvasBody.childElementCount > 0)) {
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

    const activeDraft = (activeMainTab === 'ai' && activeSubByMain.ai === 'style' && aiStyleDraft)
        ? aiStyleDraft
        : (activeMainTab === 'visual' && activeSubByMain.visual === 'styles' ? manualStyleDraft : null);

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
    resetBtn.textContent = hasCustomSample ? '恢复默认样例' : '恢复';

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

    const baseCard = document.createElement('div');
    baseCard.className = 'stbs-card';
    baseCard.innerHTML = `
        <div class="stbs-card-title">
            <span>通用设置</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-cfg-import">导入配置</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-cfg-export">导出配置</button>
            </div>
        </div>
        <div class="stbs-base-switches">
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-enabled" ${s.enabled ? 'checked' : ''} /> 启用气泡渲染</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-fab" ${s.fabVisible ? 'checked' : ''} /> 显示悬浮入口</label>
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
    baseCard.querySelector('#stbs-opt-fab').onchange = (e) => {
        getSettings().fabVisible = e.target.checked;
        saveSettings(); syncFabVisibility(); syncHeaderSkinAndFab();
    };
    baseCard.querySelector('#stbs-opt-user-right').onchange = (e) => {
        getSettings().alignUserRight = e.target.checked;
        saveSettings(); onRerenderAll(); renderModalContent();
    };
    baseCard.querySelector('#stbs-cfg-export').onclick = () => {
        downloadJson('BubbleSkin-config.json', exportSettingsBundle());
        notify('已导出配置');
    };
    baseCard.querySelector('#stbs-cfg-import').onclick = () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.json,application/json';
        inp.onchange = async () => {
            const f = inp.files?.[0];
            if (!f) return;
            try {
                importSettingsBundle(JSON.parse(await f.text()));
                syncFabVisibility(); onRerenderAll(); renderModalContent();
                notify('配置已导入', 'success');
            } catch (err) {
                notify(`导入失败：${err.message}`, 'error');
            }
        };
        inp.click();
    };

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

function renderVisualStylesSub(body) {
    const s = getSettings();
    const styles = getAllStyles();
    const palettes = getAllPalettes();
    const effMode = getEffectiveThemeMode();
    const samplePal = (previewFocusPaletteId && palettes.find((p) => p.id === previewFocusPaletteId))
        || palettes.find((p) => p.enabled)
        || palettes[0];
    const disabledStyles = new Set(s.disabledStyles || []);

    const styleCard = document.createElement('div');
    styleCard.className = 'stbs-card';
    styleCard.innerHTML = `
        <div class="stbs-card-title">
            <span>气泡样式（${styles.length}）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-style-new">+ 新建</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-go-ai-style">AI 生成</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-open-style-hub">样式库</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-style-export">导出</button>
            </div>
        </div>
        <div id="stbs-style-editor-slot"></div>
        <div id="stbs-style-hub-slot"></div>
        <div class="stbs-grid-2" id="stbs-style-grid"></div>
    `;
    body.appendChild(styleCard);

    const editorSlot = styleCard.querySelector('#stbs-style-editor-slot');
    const openStyleEditor = (existing = null) => {
        renderVisualStyleEditor(editorSlot, {
            existing,
            notify,
            onPreview: (draft) => { manualStyleDraft = draft; renderLiveCanvas(); },
            onCancel: () => { manualStyleDraft = null; injectCustomStylesCss(); renderLiveCanvas(); },
            onSaved: (saved) => {
                manualStyleDraft = null;
                previewFocusStyleId = saved.id;
                onRerenderAll(); renderModalContent();
                notify(`已保存样式：${saved.name}`, 'success');
            },
        });
    };

    const grid = styleCard.querySelector('#stbs-style-grid');
    styles.forEach((st) => {
        const card = document.createElement('div');
        card.className = `stbs-palette-item is-clickable ${disabledStyles.has(st.id) ? 'disabled' : ''} ${previewFocusStyleId === st.id ? 'is-previewing' : ''}`;
        card.innerHTML = `
            <div class="stbs-row">
                <label class="stbs-switch" style="font-weight:700; flex:1;">
                    <input type="checkbox" class="stbs-style-toggle" data-id="${escapeHtml(st.id)}" ${!disabledStyles.has(st.id) ? 'checked' : ''} />
                    <span>${escapeHtml(st.name)}</span>
                </label>
                ${st.isCustom ? `<div style="display:flex; gap:4px;"><button type="button" class="stbs-btn stbs-btn-sm stbs-style-edit">编辑</button><button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-style-del">删除</button></div>` : `<span class="stbs-muted">${escapeHtml(st.badge)}</span>`}
            </div>
            <div class="stbs-mini-stage"></div>
        `;
        const mini = buildBubbleElement({
            type: 'dialogue',
            rawName: st.name.slice(0, 4),
            rawMood: '',
            bodyText: st.desc || st.name,
            themeMode: effMode,
            isPreview: true,
        });
        applyPreviewOverrides(mini, { styleId: st.id, palette: samplePal, motionId: 'none', effMode });
        card.querySelector('.stbs-mini-stage').appendChild(mini);

        card.onclick = (e) => {
            if (e.target.closest('input, label, button')) return;
            previewFocusStyleId = previewFocusStyleId === st.id ? '' : st.id;
            renderModalContent();
        };
        card.querySelector('.stbs-style-toggle').onchange = (e) => {
            const cur = getSettings();
            const set = new Set(cur.disabledStyles || []);
            if (e.target.checked) set.delete(st.id); else set.add(st.id);
            cur.disabledStyles = Array.from(set);
            saveSettings(); onRerenderAll(); renderModalContent();
        };
        const editBtn = card.querySelector('.stbs-style-edit');
        if (editBtn) editBtn.onclick = () => openStyleEditor(st);
        const delBtn = card.querySelector('.stbs-style-del');
        if (delBtn) {
            bindSoftConfirm(delBtn, () => {
                deleteCustomStyleRecipe(st.id);
                if (previewFocusStyleId === st.id) previewFocusStyleId = '';
                onRerenderAll(); renderModalContent();
                notify('已删除样式');
            });
        }
        grid.appendChild(card);
    });

    styleCard.querySelector('#stbs-style-new').onclick = () => {
        if (editorSlot.innerHTML) { editorSlot.innerHTML = ''; manualStyleDraft = null; renderLiveCanvas(); return; }
        openStyleEditor(null);
    };
    styleCard.querySelector('#stbs-go-ai-style').onclick = () => navigateTo('ai', 'style');
    styleCard.querySelector('#stbs-style-export').onclick = () => {
        const cur = getSettings();
        if (!cur.customStyles || cur.customStyles.length === 0) return notify('暂无自定义样式', 'warning');
        downloadJson('BubbleSkin-styles.json', exportCustomStylesJson());
        notify('已导出自定义样式');
    };
    styleCard.querySelector('#stbs-open-style-hub').onclick = () => {
        const slot = styleCard.querySelector('#stbs-style-hub-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        renderRemoteStyleBrowser(slot, { notify, onRerenderAll, renderModalContent });
    };
}

function renderVisualPalettesSub(body) {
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

    palCard.querySelector('#stbs-go-ai-pal').onclick = () => navigateTo('ai', 'palette');
    palCard.querySelector('#stbs-open-pal-hub').onclick = () => {
        const slot = palCard.querySelector('#stbs-pal-hub-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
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
                    const warnBox = modalOverlay?.querySelector('#stbs-pal-warn');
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
    const body = modalOverlay.querySelector('#stbs-m-body');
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
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('已保存', 'success');
    };
}

function triggerRuleReparse() {
    saveSettings();
    const ctx = globalThis.SillyTavern?.getContext?.();
    if (ctx && typeof ctx.reloadCurrentChat === 'function') ctx.reloadCurrentChat();
    else onRerenderAll();
}

/* ==========================================================================
 * 8. AI 助手（style / palette / format）
 * ========================================================================== */
function renderAiStyleSub(body) {
    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title"><span>生成样式</span></div>
        <div id="stbs-as-banner"></div>
        <textarea class="stbs-textarea" id="stbs-as-req" style="min-height:74px;" placeholder="描述期望的风格，如：古风宣纸与朱砂角标、赛博荧光切角"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-as-gen-req">生成</button>
            <button type="button" class="stbs-btn" id="stbs-as-gen-rand">随机生成</button>
        </div>
        <div id="stbs-as-status" class="stbs-muted">${aiStyleDraft ? `${escapeHtml(aiStyleDraft.name)} · ${escapeHtml(aiStyleDraft.desc)}` : ''}</div>
        <div id="stbs-as-actions" style="display:${aiStyleDraft ? 'flex' : 'none'}; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-as-save">保存样式</button>
            <button type="button" class="stbs-btn" id="stbs-as-swap">换配色</button>
            <button type="button" class="stbs-btn" id="stbs-as-clear">放弃</button>
        </div>
    `;
    body.appendChild(card);
    card.querySelector('#stbs-as-banner').appendChild(createAiStatusBanner('style'));

    const statusEl = card.querySelector('#stbs-as-status');
    const actEl = card.querySelector('#stbs-as-actions');

    const runGen = async (isRandom) => {
        const req = isRandom ? '' : card.querySelector('#stbs-as-req').value;
        statusEl.textContent = '生成中…';
        try {
            aiStyleDraft = await generateStyleWithAI({ requirement: req, provider: getSettings().gender.aiProvider });
            statusEl.textContent = `${aiStyleDraft.name} · ${aiStyleDraft.desc}`;
            actEl.style.display = 'flex';
            if (window.innerWidth <= 760 && mobileCanvasCollapsed) {
                mobileCanvasCollapsed = false;
                modalOverlay?.querySelector('#stbs-m-canvas')?.classList.remove('is-collapsed');
                const tBtn = modalOverlay?.querySelector('#stbs-canvas-toggle');
                if (tBtn) tBtn.textContent = '收起 ▴';
            }
            renderLiveCanvas();
        } catch (err) {
            statusEl.textContent = `生成失败：${err.message}`;
        }
    };

    card.querySelector('#stbs-as-gen-req').onclick = () => runGen(false);
    card.querySelector('#stbs-as-gen-rand').onclick = () => runGen(true);
    card.querySelector('#stbs-as-swap').onclick = () => { aiStylePreviewPaletteIdx++; renderLiveCanvas(); };
    card.querySelector('#stbs-as-clear').onclick = () => {
        aiStyleDraft = null;
        injectCustomStylesCss();
        renderModalContent();
    };
    card.querySelector('#stbs-as-save').onclick = () => {
        if (!aiStyleDraft) return;
        const saved = saveCustomStyleRecipe(aiStyleDraft);
        aiStyleDraft = null;
        onRerenderAll();
        renderModalContent();
        notify(`已保存样式：${saved.name}`, 'success');
    };
}

function renderAiPaletteSub(body) {
    const effMode = getEffectiveThemeMode();

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title"><span>生成配色</span></div>
        <div id="stbs-ap-banner"></div>
        <textarea class="stbs-textarea" id="stbs-ap-req" style="min-height:68px;" placeholder="描述期望的主题色调，如：敦煌石青朱砂、冷雾青灰"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ap-gen-req">生成 3 套</button>
            <button type="button" class="stbs-btn" id="stbs-ap-gen-rand">随机生成</button>
        </div>
        <div id="stbs-ap-status" class="stbs-muted"></div>
        <div id="stbs-ap-results" style="display:none; flex-direction:column; gap:10px;">
            <div class="stbs-row">
                <b>预览结果</b>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ap-save-sel">导入所选</button>
            </div>
            <div id="stbs-ap-preview-list" style="display:flex; flex-direction:column; gap:8px;"></div>
        </div>
    `;
    body.appendChild(card);
    card.querySelector('#stbs-ap-banner').appendChild(createAiStatusBanner('palette'));

    const statusEl = card.querySelector('#stbs-ap-status');
    const resWrap = card.querySelector('#stbs-ap-results');
    const listEl = card.querySelector('#stbs-ap-preview-list');

    const paintDrafts = () => {
        if (!aiPaletteDrafts || aiPaletteDrafts.length === 0) {
            resWrap.style.display = 'none';
            return;
        }
        listEl.innerHTML = '';
        aiPaletteDrafts.forEach((p, idx) => {
            const c = p[effMode] || p.dark;
            const box = document.createElement('div');
            box.className = 'stbs-preview-stage';
            box.innerHTML = `
                <div class="stbs-row" style="margin-bottom:6px;">
                    <label class="stbs-switch" style="font-weight:700;">
                        <input type="checkbox" class="stbs-ap-chk" data-idx="${idx}" checked />
                        <span>${escapeHtml(p.name)}</span>
                    </label>
                    <div class="stbs-swatches">
                        <span class="stbs-swatch" style="background:${escapeHtml(c.bg)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.text)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.border)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.accent)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.avatarBg)}"></span>
                    </div>
                </div>
            `;
            const sample = buildBubbleElement({
                type: 'dialogue',
                rawName: p.name.slice(0, 4),
                rawMood: '温柔',
                bodyText: '窗外起风了，把灯再拨亮一点吧。',
                themeMode: effMode,
                isPreview: true,
            });
            sample.style.setProperty('--stbs-bg', c.bg);
            sample.style.setProperty('--stbs-bg2', c.bg2 || c.bg);
            sample.style.setProperty('--stbs-text', c.text);
            sample.style.setProperty('--stbs-border', c.border);
            sample.style.setProperty('--stbs-accent', c.accent);
            sample.style.setProperty('--stbs-av-bg', c.avatarBg);
            sample.style.setProperty('--stbs-av-text', c.avatarText || '#1e1e2e');
            box.appendChild(sample);
            listEl.appendChild(box);
        });
        resWrap.style.display = 'flex';
    };

    paintDrafts();

    const runGen = async (isRandom) => {
        const req = isRandom ? '' : card.querySelector('#stbs-ap-req').value;
        statusEl.textContent = '生成中…';
        resWrap.style.display = 'none';
        try {
            aiPaletteDrafts = await generatePalettesWithAI({ requirement: req, count: 3, provider: getSettings().gender.aiProvider });
            statusEl.textContent = `已生成 ${aiPaletteDrafts.length} 套配色`;
            paintDrafts();
        } catch (err) {
            statusEl.textContent = `生成失败：${err.message}`;
        }
    };

    card.querySelector('#stbs-ap-gen-req').onclick = () => runGen(false);
    card.querySelector('#stbs-ap-gen-rand').onclick = () => runGen(true);
    card.querySelector('#stbs-ap-save-sel').onclick = () => {
        const picked = [];
        listEl.querySelectorAll('.stbs-ap-chk:checked').forEach((chk) => {
            const p = aiPaletteDrafts[Number(chk.dataset.idx)];
            if (p) picked.push(p);
        });
        if (picked.length === 0) return notify('请至少选择一项', 'warning');
        const cur = getSettings();
        if (!Array.isArray(cur.customPalettes)) cur.customPalettes = [];
        picked.forEach((p) => {
            const idx = cur.customPalettes.findIndex((x) => x.id === p.id);
            if (idx >= 0) cur.customPalettes[idx] = p; else cur.customPalettes.push(p);
        });
        aiPaletteDrafts = [];
        saveSettings(); onRerenderAll(); renderModalContent();
        notify(`已导入 ${picked.length} 套配色`, 'success');
    };
}

function renderAiFormatSub(body) {
    const effMode = getEffectiveThemeMode();

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title"><span>生成格式</span></div>
        <div id="stbs-fa-banner"></div>
        <textarea class="stbs-textarea" id="stbs-fa-req" style="min-height:80px;" placeholder="描述输出格式，或粘贴一段示例对话"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-fa-gen">生成规则与提示词</button>
        </div>
        <div id="stbs-fa-status" class="stbs-muted"></div>
        <div id="stbs-fa-result" style="display:none; flex-direction:column; gap:10px;">
            <div class="stbs-row">
                <b id="stbs-fa-title"></b>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-fa-apply-copy">应用并复制</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-fa-copy-only">复制提示词</button>
                </div>
            </div>
            <textarea class="stbs-textarea" id="stbs-fa-prompt" style="min-height:120px;"></textarea>
            <div id="stbs-fa-rules-preview" style="display:flex; flex-direction:column; gap:5px;"></div>
            <div class="stbs-preview-stage" id="stbs-fa-bubble-preview"></div>
        </div>
    `;
    body.appendChild(card);
    card.querySelector('#stbs-fa-banner').appendChild(createAiStatusBanner('format'));

    const statusEl = card.querySelector('#stbs-fa-status');
    const resultWrap = card.querySelector('#stbs-fa-result');
    const promptTa = card.querySelector('#stbs-fa-prompt');
    const rulesPreview = card.querySelector('#stbs-fa-rules-preview');
    const bubblePreview = card.querySelector('#stbs-fa-bubble-preview');

    const paintFormatDraft = () => {
        if (!aiFormatDraft) {
            resultWrap.style.display = 'none';
            return;
        }
        card.querySelector('#stbs-fa-title').textContent = aiFormatDraft.title;
        promptTa.value = aiFormatDraft.promptText;
        rulesPreview.innerHTML = '';
        const showRule = (tag, r) => {
            const row = document.createElement('div');
            row.className = 'stbs-code-line';
            row.textContent = r.pattern
                ? `[${tag}] ${r.name} · ${r.pattern}`
                : `[${tag}] ${r.name} · ${r.openPattern} / ${r.closePattern}`;
            rulesPreview.appendChild(row);
        };
        aiFormatDraft.blockRules.forEach((r) => showRule('块', r));
        aiFormatDraft.dialogueRules.forEach((r) => showRule('对白', r));
        aiFormatDraft.thoughtRules.forEach((r) => showRule('心声', r));

        bubblePreview.innerHTML = '';
        const parsed = testParseText(aiFormatDraft.sampleOutput, {
            blockRules: aiFormatDraft.blockRules,
            dialogueRules: aiFormatDraft.dialogueRules,
            thoughtRules: aiFormatDraft.thoughtRules,
        });
        let hitBubbles = 0;
        parsed.forEach((item) => {
            if (item.kind === 'narration') {
                const p = document.createElement('div');
                p.className = 'stbs-muted';
                p.style.padding = '4px 6px';
                p.textContent = item.body;
                bubblePreview.appendChild(p);
            } else {
                hitBubbles++;
                bubblePreview.appendChild(buildBubbleElement({
                    type: item.type, rawName: item.name, rawMood: item.mood, bodyText: item.body, themeMode: effMode, isPreview: true,
                }));
            }
        });
        statusEl.textContent = hitBubbles > 0 ? `验证通过（命中 ${hitBubbles} 条气泡）` : '未命中示例，请调整描述后重试';
        resultWrap.style.display = 'flex';
    };

    paintFormatDraft();

    card.querySelector('#stbs-fa-gen').onclick = async () => {
        const req = card.querySelector('#stbs-fa-req').value;
        statusEl.textContent = '生成中…';
        resultWrap.style.display = 'none';
        try {
            aiFormatDraft = await generateFormatAndRulesWithAI({ requirement: req, provider: getSettings().gender.aiProvider });
            paintFormatDraft();
        } catch (err) {
            statusEl.textContent = `生成失败：${err.message}`;
        }
    };

    card.querySelector('#stbs-fa-copy-only').onclick = async () => {
        const ok = await copyTextToClipboard(promptTa.value);
        notify(ok ? '已复制' : '复制失败', ok ? 'success' : 'warning');
    };
    card.querySelector('#stbs-fa-apply-copy').onclick = async () => {
        if (!aiFormatDraft) return;
        const added = applyFormatBundleRules(aiFormatDraft);
        const copied = await copyTextToClipboard(promptTa.value);
        aiFormatDraft = null;
        onRerenderAll(); renderModalContent();
        notify(copied ? `已添加 ${added} 条规则并复制提示词` : `已添加 ${added} 条规则`, 'success');
    };
}
