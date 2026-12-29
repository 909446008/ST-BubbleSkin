/**
 * ST-BubbleSkin v2.0.0 · 界面交互层（方案 B + 方案 C 混血架构）
 * - 桌面宽屏 (>760px)：左控右看双栏（左列顶部二级分段胶囊 + 右列永久常驻实时聊天预览画布）
 * - 手机窄屏 (<=760px)：原生 App 形态（顶部可一键折叠预览 + 底部 4 大导航 Dock + 二级分段胶囊）
 * - 右上角独立「自动」开关 + 独立「☀️/🌙」手动日夜切钮，同步联动面板/悬浮球/画布/全部气泡
 * - 统一 AI 模型配置中心（拉取 /v1/models 列表 + ⚡ 实测延迟测试连接），样式/色卡/格式/性别全共用
 */

import { escapeHtml, normalizeName, detectHostThemeMode } from './utils.js';
import {
    getSettings,
    saveSettings,
    createDefaultRuleGroups,
    exportSettingsBundle,
    importSettingsBundle,
} from './settings.js';
import {
    getAllPalettes,
    getAllStyles,
    getMoodBuckets,
    normalizeMood,
    validatePalette,
    normalizeImportedPalette,
    exportPalettePackJson,
    resolveCharacterVisual,
    generatePalettesWithAI,
} from './palettes.js';
import {
    getAllMotions,
    syncMotionRootClasses,
} from './motion.js';
import {
    getCurrentChatKey,
    resolveGender,
    promoteGenderToGlobal,
} from './gender.js';
import {
    injectCustomStylesCss,
    saveCustomStyleRecipe,
    deleteCustomStyleRecipe,
    exportCustomStylesJson,
    generateStyleWithAI,
} from './styles.js';
import {
    BUILTIN_PALETTE_SOURCES,
    BUILTIN_STYLE_SOURCES,
    fetchPaletteSource,
    fetchStyleSource,
} from './remote-catalog.js';
import {
    DEFAULT_FORMAT_PROMPT,
    generateFormatAndRulesWithAI,
    applyFormatBundleRules,
    copyTextToClipboard,
} from './prompt-studio.js';
import {
    getAiConfigSummary,
    fetchAvailableModels,
    testAiConnection,
} from './ai-client.js';
import {
    testParseText,
    buildBubbleElement,
    compileHumanTemplateToRule,
} from './parser.js';

const APP_VERSION = 'v2.0.0';

const MAIN_TABS = [
    {
        id: 'visual',
        icon: '🎨',
        label: '视觉',
        subs: [
            { id: 'base', label: '基础&场景' },
            { id: 'motion', label: '动效' },
            { id: 'styles', label: '样式池' },
            { id: 'palettes', label: '色卡池' },
        ],
    },
    {
        id: 'rules',
        icon: '🧩',
        label: '规则',
        subs: [
            { id: 'prompt', label: '提示词' },
            { id: 'dlg', label: '对白组' },
            { id: 'tht', label: '心声组' },
            { id: 'block_test', label: '块&测试' },
        ],
    },
    {
        id: 'chars',
        icon: '🎭',
        label: '角色',
        subs: [
            { id: 'list', label: '出场角色' },
            { id: 'mood', label: '心情桶' },
            { id: 'gender', label: '性别记录' },
        ],
    },
    {
        id: 'ai',
        icon: '🤖',
        label: 'AI工坊',
        subs: [
            { id: 'model', label: '🔌 模型' },
            { id: 'style', label: '✨ 样式' },
            { id: 'palette', label: '🎨 色卡' },
            { id: 'format', label: '📋 格式' },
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
let quickPop = null;
let quickBackdrop = null;
let prevBodyOverflow = '';
let mobileCanvasCollapsed = true;

// AI 工坊跨切页会话态（仅内存保留，避免来回切子页丢失刚生成的草稿）
let aiStyleDraft = null;
let aiStylePreviewPaletteIdx = 0;
let aiPaletteDrafts = [];
let aiFormatDraft = null;
let lastAiTestResult = null;

function notify(msg, type = 'info') {
    try {
        if (typeof globalThis.toastr !== 'undefined' && typeof globalThis.toastr[type] === 'function') {
            globalThis.toastr[type](msg, 'ST-BubbleSkin');
            return;
        }
    } catch { /* ignore */ }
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

export function initUI({ rerenderAll }) {
    onRerenderAll = rerenderAll;
    mountFab();
    mountWandMenu();
    mountDrawerEntry();
    bindQuickPopoverTrigger();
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
 * 1. 可拖拽吸附悬浮按钮 (FAB)
 * ========================================================================== */
export function syncFabVisibility() {
    const fab = document.getElementById('stbs-fab');
    if (!fab) return;
    const s = getSettings();
    const effMode = getEffectiveThemeMode();
    fab.classList.toggle('stbs-fab-hidden', !s.fabVisible);
    fab.classList.toggle('stbs-fab-paused', !s.enabled);
    fab.classList.toggle('stbs-ui-light', effMode === 'light');
    fab.title = s.enabled
        ? 'ST-BubbleSkin 气泡美化设置（可拖拽移动）'
        : 'ST-BubbleSkin 已暂停（点击打开设置重新启用）';
}

export function syncUITheme() {
    const effMode = getEffectiveThemeMode();
    const isLight = effMode === 'light';
    if (modalOverlay) modalOverlay.classList.toggle('stbs-ui-light', isLight);
    if (quickPop) quickPop.classList.toggle('stbs-ui-light', isLight);
    const fab = document.getElementById('stbs-fab');
    if (fab) fab.classList.toggle('stbs-ui-light', isLight);
}

function applyFabPosition(fab) {
    const pos = getSettings().fabPos || { side: 'right', topPercent: 68 };
    const isMobile = window.innerWidth <= 640;
    const minTop = isMobile ? 64 : 56;
    const maxTop = window.innerHeight - (isMobile ? 96 : 60);
    const topPx = Math.max(minTop, Math.min(maxTop, (window.innerHeight * (pos.topPercent || 68)) / 100));
    fab.style.top = `${Math.round(topPx)}px`;
    fab.classList.toggle('stbs-fab-side-left', pos.side === 'left');
    fab.classList.toggle('stbs-fab-side-right', pos.side !== 'left');
    if (pos.side === 'left') {
        fab.style.left = isMobile ? '6px' : '10px';
        fab.style.right = 'auto';
    } else {
        fab.style.right = isMobile ? '6px' : '10px';
        fab.style.left = 'auto';
    }
}

function mountFab() {
    if (document.getElementById('stbs-fab')) return;
    const fab = document.createElement('button');
    fab.id = 'stbs-fab';
    fab.type = 'button';
    fab.title = 'ST-BubbleSkin 气泡美化设置（可拖拽移动）';
    fab.textContent = '💬';
    document.body.appendChild(fab);
    applyFabPosition(fab);
    syncFabVisibility();

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    fab.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        dragging = true;
        moved = false;
        startX = e.clientX;
        startY = e.clientY;
        const rect = fab.getBoundingClientRect();
        startLeft = rect.left;
        startTop = rect.top;
        fab.setPointerCapture(e.pointerId);
    });

    fab.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!moved && Math.hypot(dx, dy) > 6) {
            moved = true;
            fab.classList.add('stbs-fab-dragging');
        }
        if (!moved) return;
        const nextLeft = Math.max(6, Math.min(window.innerWidth - 50, startLeft + dx));
        const nextTop = Math.max(48, Math.min(window.innerHeight - 54, startTop + dy));
        fab.style.left = `${Math.round(nextLeft)}px`;
        fab.style.right = 'auto';
        fab.style.top = `${Math.round(nextTop)}px`;
    });

    const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        fab.classList.remove('stbs-fab-dragging');
        try { fab.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        if (moved) {
            const rect = fab.getBoundingClientRect();
            const side = (rect.left + rect.width / 2) < window.innerWidth / 2 ? 'left' : 'right';
            const topPercent = Math.round((rect.top / Math.max(1, window.innerHeight)) * 100);
            const s = getSettings();
            s.fabPos = { side, topPercent: Math.max(8, Math.min(90, topPercent)) };
            saveSettings();
            applyFabPosition(fab);
        } else {
            openSettingsModal();
        }
    };

    fab.addEventListener('pointerup', endDrag);
    fab.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', () => applyFabPosition(fab));
}

/* ==========================================================================
 * 2. 魔法棒菜单（#extensionsMenu）常驻入口 & 扩展设置抽屉入口
 * ========================================================================== */
function mountWandMenu() {
    const tryInject = () => {
        const menu = document.getElementById('extensionsMenu');
        if (!menu || document.getElementById('stbs-wand-item')) return;
        const item = document.createElement('div');
        item.id = 'stbs-wand-item';
        item.className = 'list-group-item flex-container flexGap5 interactable';
        item.tabIndex = 0;
        item.innerHTML = `<i class="fa-solid fa-comments"></i><span>气泡美化 (BubbleSkin)</span>`;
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
                <b>💬 ST-BubbleSkin 气泡美化 (${APP_VERSION})</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <div class="stbs-drawer-box">
                    <div class="stbs-muted">左控右看双栏工坊、统一 AI 模型中心、多规则分组兼容与独立日夜切换。</div>
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" class="menu_button" id="stbs-drawer-open">打开气泡设置面板</button>
                        <button type="button" class="menu_button" id="stbs-drawer-toggle-fab">切换悬浮按钮</button>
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
            notify(s.fabVisible ? '已显示悬浮按钮' : '已隐藏悬浮按钮（可从魔法棒随时打开）');
        });
    };
    tryInject();
    setTimeout(tryInject, 2500);
}

/* ==========================================================================
 * 3. 聊天内点击气泡头像/姓名就地弹出「角色快捷换装 / 重摇菜单」
 * ========================================================================== */
function closeQuickPopover() {
    if (quickPop) {
        quickPop.remove();
        quickPop = null;
    }
    if (quickBackdrop) {
        quickBackdrop.remove();
        quickBackdrop = null;
    }
}

function bindQuickPopoverTrigger() {
    document.addEventListener('click', (e) => {
        if (quickPop && !quickPop.contains(e.target)) {
            const clickedTrigger = e.target.closest?.('.stbs-avatar, .stbs-name');
            if (!clickedTrigger) closeQuickPopover();
        }
        const trigger = e.target.closest?.('.stbs-avatar, .stbs-name');
        if (!trigger) return;
        // 弹窗内实时预览画布上的气泡不弹快捷窗，避免误触遮挡
        if (trigger.closest('#stbs-modal')) return;
        const bubble = trigger.closest('.stbs-bubble');
        if (!bubble) return;
        const displayName = bubble.dataset.stbsName || '';
        const norm = bubble.dataset.stbsNorm || '';
        if (!norm || displayName === '未知') {
            notify('未知角色按当前消息顺序临时分配，不支持锁定覆盖', 'warning');
            return;
        }
        e.stopPropagation();
        openQuickPopover(bubble, trigger.getBoundingClientRect(), displayName, norm);
    });
}

function openQuickPopover(bubble, rect, displayName, norm) {
    closeQuickPopover();
    const s = getSettings();
    const ov = s.characterOverrides[norm] || {};
    const palettes = getAllPalettes();
    const styles = getAllStyles();
    const motions = getAllMotions();
    const bblType = bubble.dataset.stbsType || 'dialogue';
    const currentMotionOv = bblType === 'thought' ? ov.thoughtMotion : ov.dialogueMotion;
    const currentGender = ov.gender || resolveGender(displayName, false).gender;

    const pop = document.createElement('div');
    pop.id = 'stbs-quick-pop';
    if (getEffectiveThemeMode() === 'light') pop.classList.add('stbs-ui-light');
    pop.innerHTML = `
        <div class="stbs-qp-head">
            <span class="stbs-qp-title">🎭 ${escapeHtml(displayName)}</span>
            <button type="button" class="stbs-qp-close" aria-label="关闭">×</button>
        </div>
        <div class="stbs-qp-row">
            <label>气泡色组</label>
            <select id="stbs-qp-palette">
                <option value="">✨ 自动（确定性哈希）</option>
                ${palettes.map((p) => `<option value="${escapeHtml(p.id)}" ${ov.paletteId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}${p.enabled ? '' : ' (已禁用)'}</option>`).join('')}
            </select>
        </div>
        <div class="stbs-qp-row">
            <label>气泡样式</label>
            <select id="stbs-qp-style">
                <option value="">✨ 自动（独立哈希）</option>
                ${styles.map((st) => `<option value="${escapeHtml(st.id)}" ${ov.styleId === st.id ? 'selected' : ''}>${escapeHtml(st.name)} · ${escapeHtml(st.badge)}</option>`).join('')}
            </select>
        </div>
        <div class="stbs-qp-row">
            <label>${bblType === 'thought' ? '心声专属动效' : '对白专属动效'}</label>
            <select id="stbs-qp-motion">
                <option value="">✨ 跟随全局 / 自动随机</option>
                <option value="none" ${currentMotionOv === 'none' ? 'selected' : ''}>🔇 静音（此角色无动效）</option>
                ${motions.map((mt) => `<option value="${escapeHtml(mt.id)}" ${currentMotionOv === mt.id ? 'selected' : ''}>${escapeHtml(mt.name)} (${mt.group === 'thought' ? '心声系' : '对白系'})</option>`).join('')}
            </select>
        </div>
        <div class="stbs-qp-row">
            <label>性别角标（全局锁）</label>
            <div class="stbs-qp-gender-group">
                <button type="button" class="stbs-qp-gbtn ${currentGender === 'female' ? 'active' : ''}" data-g="female">❤️ 女</button>
                <button type="button" class="stbs-qp-gbtn ${currentGender === 'male' ? 'active' : ''}" data-g="male">💙 男</button>
                <button type="button" class="stbs-qp-gbtn ${currentGender === 'unknown' ? 'active' : ''}" data-g="unknown">🩶 未知</button>
            </div>
        </div>
        <div class="stbs-qp-actions">
            <button type="button" class="stbs-btn-primary" id="stbs-qp-reroll">🎲 重摇外观</button>
            <button type="button" id="stbs-qp-open-all">⚙️ 全部设置</button>
        </div>
    `;

    if (window.innerWidth <= 640) {
        quickBackdrop = document.createElement('div');
        quickBackdrop.id = 'stbs-quick-backdrop';
        quickBackdrop.onclick = closeQuickPopover;
        document.body.appendChild(quickBackdrop);
    }

    document.body.appendChild(pop);
    quickPop = pop;

    if (window.innerWidth > 640) {
        const popRect = pop.getBoundingClientRect();
        let left = rect.left;
        let top = rect.bottom + 8;
        if (left + popRect.width > window.innerWidth - 10) {
            left = window.innerWidth - popRect.width - 10;
        }
        if (top + popRect.height > window.innerHeight - 10) {
            top = Math.max(10, rect.top - popRect.height - 8);
        }
        pop.style.left = `${Math.max(10, Math.round(left))}px`;
        pop.style.top = `${Math.round(top)}px`;
    }

    const ensureOv = () => {
        if (!s.characterOverrides[norm]) s.characterOverrides[norm] = {};
        return s.characterOverrides[norm];
    };

    pop.querySelector('.stbs-qp-close').onclick = closeQuickPopover;
    pop.querySelector('#stbs-qp-palette').onchange = (ev) => {
        const target = ensureOv();
        if (ev.target.value) target.paletteId = ev.target.value; else delete target.paletteId;
        saveSettings(); onRerenderAll();
    };
    pop.querySelector('#stbs-qp-style').onchange = (ev) => {
        const target = ensureOv();
        if (ev.target.value) target.styleId = ev.target.value; else delete target.styleId;
        saveSettings(); onRerenderAll();
    };
    pop.querySelector('#stbs-qp-motion').onchange = (ev) => {
        const target = ensureOv();
        const key = bblType === 'thought' ? 'thoughtMotion' : 'dialogueMotion';
        if (ev.target.value) target[key] = ev.target.value; else delete target[key];
        saveSettings(); onRerenderAll();
    };
    pop.querySelectorAll('.stbs-qp-gbtn').forEach((btn) => {
        btn.onclick = () => {
            const target = ensureOv();
            target.gender = btn.dataset.g;
            saveSettings();
            pop.querySelectorAll('.stbs-qp-gbtn').forEach((b) => b.classList.toggle('active', b === btn));
            onRerenderAll();
        };
    });
    pop.querySelector('#stbs-qp-reroll').onclick = () => {
        const target = ensureOv();
        delete target.paletteId;
        delete target.styleId;
        delete target.dialogueMotion;
        delete target.thoughtMotion;
        target.rerollSalt = (Number(target.rerollSalt) || 0) + 1;
        saveSettings();
        pop.querySelector('#stbs-qp-palette').value = '';
        pop.querySelector('#stbs-qp-style').value = '';
        pop.querySelector('#stbs-qp-motion').value = '';
        onRerenderAll();
        notify(`已为「${displayName}」重摇样式、色组与动效`);
    };
    pop.querySelector('#stbs-qp-open-all').onclick = () => {
        closeQuickPopover();
        activeMainTab = 'chars';
        activeSubByMain.chars = 'list';
        openSettingsModal();
    };
}

/* ==========================================================================
 * 4. 完整配置弹窗 Modal（方案 B + 方案 C 混血）
 * ========================================================================== */
function getSunMoonSvg(effMode) {
    if (effMode === 'light') {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/></svg>';
}

export function openSettingsModal() {
    closeQuickPopover();
    if (modalOverlay) {
        renderModalContent();
        return;
    }

    modalOverlay = document.createElement('div');
    modalOverlay.id = 'stbs-modal-overlay';
    modalOverlay.innerHTML = `
        <div id="stbs-modal" role="dialog" aria-label="ST-BubbleSkin 设置">
            <div class="stbs-m-head">
                <div class="stbs-m-title">
                    <span>💬 ST-BubbleSkin</span>
                    <span class="stbs-m-ver">${APP_VERSION}</span>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                    <div class="stbs-theme-group" role="group" aria-label="日夜模式切换">
                        <button type="button" class="stbs-auto-btn" id="stbs-theme-auto" title="开启后自动跟随酒馆明暗主题；取消后按右侧手动日/夜生效">自动</button>
                        <button type="button" class="stbs-theme-cycle" id="stbs-theme-manual" title="手动切换日间 / 夜间模式"></button>
                    </div>
                    <button type="button" class="stbs-master-toggle" id="stbs-master-toggle" title="一键停用或启用气泡美化，无需在扩展管理里关闭"></button>
                    <button type="button" class="stbs-m-close" id="stbs-m-close" aria-label="关闭">×</button>
                </div>
            </div>

            <!-- 桌面端顶部 4 大主导航 -->
            <div class="stbs-m-tabs" id="stbs-m-tabs">
                ${MAIN_TABS.map((t) => `<button type="button" class="stbs-m-tab" data-main="${t.id}">${t.icon} ${t.label}</button>`).join('')}
            </div>

            <!-- B+C 混血核心工作区：左控（分段胶囊+表单） + 右看（实时聊天预览画布） -->
            <div class="stbs-m-workspace">
                <div class="stbs-m-left">
                    <div class="stbs-subbar">
                        <div class="stbs-seg" id="stbs-sub-seg"></div>
                    </div>
                    <div class="stbs-m-body" id="stbs-m-body"></div>
                </div>
                <aside class="stbs-m-canvas ${mobileCanvasCollapsed ? 'is-collapsed' : ''}" id="stbs-m-canvas">
                    <div class="stbs-canvas-head">
                        <span id="stbs-canvas-title">🖼️ 实时聊天画布</span>
                        <div style="display:flex; align-items:center; gap:6px;">
                            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-canvas-swap-pal" style="display:none;">🎨 换色试穿</button>
                            <button type="button" class="stbs-btn stbs-btn-sm stbs-canvas-toggle" id="stbs-canvas-toggle">${mobileCanvasCollapsed ? '展开预览 ▾' : '收起预览 ▴'}</button>
                        </div>
                    </div>
                    <div class="stbs-canvas-body" id="stbs-canvas-body"></div>
                </aside>
            </div>

            <!-- 手机端底部 4 大原生 App 导航 Dock -->
            <div class="stbs-m-dock" id="stbs-m-dock">
                ${MAIN_TABS.map((t) => `<button type="button" data-main="${t.id}"><span>${t.icon}</span><span>${t.label}</span></button>`).join('')}
            </div>
        </div>
    `;

    prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.appendChild(modalOverlay);

    modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay) closeSettingsModal();
    });
    modalOverlay.querySelector('#stbs-m-close').onclick = closeSettingsModal;

    // 独立「自动」开关
    modalOverlay.querySelector('#stbs-theme-auto').onclick = () => {
        const s = getSettings();
        if (s.themeMode === 'auto') {
            const fallback = (s.themeManual === 'light' || s.themeManual === 'dark')
                ? s.themeManual
                : getEffectiveThemeMode();
            s.themeMode = fallback;
            s.themeManual = fallback;
            saveSettings();
            syncUITheme();
            syncFabVisibility();
            onRerenderAll();
            renderModalContent();
            notify(`已关闭自动，切回手动：${fallback === 'light' ? '☀️ 日间' : '🌙 夜间'}`);
        } else {
            s.themeMode = 'auto';
            saveSettings();
            syncUITheme();
            syncFabVisibility();
            onRerenderAll();
            renderModalContent();
            notify(`已开启自动（当前跟随酒馆：${getEffectiveThemeMode() === 'dark' ? '🌙 夜间' : '☀️ 日间'}）`);
        }
    };

    // 独立「☀️/🌙」手动切换
    modalOverlay.querySelector('#stbs-theme-manual').onclick = () => {
        const s = getSettings();
        const eff = getEffectiveThemeMode();
        const next = eff === 'dark' ? 'light' : 'dark';
        s.themeMode = next;
        s.themeManual = next;
        saveSettings();
        syncUITheme();
        syncFabVisibility();
        onRerenderAll();
        renderModalContent();
        notify(`已切换为：${next === 'light' ? '☀️ 日间模式' : '🌙 夜间模式'}`);
    };

    // 总开关
    modalOverlay.querySelector('#stbs-master-toggle').onclick = () => {
        const s = getSettings();
        s.enabled = !s.enabled;
        saveSettings();
        syncFabVisibility();
        onRerenderAll();
        renderModalContent();
        notify(s.enabled ? '已开启气泡美化' : '已暂停气泡美化（随时可再打开）');
    };

    // 桌面顶栏 + 手机底栏主导航绑定
    modalOverlay.querySelectorAll('[data-main]').forEach((btn) => {
        btn.onclick = () => {
            const nextMain = btn.dataset.main;
            if (activeMainTab === nextMain) return;
            activeMainTab = nextMain;
            renderModalContent({ resetScroll: true });
        };
    });

    // 手机端预览折叠/展开
    modalOverlay.querySelector('#stbs-canvas-toggle').onclick = () => {
        mobileCanvasCollapsed = !mobileCanvasCollapsed;
        const canvas = modalOverlay.querySelector('#stbs-m-canvas');
        const btn = modalOverlay.querySelector('#stbs-canvas-toggle');
        canvas.classList.toggle('is-collapsed', mobileCanvasCollapsed);
        btn.textContent = mobileCanvasCollapsed ? '展开预览 ▾' : '收起预览 ▴';
    };

    // 画布试穿换色组
    modalOverlay.querySelector('#stbs-canvas-swap-pal').onclick = () => {
        aiStylePreviewPaletteIdx++;
        renderLiveCanvas();
    };

    renderModalContent({ resetScroll: true });
}

export function closeSettingsModal() {
    if (modalOverlay) {
        modalOverlay.remove();
        modalOverlay = null;
        document.body.style.overflow = prevBodyOverflow;
        injectCustomStylesCss();
    }
}

function renderModalContent({ resetScroll = false } = {}) {
    if (!modalOverlay) return;
    syncUITheme();
    syncFabVisibility();

    const s = getSettings();
    const isAuto = (s.themeMode || 'auto') === 'auto';
    const eff = getEffectiveThemeMode();

    // 同步头部独立「自动」+「☀️/🌙」
    const autoBtn = modalOverlay.querySelector('#stbs-theme-auto');
    if (autoBtn) {
        autoBtn.classList.toggle('active', isAuto);
        autoBtn.title = isAuto
            ? `自动模式已开启（当前跟随酒馆：${eff === 'dark' ? '夜间' : '日间'}），点击关闭自动`
            : '点击开启自动模式（跟随酒馆明暗主题）';
    }
    const manualBtn = modalOverlay.querySelector('#stbs-theme-manual');
    if (manualBtn) {
        manualBtn.innerHTML = getSunMoonSvg(eff);
        manualBtn.classList.toggle('is-auto-following', isAuto);
        manualBtn.title = isAuto
            ? `当前自动为${eff === 'dark' ? '夜间' : '日间'}，点击立刻手动切到${eff === 'dark' ? '日间' : '夜间'}`
            : `当前手动${eff === 'dark' ? '夜间' : '日间'}，点击切到${eff === 'dark' ? '日间' : '夜间'}`;
    }

    // 同步总开关
    const mt = modalOverlay.querySelector('#stbs-master-toggle');
    if (mt) {
        mt.classList.toggle('is-off', !s.enabled);
        mt.innerHTML = `<span class="stbs-mt-dot"></span><span>${s.enabled ? '已开启' : '已关闭'}</span>`;
    }

    // 同步桌面顶栏与手机底栏主 Tab
    modalOverlay.querySelectorAll('[data-main]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.main === activeMainTab);
    });

    // 渲染当前主 Tab 的二级分段胶囊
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

    // 渲染左侧当前子页面，保持滚动位不跳顶
    const body = modalOverlay.querySelector('#stbs-m-body');
    const prevScroll = resetScroll ? 0 : body.scrollTop;
    body.innerHTML = '';

    if (activeMainTab === 'visual') {
        if (currentSub === 'base') renderVisualBaseSub(body);
        else if (currentSub === 'motion') renderVisualMotionSub(body);
        else if (currentSub === 'styles') renderVisualStylesSub(body);
        else if (currentSub === 'palettes') renderVisualPalettesSub(body);
    } else if (activeMainTab === 'rules') {
        if (currentSub === 'prompt') renderRulesPromptSub(body);
        else if (currentSub === 'dlg') renderRulesSingleGroupSub(body, '💬 对白规则组（可同时开启多条）', 'dialogueRules', '对白');
        else if (currentSub === 'tht') renderRulesSingleGroupSub(body, '☁️ 心声规则组（可同时开启多条）', 'thoughtRules', '心声');
        else if (currentSub === 'block_test') renderRulesBlockAndTestSub(body);
    } else if (activeMainTab === 'chars') {
        if (currentSub === 'list') renderCharsListSub(body);
        else if (currentSub === 'mood') renderCharsMoodSub(body);
        else if (currentSub === 'gender') renderCharsGenderSub(body);
    } else if (activeMainTab === 'ai') {
        if (currentSub === 'model') renderAiModelHubSub(body);
        else if (currentSub === 'style') renderAiStyleSub(body);
        else if (currentSub === 'palette') renderAiPaletteSub(body);
        else if (currentSub === 'format') renderAiFormatSub(body);
    }

    body.scrollTop = prevScroll;
    renderLiveCanvas();
}

/* ==========================================================================
 * 5. 右侧常驻实时聊天预览画布
 * ========================================================================== */
function renderLiveCanvas() {
    if (!modalOverlay) return;
    const body = modalOverlay.querySelector('#stbs-canvas-body');
    const titleEl = modalOverlay.querySelector('#stbs-canvas-title');
    const swapBtn = modalOverlay.querySelector('#stbs-canvas-swap-pal');
    if (!body) return;

    const s = getSettings();
    const effMode = getEffectiveThemeMode();
    const isAiStylePreview = activeMainTab === 'ai' && activeSubByMain.ai === 'style' && Boolean(aiStyleDraft);

    body.innerHTML = '';

    if (isAiStylePreview) {
        injectCustomStylesCss(aiStyleDraft);
        titleEl.textContent = `✨ 试穿预览：${aiStyleDraft.name}`;
        swapBtn.style.display = 'inline-flex';
        const allPalettes = getAllPalettes();
        const pal = allPalettes[aiStylePreviewPaletteIdx % Math.max(1, allPalettes.length)];
        const makeTryOn = (type, name, mood, text) => {
            const el = buildBubbleElement({ type, rawName: name, rawMood: mood, bodyText: text, themeMode: effMode });
            el.className = el.className.replace(/stbs-style-[^\s]+/, 'stbs-style-__preview__');
            if (pal) {
                const c = pal[effMode] || pal.dark;
                el.style.setProperty('--stbs-bg', c.bg);
                el.style.setProperty('--stbs-bg2', c.bg2 || c.bg);
                el.style.setProperty('--stbs-text', c.text);
                el.style.setProperty('--stbs-border', c.border);
                el.style.setProperty('--stbs-accent', c.accent);
                el.style.setProperty('--stbs-av-bg', c.avatarBg);
                el.style.setProperty('--stbs-av-text', c.avatarText || '#1e1e2e');
            }
            return el;
        };
        const tip = document.createElement('div');
        tip.className = 'stbs-canvas-narr';
        tip.textContent = `当前试穿色组：${pal?.name || '默认'}（${effMode === 'dark' ? '夜间' : '日间'}）`;
        body.appendChild(tip);
        body.appendChild(makeTryOn('dialogue', '林晚', '温柔', '这是 AI 刚为你生成的样式试穿效果，点上方按钮可切不同色组验收。'));
        body.appendChild(makeTryOn('thought', '沈砚', '若有所思', '心声状态下依然自动保留虚线轮廓、思考小点与呼吸暗涌。'));
        return;
    }

    injectCustomStylesCss();
    titleEl.textContent = `🖼️ 实时聊天画布 · ${effMode === 'dark' ? '🌙 夜间' : '☀️ 日间'}${s.enabled ? '' : '（已暂停）'}`;
    swapBtn.style.display = 'none';

    const narr = document.createElement('div');
    narr.className = 'stbs-canvas-narr';
    narr.textContent = '雨点敲打着酒馆的木门，炉火在壁炉里发出轻微的噼啪声。';
    body.appendChild(narr);

    body.appendChild(buildBubbleElement({
        type: 'dialogue',
        rawName: '林晚',
        rawMood: '温柔',
        bodyText: '外面雨这么大，快进来烤烤火吧。左侧任意调节都会在这里实时生效。',
        themeMode: effMode,
    }));
    body.appendChild(buildBubbleElement({
        type: 'thought',
        rawName: '沈砚',
        rawMood: '警觉',
        bodyText: '门外的脚步声停在第三级台阶……不是普通客人。',
        themeMode: effMode,
    }));
    body.appendChild(buildBubbleElement({
        type: 'dialogue',
        rawName: '苏念',
        rawMood: '欣喜',
        bodyText: '太好了！刚切换的色卡和动效一眼就能看出差别。',
        themeMode: effMode,
    }));
}

/** 渲染各 AI 工坊顶部的统一紧凑状态条（彻底消灭重复 API 表单） */
function createAiStatusBanner() {
    const summary = getAiConfigSummary();
    const div = document.createElement('div');
    div.className = 'stbs-ai-banner';
    div.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:2px; min-width:0;">
            <span>
                <span class="${summary.ready ? 'stbs-status-ok' : 'stbs-status-err'}">${summary.ready ? '● 已就绪' : '● 未配置'}</span>
                · <b>${escapeHtml(summary.label)}</b>
            </span>
            <span class="stbs-muted" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(summary.detail)}</span>
        </div>
        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-go-model-hub">🔌 切换 / 测试模型</button>
    `;
    div.querySelector('#stbs-go-model-hub').onclick = () => navigateTo('ai', 'model');
    return div;
}

/* ==========================================================================
 * 6. 主页一：🎨 视觉（base / motion / styles / palettes）
 * ========================================================================== */
function renderVisualBaseSub(body) {
    const s = getSettings();
    const styles = getAllStyles();

    const baseCard = document.createElement('div');
    baseCard.className = 'stbs-card';
    baseCard.innerHTML = `
        <div class="stbs-card-title">
            <span>⚙️ 基础外观与交互</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-cfg-export">导出全量配置</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-cfg-import">导入全量配置</button>
            </div>
        </div>
        <div class="stbs-grid-2">
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-enabled" ${s.enabled ? 'checked' : ''} /> 启用气泡美化渲染</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-fab" ${s.fabVisible ? 'checked' : ''} /> 显示可拖拽悬浮按钮</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-user-right" ${s.alignUserRight ? 'checked' : ''} /> {{user}} 角色气泡靠右对齐</label>
            <div class="stbs-row">
                <span style="font-size:12px; color:var(--stbs-ui-muted);">心声头像风格</span>
                <select class="stbs-select" id="stbs-opt-tstyle" style="width:auto; min-width:146px;">
                    <option value="quiet" ${(s.thoughtAvatarStyle || 'quiet') === 'quiet' ? 'selected' : ''}>静谧虚影（默认推荐）</option>
                    <option value="breathe" ${s.thoughtAvatarStyle === 'breathe' ? 'selected' : ''}>轻柔呼吸（微光脉动）</option>
                    <option value="minimal" ${s.thoughtAvatarStyle === 'minimal' ? 'selected' : ''}>极简留白（无尾巴）</option>
                </select>
            </div>
        </div>
        <div class="stbs-muted">提示：日/夜与「自动」模式已固定在右上角随时一键切换；悬浮球隐藏后仍可从聊天栏魔法棒打开本面板。</div>
    `;
    body.appendChild(baseCard);

    baseCard.querySelector('#stbs-opt-enabled').onchange = (e) => {
        s.enabled = e.target.checked;
        saveSettings(); syncFabVisibility(); onRerenderAll(); renderModalContent();
    };
    baseCard.querySelector('#stbs-opt-fab').onchange = (e) => {
        s.fabVisible = e.target.checked; saveSettings(); syncFabVisibility();
    };
    baseCard.querySelector('#stbs-opt-user-right').onchange = (e) => {
        s.alignUserRight = e.target.checked; saveSettings(); onRerenderAll(); renderModalContent();
    };
    baseCard.querySelector('#stbs-opt-tstyle').onchange = (e) => {
        s.thoughtAvatarStyle = e.target.value;
        saveSettings(); onRerenderAll(); renderModalContent();
        const tLabels = { quiet: '静谧虚影（虚线+三点尾巴）', breathe: '轻柔呼吸（外扩脉冲光环）', minimal: '极简留白（细圈无尾巴）' };
        notify(`心声头像风格已切换：${tLabels[s.thoughtAvatarStyle] || s.thoughtAvatarStyle}`);
    };
    baseCard.querySelector('#stbs-cfg-export').onclick = () => {
        downloadJson('ST-BubbleSkin-config.json', exportSettingsBundle());
        notify('已导出全量配置 JSON');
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
                notify('配置导入成功', 'success');
            } catch (err) {
                notify(`导入失败：${err.message}`, 'error');
            }
        };
        inp.click();
    };

    const SCENE_PRESETS = [
        { id: 'omni', name: '✨ 万相・全库随机', desc: '启用全部样式与色组，百花齐放', enableStyles: null, dlgMotion: 'breathe', thtMotion: 'undercurrent' },
        { id: 'sujian', name: '🍃 素笺・清光文艺', desc: '圆泡/书简/骑边/折角/素线/玻璃 + 轻呼吸', enableStyles: ['pill', 'letter-center', 'edge-rider', 'folded', 'minimal-line', 'glass'], dlgMotion: 'breathe', thtMotion: 'mist' },
        { id: 'yelan', name: '🌃 夜澜・赛博浮光', desc: '霓虹/玻璃/卡片/渐变/骑边 + 掠光暗波', enableStyles: ['neon', 'glass', 'card', 'gradient', 'edge-rider', 'terminal-cli', 'chamfer-cut'], dlgMotion: 'sheen', thtMotion: 'undercurrent' },
        { id: 'gujuan', name: '📜 古卷・宋韵印笺', desc: '古卷宋体/云锦/侧署竖排/书简/折角/邮票 + 涟漪', enableStyles: ['scroll-ornate', 'scroll', 'rail-left', 'letter-center', 'folded', 'stamp', 'xuan-seal'], dlgMotion: 'halo', thtMotion: 'ripple' },
    ];
    const sceneCard = document.createElement('div');
    sceneCard.className = 'stbs-card';
    sceneCard.innerHTML = `
        <div class="stbs-card-title">
            <span>🎭 一键场景主题套组</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-global-reroll-top">🎲 全员重摇</button>
        </div>
        <div class="stbs-grid-2">
            ${SCENE_PRESETS.map((sc) => `
                <button type="button" class="stbs-btn ${s.activeScenePreset === sc.id ? 'stbs-btn-primary' : ''} stbs-scene-btn" data-id="${escapeHtml(sc.id)}" style="text-align:left; display:flex; flex-direction:column; gap:2px; padding:9px 11px;">
                    <span style="font-weight:800;">${escapeHtml(sc.name)}</span>
                    <span style="font-size:11px; opacity:0.84; font-weight:400; white-space:normal;">${escapeHtml(sc.desc)}</span>
                </button>
            `).join('')}
        </div>
    `;
    body.appendChild(sceneCard);

    sceneCard.querySelectorAll('.stbs-scene-btn').forEach((btn) => {
        btn.onclick = () => {
            const sc = SCENE_PRESETS.find((x) => x.id === btn.dataset.id);
            if (!sc) return;
            s.activeScenePreset = sc.id;
            if (!sc.enableStyles) s.disabledStyles = [];
            else {
                const allow = new Set(sc.enableStyles);
                s.disabledStyles = styles.map((x) => x.id).filter((id) => !allow.has(id));
            }
            s.motion.dialogueMode = 'global';
            s.motion.thoughtMode = 'global';
            s.motion.dialogueMotion = sc.dlgMotion;
            s.motion.thoughtMotion = sc.thtMotion;
            saveSettings(); syncMotionRootClasses(); onRerenderAll(); renderModalContent();
            notify(`已切换场景主题：${sc.name}`, 'success');
        };
    });
    sceneCard.querySelector('#stbs-global-reroll-top').onclick = () => {
        s.globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('🎲 已全员重摇（已手动锁定的角色保持不变）', 'success');
    };
}

function renderVisualMotionSub(body) {
    const s = getSettings();
    const m = s.motion;
    const motions = getAllMotions();
    const motionOptHtml = (selected) => motions.map((mt) =>
        `<option value="${escapeHtml(mt.id)}" ${selected === mt.id ? 'selected' : ''}>${escapeHtml(mt.name)} · ${mt.group === 'thought' ? '心声系' : '对白系'}</option>`,
    ).join('');

    const motionCard = document.createElement('div');
    motionCard.className = 'stbs-card';
    motionCard.innerHTML = `
        <div class="stbs-card-title">
            <span>🌊 气泡动效控制（正交层 · 自动随色卡与样式气质微调）</span>
            <select class="stbs-select" id="stbs-m-intensity" style="width:auto; min-width:124px;">
                <option value="soft" ${m.intensity === 'soft' ? 'selected' : ''}>强度：轻柔(推荐)</option>
                <option value="normal" ${m.intensity === 'normal' ? 'selected' : ''}>强度：标准</option>
                <option value="vivid" ${m.intensity === 'vivid' ? 'selected' : ''}>强度：醒目</option>
            </select>
        </div>
        <div class="stbs-muted">按角色自动错峰相位防齐步走；古风/纸质自动收敛缩放，玻璃/霓虹更通透，未来新增任意色卡和 AI 样式无缝兼容。</div>
        <div class="stbs-grid-2">
            <div class="stbs-rule-item">
                <label class="stbs-switch" style="font-weight:700;">
                    <input type="checkbox" id="stbs-m-dlg-on" ${m.dialogueEnabled ? 'checked' : ''} /> 💬 开启对白动效
                </label>
                <select class="stbs-select" id="stbs-m-dlg-mode">
                    <option value="global" ${m.dialogueMode === 'global' ? 'selected' : ''}>分配：所有对白全局统一</option>
                    <option value="per_character" ${m.dialogueMode === 'per_character' ? 'selected' : ''}>分配：按角色随机（同人稳定）</option>
                </select>
                <select class="stbs-select" id="stbs-m-dlg-pick" style="display:${m.dialogueMode === 'global' ? 'block' : 'none'};">
                    ${motionOptHtml(m.dialogueMotion)}
                </select>
            </div>
            <div class="stbs-rule-item">
                <label class="stbs-switch" style="font-weight:700;">
                    <input type="checkbox" id="stbs-m-tht-on" ${m.thoughtEnabled ? 'checked' : ''} /> ☁️ 开启心声动效
                </label>
                <select class="stbs-select" id="stbs-m-tht-mode">
                    <option value="global" ${m.thoughtMode === 'global' ? 'selected' : ''}>分配：所有心声全局统一</option>
                    <option value="per_character" ${m.thoughtMode === 'per_character' ? 'selected' : ''}>分配：按角色随机（同人稳定）</option>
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
    motionCard.querySelector('#stbs-m-intensity').onchange = (e) => { m.intensity = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-dlg-on').onchange = (e) => { m.dialogueEnabled = e.target.checked; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-tht-on').onchange = (e) => { m.thoughtEnabled = e.target.checked; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-dlg-mode').onchange = (e) => { m.dialogueMode = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-tht-mode').onchange = (e) => { m.thoughtMode = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-dlg-pick').onchange = (e) => { m.dialogueMotion = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-tht-pick').onchange = (e) => { m.thoughtMotion = e.target.value; onMotionChanged(); };

    // 动效图鉴速览（方便直观挑）
    const guideCard = document.createElement('div');
    guideCard.className = 'stbs-card';
    guideCard.innerHTML = `
        <div class="stbs-card-title"><span>📚 7 款内置动效速览</span></div>
        <div class="stbs-grid-2">
            ${motions.map((mt) => `
                <div class="stbs-palette-item">
                    <div class="stbs-row">
                        <b>${escapeHtml(mt.name)}</b>
                        <span class="stbs-muted">${mt.group === 'thought' ? '☁️ 心声系' : '💬 对白系'}</span>
                    </div>
                    <div class="stbs-muted">${escapeHtml(mt.desc || '')}</div>
                </div>
            `).join('')}
        </div>
    `;
    body.appendChild(guideCard);
}

function renderVisualStylesSub(body) {
    const s = getSettings();
    const styles = getAllStyles();
    const disabledStyles = new Set(s.disabledStyles || []);

    const styleCard = document.createElement('div');
    styleCard.className = 'stbs-card';
    styleCard.innerHTML = `
        <div class="stbs-card-title">
            <span>✨ 气泡样式池（共 ${styles.length} 款）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-go-ai-style">🤖 AI 生成新样式</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-open-style-hub">🌐 在线选样式</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-style-export">导出自定义</button>
            </div>
        </div>
        <div id="stbs-style-hub-slot"></div>
        <div class="stbs-grid-2">
            ${styles.map((st) => `
                <div class="stbs-palette-item ${disabledStyles.has(st.id) ? 'disabled' : ''}">
                    <div class="stbs-row">
                        <label class="stbs-switch" style="font-weight:700; flex:1;">
                            <input type="checkbox" class="stbs-style-toggle" data-id="${escapeHtml(st.id)}" ${!disabledStyles.has(st.id) ? 'checked' : ''} />
                            <span>${escapeHtml(st.name)}</span>
                        </label>
                        ${st.isCustom ? `<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-style-del" data-id="${escapeHtml(st.id)}">删</button>` : ''}
                    </div>
                    <div class="stbs-muted">${escapeHtml(st.badge)} · ${escapeHtml(st.desc)}</div>
                </div>
            `).join('')}
        </div>
    `;
    body.appendChild(styleCard);

    styleCard.querySelector('#stbs-go-ai-style').onclick = () => navigateTo('ai', 'style');
    styleCard.querySelectorAll('.stbs-style-toggle').forEach((chk) => {
        chk.onchange = () => {
            const set = new Set(s.disabledStyles || []);
            if (chk.checked) set.delete(chk.dataset.id); else set.add(chk.dataset.id);
            s.disabledStyles = Array.from(set);
            saveSettings(); onRerenderAll(); renderModalContent();
        };
    });
    styleCard.querySelectorAll('.stbs-style-del').forEach((btn) => {
        btn.onclick = () => {
            deleteCustomStyleRecipe(btn.dataset.id);
            onRerenderAll(); renderModalContent();
            notify('已删除自定义样式');
        };
    });
    styleCard.querySelector('#stbs-style-export').onclick = () => {
        if (!s.customStyles || s.customStyles.length === 0) return notify('当前还没有自定义/AI 生成的样式可导出', 'warning');
        downloadJson('ST-BubbleSkin-custom-styles.json', exportCustomStylesJson());
        notify('已导出自定义样式 JSON');
    };
    styleCard.querySelector('#stbs-open-style-hub').onclick = () => {
        const slot = styleCard.querySelector('#stbs-style-hub-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        renderRemoteStyleBrowser(slot);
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
            <span>🎨 角色色组池（共 ${palettes.length} 套 · 当前：${effMode === 'dark' ? '夜间' : '日间'}）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-go-ai-pal">🤖 AI 生成色卡</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-open-pal-hub">🌐 开源色卡库</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pal-import">导入本地</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pal-export">导出</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pal-reset">重置内置</button>
            </div>
        </div>
        <div id="stbs-pal-hub-slot"></div>
        <div id="stbs-pal-warn"></div>
        <div class="stbs-grid-2" id="stbs-pal-list"></div>
    `;
    body.appendChild(palCard);

    palCard.querySelector('#stbs-go-ai-pal').onclick = () => navigateTo('ai', 'palette');
    palCard.querySelector('#stbs-open-pal-hub').onclick = () => {
        const slot = palCard.querySelector('#stbs-pal-hub-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        renderRemotePaletteBrowser(slot, effMode);
    };

    const listEl = palCard.querySelector('#stbs-pal-list');
    palettes.forEach((p) => {
        const c = p[effMode] || p.dark;
        const item = document.createElement('div');
        item.className = `stbs-palette-item ${p.enabled ? '' : 'disabled'}`;
        item.innerHTML = `
            <div class="stbs-row">
                <span style="font-weight:700;">${escapeHtml(p.name)} <span class="stbs-muted">${p.isBuiltin ? '内置' : '自定义'}</span></span>
                <div style="display:flex; gap:5px; align-items:center;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-pal-edit">编辑</button>
                    ${!p.isBuiltin ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-pal-del">删</button>' : ''}
                    <input type="checkbox" class="stbs-pal-toggle" ${p.enabled ? 'checked' : ''} title="启用/禁用此色组" />
                </div>
            </div>
            <div class="stbs-swatches">
                <span class="stbs-swatch" style="background:${escapeHtml(c.bg)}" title="底色 ${escapeHtml(c.bg)}"></span>
                <span class="stbs-swatch" style="background:${escapeHtml(c.text)}" title="正文色 ${escapeHtml(c.text)}"></span>
                <span class="stbs-swatch" style="background:${escapeHtml(c.border)}" title="边框色 ${escapeHtml(c.border)}"></span>
                <span class="stbs-swatch" style="background:${escapeHtml(c.accent)}" title="装饰色 ${escapeHtml(c.accent)}"></span>
                <span class="stbs-swatch" style="background:${escapeHtml(c.avatarBg)}" title="头像底色 ${escapeHtml(c.avatarBg)}"></span>
                <span class="stbs-muted" style="margin-left:auto;">${escapeHtml(p.id)}</span>
            </div>
        `;
        item.querySelector('.stbs-pal-toggle').onchange = (ev) => {
            const set = new Set(s.disabledPalettes || []);
            if (ev.target.checked) set.delete(p.id); else set.add(p.id);
            s.disabledPalettes = Array.from(set);
            saveSettings(); onRerenderAll(); renderModalContent();
        };
        item.querySelector('.stbs-pal-edit').onclick = () => openPaletteEditor(p, effMode);
        const delBtn = item.querySelector('.stbs-pal-del');
        if (delBtn) {
            delBtn.onclick = () => {
                s.customPalettes = (s.customPalettes || []).filter((x) => x.id !== p.id);
                saveSettings(); onRerenderAll(); renderModalContent();
            };
        }
        listEl.appendChild(item);
    });

    palCard.querySelector('#stbs-pal-export').onclick = () => {
        downloadJson('ST-BubbleSkin-palettes.json', exportPalettePackJson());
        notify('已导出色卡池 JSON');
    };
    palCard.querySelector('#stbs-pal-reset').onclick = () => {
        s.editedBuiltinPalettes = {};
        s.disabledPalettes = [];
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('已恢复内置色组默认配色');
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
                const existingCustom = s.customPalettes || [];
                for (const item of arr) {
                    const check = validatePalette(item);
                    if (!check.valid) {
                        warnings.push(`跳过无效条目 (${item?.name || item?.id || '未知'}): ${check.errors.join('；')}`);
                        continue;
                    }
                    warnings.push(...check.warnings);
                    const normPal = normalizeImportedPalette(item);
                    const idx = existingCustom.findIndex((x) => x.id === normPal.id);
                    if (idx >= 0) existingCustom[idx] = normPal; else existingCustom.push(normPal);
                    imported++;
                }
                s.customPalettes = existingCustom;
                saveSettings(); onRerenderAll(); renderModalContent();
                if (warnings.length > 0) {
                    const warnBox = modalOverlay?.querySelector('#stbs-pal-warn');
                    if (warnBox) {
                        warnBox.innerHTML = `<div class="stbs-warn-box"><b>⚠️ 已导入 ${imported} 套色组，但有对比度提醒（不阻塞使用）：</b><br>${warnings.map(escapeHtml).join('<br>')}</div>`;
                    }
                    notify(`已导入 ${imported} 套色组（含 ${warnings.length} 条警告）`, 'warning');
                } else {
                    notify(`成功导入 ${imported} 套色组`, 'success');
                }
            } catch (err) {
                notify(`色卡 JSON 解析失败：${err.message}`, 'error');
            }
        };
        inp.click();
    };
}

function openPaletteEditor(palette, mode) {
    const s = getSettings();
    const c = palette[mode] || palette.dark;
    const editor = document.createElement('div');
    editor.className = 'stbs-card';
    editor.style.borderColor = '#8b5cf6';
    editor.innerHTML = `
        <div class="stbs-card-title">
            <span>✏️ 编辑色组：${escapeHtml(palette.name)}（${mode === 'dark' ? '夜间' : '日间'}）</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ed-cancel">取消</button>
        </div>
        <div class="stbs-grid-3">
            <label>气泡底色 <input type="color" id="stbs-ed-bg" value="${escapeHtml(c.bg)}" /></label>
            <label>副底色(渐变) <input type="color" id="stbs-ed-bg2" value="${escapeHtml(c.bg2 || c.bg)}" /></label>
            <label>正文色 <input type="color" id="stbs-ed-text" value="${escapeHtml(c.text)}" /></label>
            <label>边框色 <input type="color" id="stbs-ed-border" value="${escapeHtml(c.border)}" /></label>
            <label>装饰/姓名色 <input type="color" id="stbs-ed-accent" value="${escapeHtml(c.accent)}" /></label>
            <label>头像底色 <input type="color" id="stbs-ed-avbg" value="${escapeHtml(c.avatarBg)}" /></label>
        </div>
        <div class="stbs-row">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ed-save">保存此配色</button>
        </div>
    `;
    const body = modalOverlay.querySelector('#stbs-m-body');
    body.prepend(editor);
    body.scrollTop = 0;

    editor.querySelector('#stbs-ed-cancel').onclick = () => editor.remove();
    editor.querySelector('#stbs-ed-save').onclick = () => {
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
            if (!s.editedBuiltinPalettes) s.editedBuiltinPalettes = {};
            const prev = s.editedBuiltinPalettes[palette.id] || {};
            s.editedBuiltinPalettes[palette.id] = { ...prev, [mode]: updatedMode };
        } else {
            s.customPalettes = (s.customPalettes || []).map((x) => (x.id === palette.id ? { ...x, [mode]: updatedMode } : x));
        }
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('色组已保存', 'success');
    };
}

function renderRemotePaletteBrowser(slot, effMode) {
    const s = getSettings();
    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>🌐 开源色卡库浏览器（点选默认源或贴入任意 JSON 地址）</b>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ph-close">收起</button>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                ${BUILTIN_PALETTE_SOURCES.map((src) => `
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-ph-src" data-url="${escapeHtml(src.url)}" data-fb="${escapeHtml(src.localFallback || '')}">
                        ${escapeHtml(src.name)}
                    </button>
                `).join('')}
            </div>
            <div class="stbs-row">
                <input class="stbs-input" id="stbs-ph-url" placeholder="输入开源色卡 JSON 地址…" style="flex:1; min-width:160px;" />
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ph-fetch">拉取</button>
            </div>
            <div id="stbs-ph-status" class="stbs-muted">点上方任一默认开源源即可勾选单套或多套导入。</div>
            <div id="stbs-ph-results" style="display:none; flex-direction:column; gap:8px;">
                <div class="stbs-row">
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ph-all">全选</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ph-none">取消全选</button>
                    </div>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ph-import-sel">✅ 导入已勾选</button>
                </div>
                <div class="stbs-grid-2" id="stbs-ph-grid" style="max-height:240px; overflow-y:auto;"></div>
            </div>
        </div>
    `;
    let loadedList = [];
    const statusEl = slot.querySelector('#stbs-ph-status');
    const resWrap = slot.querySelector('#stbs-ph-results');
    const gridEl = slot.querySelector('#stbs-ph-grid');
    const urlInput = slot.querySelector('#stbs-ph-url');

    const doLoad = async (url, fallback) => {
        urlInput.value = url;
        statusEl.textContent = '⏳ 正在拉取并解析色卡源…';
        resWrap.style.display = 'none';
        try {
            loadedList = await fetchPaletteSource(url, fallback || null);
            statusEl.textContent = `✅ 已加载 ${loadedList.length} 套色组，请勾选导入：`;
            gridEl.innerHTML = '';
            loadedList.forEach((p, idx) => {
                const c = p[effMode] || p.dark;
                const check = validatePalette(p);
                const el = document.createElement('label');
                el.className = 'stbs-palette-item';
                el.style.cursor = 'pointer';
                el.innerHTML = `
                    <div class="stbs-row">
                        <span style="font-weight:700; display:flex; align-items:center; gap:6px;">
                            <input type="checkbox" class="stbs-ph-chk" data-idx="${idx}" checked />
                            <span>${escapeHtml(p.name)}</span>
                        </span>
                        <span class="stbs-muted">${check.warnings.length > 0 ? '⚠️' : 'AA✓'}</span>
                    </div>
                    <div class="stbs-swatches">
                        <span class="stbs-swatch" style="background:${escapeHtml(c.bg)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.text)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.border)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.accent)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.avatarBg)}"></span>
                    </div>
                `;
                gridEl.appendChild(el);
            });
            resWrap.style.display = 'flex';
        } catch (err) {
            statusEl.textContent = `❌ 拉取失败：${err.message}`;
        }
    };

    slot.querySelector('#stbs-ph-close').onclick = () => { slot.innerHTML = ''; };
    slot.querySelectorAll('.stbs-ph-src').forEach((btn) => { btn.onclick = () => doLoad(btn.dataset.url, btn.dataset.fb); });
    slot.querySelector('#stbs-ph-fetch').onclick = () => doLoad(urlInput.value, null);
    slot.querySelector('#stbs-ph-all').onclick = () => gridEl.querySelectorAll('.stbs-ph-chk').forEach((c) => { c.checked = true; });
    slot.querySelector('#stbs-ph-none').onclick = () => gridEl.querySelectorAll('.stbs-ph-chk').forEach((c) => { c.checked = false; });
    slot.querySelector('#stbs-ph-import-sel').onclick = () => {
        const picked = [];
        gridEl.querySelectorAll('.stbs-ph-chk:checked').forEach((c) => {
            const p = loadedList[Number(c.dataset.idx)];
            if (p) picked.push(p);
        });
        if (picked.length === 0) return notify('请至少勾选 1 套色组', 'warning');
        const custom = s.customPalettes || [];
        let warnCount = 0;
        for (const p of picked) {
            if (validatePalette(p).warnings.length > 0) warnCount++;
            const idx = custom.findIndex((x) => x.id === p.id);
            if (idx >= 0) custom[idx] = p; else custom.push(p);
        }
        s.customPalettes = custom;
        saveSettings(); onRerenderAll(); renderModalContent();
        notify(`已导入 ${picked.length} 套色组${warnCount ? `（其中 ${warnCount} 套有对比度提醒）` : ''}`, 'success');
    };
}

function renderRemoteStyleBrowser(slot) {
    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>🌐 在线气泡样式库（单选/多选一键导入）</b>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-sh-close">收起</button>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                ${BUILTIN_STYLE_SOURCES.map((src) => `
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-sh-src" data-url="${escapeHtml(src.url)}" data-fb="${escapeHtml(src.localFallback || '')}">
                        ${escapeHtml(src.name)}
                    </button>
                `).join('')}
            </div>
            <div class="stbs-row">
                <input class="stbs-input" id="stbs-sh-url" placeholder="输入样式包 JSON 地址…" style="flex:1; min-width:160px;" />
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-sh-fetch">拉取</button>
            </div>
            <div id="stbs-sh-status" class="stbs-muted">点上方默认样式包或贴入自定义样式 JSON URL 即可勾选导入。</div>
            <div id="stbs-sh-results" style="display:none; flex-direction:column; gap:8px;">
                <div class="stbs-row">
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-sh-all">全选</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-sh-none">取消全选</button>
                    </div>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-sh-import-sel">✅ 导入已勾选</button>
                </div>
                <div class="stbs-grid-2" id="stbs-sh-grid" style="max-height:220px; overflow-y:auto;"></div>
            </div>
        </div>
    `;
    let loaded = [];
    const statusEl = slot.querySelector('#stbs-sh-status');
    const resWrap = slot.querySelector('#stbs-sh-results');
    const gridEl = slot.querySelector('#stbs-sh-grid');
    const urlInput = slot.querySelector('#stbs-sh-url');

    const doLoad = async (url, fallback) => {
        urlInput.value = url;
        statusEl.textContent = '⏳ 正在拉取样式包…';
        resWrap.style.display = 'none';
        try {
            loaded = await fetchStyleSource(url, fallback || null);
            statusEl.textContent = `✅ 已加载 ${loaded.length} 款样式，请勾选导入：`;
            gridEl.innerHTML = '';
            loaded.forEach((st, idx) => {
                const el = document.createElement('label');
                el.className = 'stbs-palette-item';
                el.style.cursor = 'pointer';
                el.innerHTML = `
                    <span style="font-weight:700; display:flex; align-items:center; gap:6px;">
                        <input type="checkbox" class="stbs-sh-chk" data-idx="${idx}" checked />
                        <span>${escapeHtml(st.name)}</span>
                    </span>
                    <div class="stbs-muted">${escapeHtml(st.desc)}</div>
                `;
                gridEl.appendChild(el);
            });
            resWrap.style.display = 'flex';
        } catch (err) {
            statusEl.textContent = `❌ 拉取失败：${err.message}`;
        }
    };

    slot.querySelector('#stbs-sh-close').onclick = () => { slot.innerHTML = ''; };
    slot.querySelectorAll('.stbs-sh-src').forEach((btn) => { btn.onclick = () => doLoad(btn.dataset.url, btn.dataset.fb); });
    slot.querySelector('#stbs-sh-fetch').onclick = () => doLoad(urlInput.value, null);
    slot.querySelector('#stbs-sh-all').onclick = () => gridEl.querySelectorAll('.stbs-sh-chk').forEach((c) => { c.checked = true; });
    slot.querySelector('#stbs-sh-none').onclick = () => gridEl.querySelectorAll('.stbs-sh-chk').forEach((c) => { c.checked = false; });
    slot.querySelector('#stbs-sh-import-sel').onclick = () => {
        let count = 0;
        gridEl.querySelectorAll('.stbs-sh-chk:checked').forEach((c) => {
            const st = loaded[Number(c.dataset.idx)];
            if (st) { saveCustomStyleRecipe(st); count++; }
        });
        if (count === 0) return notify('请至少勾选 1 款样式', 'warning');
        onRerenderAll(); renderModalContent();
        notify(`成功导入 ${count} 款气泡样式`, 'success');
    };
}

/* ==========================================================================
 * 7. 主页二：🧩 规则（prompt / dlg / tht / block_test）
 * ========================================================================== */
function triggerRuleReparse() {
    saveSettings();
    const ctx = globalThis.SillyTavern?.getContext?.();
    if (ctx && typeof ctx.reloadCurrentChat === 'function') ctx.reloadCurrentChat();
    else onRerenderAll();
}

function renderRulesPromptSub(body) {
    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>📋 默认格式规则提示词</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-copy-def-prompt">📋 一键复制</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-go-ai-format">🤖 AI 定制新格式</button>
            </div>
        </div>
        <div class="stbs-muted">直接复制下方提示词贴进酒馆系统预设或作者注释即可生效；如需兼容其他角色卡格式，点「🤖 AI 定制新格式」一键生成提示词并自动写入正则规则。</div>
        <textarea class="stbs-textarea" readonly style="min-height:220px;">${escapeHtml(DEFAULT_FORMAT_PROMPT)}</textarea>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-copy-def-prompt').onclick = async () => {
        const ok = await copyTextToClipboard(DEFAULT_FORMAT_PROMPT);
        notify(ok ? '已复制默认格式提示词' : '复制失败，请手动全选下方文本框复制', ok ? 'success' : 'warning');
    };
    card.querySelector('#stbs-go-ai-format').onclick = () => navigateTo('ai', 'format');
}

function renderRulesSingleGroupSub(body, title, groupKey, badge) {
    const s = getSettings();
    const rg = s.ruleGroups;
    const list = rg[groupKey] || [];

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>${title}</span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-add-rule">+ 新增${badge}规则</button>
        </div>
        <div class="stbs-muted">可同时开启多条规则兼容新旧角色卡（无姓名/无心情/纯「」与双引号均可自动补全）。</div>
    `;

    list.forEach((r) => {
        const el = document.createElement('div');
        el.className = 'stbs-rule-item';
        el.innerHTML = `
            <div class="stbs-row">
                <label class="stbs-switch"><input type="checkbox" ${r.enabled ? 'checked' : ''} /> <b>${escapeHtml(r.name)}</b></label>
                <div style="display:flex; gap:5px;">
                    ${!r.builtin ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-del-rule">删除</button>' : '<span class="stbs-muted">内置</span>'}
                </div>
            </div>
            ${r.desc ? `<div class="stbs-muted">${escapeHtml(r.desc)}</div>` : ''}
            <div class="stbs-code-line">${escapeHtml(r.pattern)}</div>
            <div class="stbs-muted">捕获组：姓名 #${r.nameGroup || 0} ｜ 心情 #${r.moodGroup || 0}（0=无）｜ 正文 #${r.bodyGroup || 0}</div>
        `;
        el.querySelector('input').onchange = (e) => { r.enabled = e.target.checked; triggerRuleReparse(); };
        const delBtn = el.querySelector('.stbs-del-rule');
        if (delBtn) {
            delBtn.onclick = () => {
                rg[groupKey] = list.filter((x) => x.id !== r.id);
                saveSettings(); onRerenderAll(); renderModalContent();
            };
        }
        card.appendChild(el);
    });

    card.querySelector('.stbs-add-rule').onclick = () => {
        if (card.querySelector('#stbs-add-rule-form')) return;
        const form = document.createElement('div');
        form.id = 'stbs-add-rule-form';
        form.className = 'stbs-rule-item';
        form.style.borderColor = '#8b5cf6';
        form.innerHTML = `
            <div class="stbs-row">
                <b>新增${badge}匹配规则</b>
                <select class="stbs-select" id="r-mode" style="width:auto; min-width:170px;">
                    <option value="human">✨ 人话模板（免写正则）</option>
                    <option value="regex">⚙️ 高级正则模式</option>
                </select>
            </div>
            <input class="stbs-input" id="r-name" placeholder="规则名称，例如：古风言念格式" />
            <div id="r-human-box" style="display:flex; flex-direction:column; gap:6px;">
                <input class="stbs-input" id="r-tpl" placeholder="人话模板，如：【言|{name}|{mood}|{text}】 或 <对话|{name}|{text}>" />
                <div class="stbs-muted">占位符：{name} 姓名（可省）、{mood} 心情（可省）、{text} 正文（必填）；自动兼容全半角与漏闭合括号。</div>
            </div>
            <div id="r-regex-box" style="display:none; flex-direction:column; gap:6px;">
                <input class="stbs-input" id="r-pat" placeholder="正则表达式，例如：^\\【(.+?)\\】\\s*(.+)$" />
                <div class="stbs-grid-3">
                    <label>姓名组号 <input type="number" min="0" class="stbs-input" id="r-ng" value="1" /></label>
                    <label>心情组号(0无) <input type="number" min="0" class="stbs-input" id="r-mg" value="0" /></label>
                    <label>正文组号 <input type="number" min="1" class="stbs-input" id="r-bg" value="2" /></label>
                </div>
            </div>
            <div style="display:flex; gap:8px;">
                <button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" id="r-save">保存并启用</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="r-cancel">取消</button>
            </div>
        `;
        card.insertBefore(form, card.children[2] || null);
        const modeSel = form.querySelector('#r-mode');
        modeSel.onchange = () => {
            const isHuman = modeSel.value === 'human';
            form.querySelector('#r-human-box').style.display = isHuman ? 'flex' : 'none';
            form.querySelector('#r-regex-box').style.display = isHuman ? 'none' : 'flex';
        };
        form.querySelector('#r-cancel').onclick = () => form.remove();
        form.querySelector('#r-save').onclick = () => {
            const name = form.querySelector('#r-name').value.trim();
            if (modeSel.value === 'human') {
                const tpl = form.querySelector('#r-tpl').value.trim();
                if (!tpl) return notify('请填写人话模板，例如：【言|{name}|{text}】', 'warning');
                try {
                    const rule = compileHumanTemplateToRule(tpl, name || `${badge}模板 ${tpl}`);
                    rg[groupKey].push(rule);
                    saveSettings(); onRerenderAll(); renderModalContent();
                    notify(`已添加${badge}规则：${rule.name}`, 'success');
                } catch (err) {
                    notify(`模板错误：${err.message}`, 'error');
                }
                return;
            }
            const pattern = form.querySelector('#r-pat').value.trim();
            if (!name || !pattern) return notify('请填写规则名称与正则表达式', 'warning');
            try { new RegExp(pattern, 'u'); } catch (err) { return notify(`正则语法错误: ${err.message}`, 'error'); }
            rg[groupKey].push({
                id: `custom-${Date.now().toString(36)}`,
                name, enabled: true, builtin: false, pattern,
                nameGroup: Number(form.querySelector('#r-ng').value) || 0,
                moodGroup: Number(form.querySelector('#r-mg').value) || 0,
                bodyGroup: Number(form.querySelector('#r-bg').value) || 1,
                desc: '用户自定义规则',
            });
            saveSettings(); onRerenderAll(); renderModalContent();
            notify(`已添加${badge}规则：${name}`, 'success');
        };
    };

    body.appendChild(card);
}

function renderRulesBlockAndTestSub(body) {
    const s = getSettings();
    const rg = s.ruleGroups;

    const blockCard = document.createElement('div');
    blockCard.className = 'stbs-card';
    blockCard.innerHTML = `
        <div class="stbs-card-title">
            <span>📦 块级多行规则（支持多行与流式）</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-rules-reset">恢复全部默认规则</button>
        </div>
    `;
    (rg.blockRules || []).forEach((r) => {
        const el = document.createElement('div');
        el.className = 'stbs-rule-item';
        el.innerHTML = `
            <div class="stbs-row">
                <label class="stbs-switch"><input type="checkbox" ${r.enabled ? 'checked' : ''} /> <b>${escapeHtml(r.name)}</b></label>
            </div>
            <div class="stbs-muted">${escapeHtml(r.desc || '')}</div>
            <div class="stbs-code-line">开始: ${escapeHtml(r.openPattern)}</div>
            <div class="stbs-code-line">结束: ${escapeHtml(r.closePattern)}</div>
        `;
        el.querySelector('input').onchange = (e) => { r.enabled = e.target.checked; triggerRuleReparse(); };
        blockCard.appendChild(el);
    });
    blockCard.querySelector('#stbs-rules-reset').onclick = () => {
        s.ruleGroups = createDefaultRuleGroups();
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('已恢复默认规则分组');
    };
    body.appendChild(blockCard);

    const testCard = document.createElement('div');
    testCard.className = 'stbs-card';
    testCard.innerHTML = `
        <div class="stbs-card-title">
            <span>🧪 规则实时测试器</span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-run-test">立即解析</button>
        </div>
        <textarea class="stbs-textarea" id="stbs-test-input">酒馆的木门被推开，雨声灌了进来。
[[BUBBLE|type=对白|name=林晚|mood=温柔]]
这么大的雨，怎么还站在门口？
[[END]]
【心声|沈砚|她应该还没翻到最后一页。】
【对话|知薇|你回来啦。】
「最早无美化老聊天：纯直角引号也能变气泡。」</textarea>
        <div id="stbs-test-out"></div>
    `;
    body.appendChild(testCard);

    const runTest = () => {
        const raw = testCard.querySelector('#stbs-test-input').value;
        const parsed = testParseText(raw, s.ruleGroups);
        const out = testCard.querySelector('#stbs-test-out');
        out.innerHTML = '';
        const mode = getEffectiveThemeMode();
        parsed.forEach((item) => {
            if (item.kind === 'narration') {
                const p = document.createElement('div');
                p.className = 'stbs-muted';
                p.style.padding = '4px 8px';
                p.textContent = `[旁白] ${item.body}`;
                out.appendChild(p);
            } else {
                out.appendChild(buildBubbleElement({
                    type: item.type, rawName: item.name, rawMood: item.mood, bodyText: item.body, themeMode: mode,
                }));
            }
        });
    };
    testCard.querySelector('#stbs-run-test').onclick = runTest;
    runTest();
}

/* ==========================================================================
 * 8. 主页三：🎭 角色（list / mood / gender）
 * ========================================================================== */
function renderCharsListSub(body) {
    const s = getSettings();
    const palettes = getAllPalettes();
    const styles = getAllStyles();
    const motions = getAllMotions();
    const overrides = s.characterOverrides || {};

    const discoveredNames = new Map();
    try {
        document.querySelectorAll('#chat .stbs-bubble[data-stbs-norm]').forEach((el) => {
            const norm = el.dataset.stbsNorm || '';
            const disp = el.dataset.stbsName || norm;
            if (norm && disp !== '未知' && !discoveredNames.has(norm)) discoveredNames.set(norm, disp);
        });
    } catch { /* ignore */ }
    Object.keys(overrides).forEach((norm) => {
        if (norm && !discoveredNames.has(norm)) discoveredNames.set(norm, norm);
    });

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>🎭 角色外观管理（已发现 ${discoveredNames.size} 位）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ch-reroll-all">🎲 全员重摇</button>
                ${s.globalSeedSalt ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ch-reset-salt">恢复默认盐</button>' : ''}
            </div>
        </div>
        <div class="stbs-row">
            <input class="stbs-input" id="stbs-ch-name" placeholder="手动添加未出场角色姓名，如：林晚" style="flex:1; min-width:150px;" />
            <button type="button" class="stbs-btn" id="stbs-ch-add-manual">+ 加入</button>
        </div>
        <div id="stbs-ch-list" style="display:flex; flex-direction:column; gap:8px;"></div>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-ch-reroll-all').onclick = () => {
        s.globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('🎲 已全员重摇（手动锁定的角色保持不变）', 'success');
    };
    const resetSaltBtn = card.querySelector('#stbs-ch-reset-salt');
    if (resetSaltBtn) {
        resetSaltBtn.onclick = () => {
            s.globalSeedSalt = '';
            saveSettings(); onRerenderAll(); renderModalContent();
            notify('已恢复默认全局随机盐');
        };
    }
    card.querySelector('#stbs-ch-add-manual').onclick = () => {
        const norm = normalizeName(card.querySelector('#stbs-ch-name').value.trim());
        if (!norm) return notify('请输入有效的角色姓名', 'warning');
        if (!s.characterOverrides[norm]) s.characterOverrides[norm] = {};
        saveSettings(); renderModalContent();
    };

    const listEl = card.querySelector('#stbs-ch-list');
    if (discoveredNames.size === 0) {
        listEl.innerHTML = '<div class="stbs-muted">当前聊天还没有识别到出场角色；发一条对话或上方手动输入角色名即可锁定外观。</div>';
        return;
    }

    discoveredNames.forEach((displayName, norm) => {
        const ov = overrides[norm] || {};
        const vis = resolveCharacterVisual({ rawName: displayName, isUnknown: false });
        const ensureOv = () => {
            if (!s.characterOverrides[norm]) s.characterOverrides[norm] = {};
            return s.characterOverrides[norm];
        };
        const row = document.createElement('div');
        row.className = 'stbs-rule-item';
        row.innerHTML = `
            <div class="stbs-row">
                <span>
                    <b>${escapeHtml(displayName)}</b>
                    <span class="stbs-muted"> → ${escapeHtml(vis.palette?.name || '')} · ${escapeHtml(vis.style?.name || '')}${ov.rerollSalt ? ` · 重摇#${ov.rerollSalt}` : ''}</span>
                </span>
                <div style="display:flex; gap:5px;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-ov-reroll">🎲 重摇</button>
                    ${overrides[norm] ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-ov-del">清除锁</button>' : ''}
                </div>
            </div>
            <div class="stbs-grid-2">
                <select class="stbs-select stbs-ov-pal">
                    <option value="">色组：自动 (${escapeHtml(vis.palette?.name || '')})</option>
                    ${palettes.map((p) => `<option value="${escapeHtml(p.id)}" ${ov.paletteId === p.id ? 'selected' : ''}>色组：${escapeHtml(p.name)}</option>`).join('')}
                </select>
                <select class="stbs-select stbs-ov-sty">
                    <option value="">样式：自动 (${escapeHtml(vis.style?.name || '')})</option>
                    ${styles.map((st) => `<option value="${escapeHtml(st.id)}" ${ov.styleId === st.id ? 'selected' : ''}>样式：${escapeHtml(st.name)}</option>`).join('')}
                </select>
                <select class="stbs-select stbs-ov-mot">
                    <option value="">对白动效：跟随全局/自动</option>
                    <option value="none" ${ov.dialogueMotion === 'none' ? 'selected' : ''}>对白动效：🔇 静音</option>
                    ${motions.map((mt) => `<option value="${escapeHtml(mt.id)}" ${ov.dialogueMotion === mt.id ? 'selected' : ''}>对白动效：${escapeHtml(mt.name)}</option>`).join('')}
                </select>
                <select class="stbs-select stbs-ov-gen">
                    <option value="">性别：按优先级自动</option>
                    <option value="female" ${ov.gender === 'female' ? 'selected' : ''}>性别：❤️ 女</option>
                    <option value="male" ${ov.gender === 'male' ? 'selected' : ''}>性别：💙 男</option>
                    <option value="unknown" ${ov.gender === 'unknown' ? 'selected' : ''}>性别：🩶 未知</option>
                </select>
            </div>
        `;
        row.querySelector('.stbs-ov-pal').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.paletteId = e.target.value; else delete t.paletteId; saveSettings(); onRerenderAll(); renderModalContent(); };
        row.querySelector('.stbs-ov-sty').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.styleId = e.target.value; else delete t.styleId; saveSettings(); onRerenderAll(); renderModalContent(); };
        row.querySelector('.stbs-ov-mot').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.dialogueMotion = e.target.value; else delete t.dialogueMotion; saveSettings(); onRerenderAll(); renderModalContent(); };
        row.querySelector('.stbs-ov-gen').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.gender = e.target.value; else delete t.gender; saveSettings(); onRerenderAll(); renderModalContent(); };
        row.querySelector('.stbs-ov-reroll').onclick = () => {
            const t = ensureOv();
            delete t.paletteId; delete t.styleId; delete t.dialogueMotion; delete t.thoughtMotion;
            t.rerollSalt = (Number(t.rerollSalt) || 0) + 1;
            saveSettings(); onRerenderAll(); renderModalContent();
        };
        const delBtn = row.querySelector('.stbs-ov-del');
        if (delBtn) {
            delBtn.onclick = () => { delete s.characterOverrides[norm]; saveSettings(); onRerenderAll(); renderModalContent(); };
        }
        listEl.appendChild(row);
    });
}

function renderCharsMoodSub(body) {
    const s = getSettings();
    const buckets = getMoodBuckets();
    const mode = getEffectiveThemeMode();
    const overrides = s.moodOverrides || {};

    const mapCard = document.createElement('div');
    mapCard.className = 'stbs-card';
    mapCard.innerHTML = `
        <div class="stbs-card-title"><span>🎯 手动指定心情词归桶</span></div>
        <div class="stbs-row">
            <input class="stbs-input" id="stbs-mood-word" placeholder="输入心情词，如：病娇 / 吃醋 / 摆烂" style="flex:1; min-width:140px;" />
            <select class="stbs-select" id="stbs-mood-bucket" style="width:auto; min-width:130px;">
                ${buckets.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
            </select>
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-mood-add">添加</button>
        </div>
        <div id="stbs-mood-list" style="display:flex; flex-direction:column; gap:6px;"></div>
    `;
    body.appendChild(mapCard);

    mapCard.querySelector('#stbs-mood-add').onclick = () => {
        const w = normalizeMood(mapCard.querySelector('#stbs-mood-word').value);
        const bid = mapCard.querySelector('#stbs-mood-bucket').value;
        if (!w) return notify('请输入心情词', 'warning');
        s.moodOverrides[w] = bid;
        saveSettings(); onRerenderAll(); renderModalContent();
    };

    const listEl = mapCard.querySelector('#stbs-mood-list');
    const entries = Object.entries(overrides);
    if (entries.length === 0) {
        listEl.innerHTML = '<div class="stbs-muted">暂无手动映射，目前全部由内置语义词根与确定性哈希自动归桶。</div>';
    } else {
        entries.forEach(([word, bid]) => {
            const b = buckets.find((x) => x.id === bid);
            const row = document.createElement('div');
            row.className = 'stbs-row stbs-rule-item';
            row.innerHTML = `
                <span><b>${escapeHtml(word)}</b> → ${escapeHtml(b ? b.name : bid)}</span>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger">删除</button>
            `;
            row.querySelector('button').onclick = () => {
                delete s.moodOverrides[word];
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            listEl.appendChild(row);
        });
    }

    const infoCard = document.createElement('div');
    infoCard.className = 'stbs-card';
    infoCard.innerHTML = `
        <div class="stbs-card-title"><span>💊 8 大情绪家族桶（与角色色组完全解耦）</span></div>
        <div class="stbs-grid-2">
            ${buckets.map((b) => {
                const c = b[mode] || b.dark;
                return `
                    <div class="stbs-palette-item">
                        <div class="stbs-row">
                            <span class="stbs-mood" style="--stbs-mood-bg:${escapeHtml(c.bg)};--stbs-mood-border:${escapeHtml(c.border)};--stbs-mood-text:${escapeHtml(c.text)};">${escapeHtml(b.name)}</span>
                            <span class="stbs-muted">${escapeHtml(b.id)}</span>
                        </div>
                        <div class="stbs-muted">${escapeHtml((b.keywords || []).slice(0, 8).join('、'))}…</div>
                    </div>
                `;
            }).join('')}
        </div>
    `;
    body.appendChild(infoCard);
}

function renderCharsGenderSub(body) {
    const s = getSettings();
    const g = s.gender;
    const chatKey = getCurrentChatKey();
    const curSession = (g.sessionCache && g.sessionCache[chatKey]) || {};

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title"><span>❤️ 三层性别策略与异步补全</span></div>
        <div class="stbs-muted">优先级：全局手动映射 → 角色卡只读元数据 → 会话级记录（按 chatId 隔离）→ 可选异步补全 → 未知灰心。</div>
        <div class="stbs-grid-2">
            <label class="stbs-switch"><input type="checkbox" id="stbs-g-autorec" ${g.autoRecord ? 'checked' : ''} /> 开启会话级自动记录</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-g-ai" ${g.aiInferEnabled ? 'checked' : ''} /> 开启异步模型性别补全（失败静默）</label>
        </div>
        <div id="stbs-g-ai-banner-slot"></div>
        <div style="margin-top:4px; font-weight:700; font-size:12px;">当前会话已记录性别（${escapeHtml(chatKey)}）：</div>
        <div id="stbs-g-session-list" style="display:flex; flex-direction:column; gap:6px;"></div>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-g-ai-banner-slot').appendChild(createAiStatusBanner());
    card.querySelector('#stbs-g-autorec').onchange = (e) => { g.autoRecord = e.target.checked; saveSettings(); };
    card.querySelector('#stbs-g-ai').onchange = (e) => { g.aiInferEnabled = e.target.checked; saveSettings(); };

    const sesEl = card.querySelector('#stbs-g-session-list');
    const sesEntries = Object.entries(curSession);
    if (sesEntries.length === 0) {
        sesEl.innerHTML = '<div class="stbs-muted">当前会话暂无自动记录。</div>';
    } else {
        sesEntries.forEach(([norm, val]) => {
            const row = document.createElement('div');
            row.className = 'stbs-row stbs-rule-item';
            row.innerHTML = `
                <span><b>${escapeHtml(norm)}</b> → ${val === 'female' ? '❤️ 女' : val === 'male' ? '💙 男' : '🩶 未知'}</span>
                <div style="display:flex; gap:6px;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-promote">提升为全局</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-del-ses">删除</button>
                </div>
            `;
            row.querySelector('.stbs-promote').onclick = () => {
                promoteGenderToGlobal(norm, val);
                onRerenderAll(); renderModalContent();
                notify(`已将「${norm}」提升为全局性别映射`, 'success');
            };
            row.querySelector('.stbs-del-ses').onclick = () => {
                delete curSession[norm];
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            sesEl.appendChild(row);
        });
    }
}

/* ==========================================================================
 * 9. 主页四：🤖 AI工坊（model / style / palette / format）
 * ========================================================================== */
function renderAiModelHubSub(body) {
    const s = getSettings();
    const g = s.gender;
    const fetched = Array.isArray(g.fetchedModels) ? g.fetchedModels : [];
    const isCustom = g.aiProvider === 'custom_openai';

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>🔌 统一 AI 模型配置中心</span>
            <span class="stbs-muted">全插件共用 · 改一处全生效</span>
        </div>
        <div class="stbs-muted">
            这里配置一次后，<b>✨ AI 样式工坊</b>、<b>🎨 AI 色卡工坊</b>、<b>📋 AI 格式提示词工坊</b>与<b>❤️ 异步性别补全</b>全部共用同一套模型，不再重复填写。
        </div>

        <div class="stbs-row">
            <span style="font-weight:700;">模型来源</span>
            <select class="stbs-select" id="stbs-hub-provider" style="width:auto; min-width:220px;">
                <option value="custom_openai" ${isCustom ? 'selected' : ''}>自定义轻量 OpenAI 兼容小模型（推荐）</option>
                <option value="st_quiet" ${!isCustom ? 'selected' : ''}>酒馆当前主 API (generateQuietPrompt)</option>
            </select>
        </div>

        <div id="stbs-hub-custom-box" style="display:${isCustom ? 'flex' : 'none'}; flex-direction:column; gap:10px;">
            <div style="display:flex; flex-direction:column; gap:4px;">
                <label class="stbs-muted">API Base URL（自动兼容带或不带 /v1）</label>
                <input class="stbs-input" id="stbs-hub-url" placeholder="例如：https://newapi.apizy.icu/v1" value="${escapeHtml(g.customApiUrl || '')}" />
            </div>
            <div style="display:flex; flex-direction:column; gap:4px;">
                <label class="stbs-muted">API Key</label>
                <div class="stbs-row">
                    <input class="stbs-input" id="stbs-hub-key" type="password" placeholder="sk-..." value="${escapeHtml(g.customApiKey || '')}" style="flex:1;" />
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-hub-toggle-key">👁️ 显示</button>
                </div>
            </div>
            <div style="display:flex; flex-direction:column; gap:6px;">
                <div class="stbs-row">
                    <label class="stbs-muted">选择或输入模型名${fetched.length ? `（已缓存 ${fetched.length} 个模型）` : ''}</label>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-hub-fetch">🔄 拉取模型列表</button>
                </div>
                <div class="stbs-grid-2">
                    <select class="stbs-select" id="stbs-hub-model-select" ${fetched.length === 0 ? 'disabled' : ''}>
                        ${fetched.length === 0
                            ? '<option value="">点右上角「🔄 拉取模型列表」获取…</option>'
                            : `<option value="">-- 从拉取列表快速选一个 --</option>${fetched.map((m) => `<option value="${escapeHtml(m)}" ${g.customModel === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}`}
                    </select>
                    <input class="stbs-input" id="stbs-hub-model-input" placeholder="也可直接手输模型名，如 gpt-4o-mini" value="${escapeHtml(g.customModel || '')}" />
                </div>
            </div>
        </div>

        <div class="stbs-row" style="padding-top:4px; border-top:1px solid var(--stbs-ui-border-soft);">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-hub-test">⚡ 测试连接</button>
            <div id="stbs-hub-status" style="flex:1; font-size:12px;">
                ${lastAiTestResult
                    ? (lastAiTestResult.ok
                        ? `<span class="stbs-status-ok">✅ 已连通 · ${escapeHtml(lastAiTestResult.modelLabel)} · 延迟 ${lastAiTestResult.latencyMs} ms</span>`
                        : `<span class="stbs-status-err">❌ ${escapeHtml(lastAiTestResult.error)}</span>`)
                    : '<span class="stbs-muted">填好后点「⚡ 测试连接」验证是否通畅。</span>'}
            </div>
        </div>
    `;
    body.appendChild(card);

    const statusEl = card.querySelector('#stbs-hub-status');
    const urlEl = card.querySelector('#stbs-hub-url');
    const keyEl = card.querySelector('#stbs-hub-key');
    const selEl = card.querySelector('#stbs-hub-model-select');
    const inpEl = card.querySelector('#stbs-hub-model-input');

    card.querySelector('#stbs-hub-provider').onchange = (e) => {
        g.aiProvider = e.target.value;
        lastAiTestResult = null;
        saveSettings();
        renderModalContent();
    };
    urlEl.onchange = () => { g.customApiUrl = urlEl.value.trim(); saveSettings(); };
    keyEl.onchange = () => { g.customApiKey = keyEl.value.trim(); saveSettings(); };
    card.querySelector('#stbs-hub-toggle-key').onclick = (e) => {
        const show = keyEl.type === 'password';
        keyEl.type = show ? 'text' : 'password';
        e.target.textContent = show ? '🙈 隐藏' : '👁️ 显示';
    };
    selEl.onchange = () => {
        if (!selEl.value) return;
        g.customModel = selEl.value;
        inpEl.value = selEl.value;
        saveSettings();
    };
    inpEl.onchange = () => {
        g.customModel = inpEl.value.trim();
        if (fetched.includes(g.customModel)) selEl.value = g.customModel;
        saveSettings();
    };

    card.querySelector('#stbs-hub-fetch').onclick = async (e) => {
        const btn = e.currentTarget;
        g.customApiUrl = urlEl.value.trim();
        g.customApiKey = keyEl.value.trim();
        saveSettings();
        btn.disabled = true;
        btn.textContent = '⏳ 拉取中…';
        statusEl.innerHTML = '<span class="stbs-muted">⏳ 正在请求 /v1/models 拉取可用模型列表…</span>';
        try {
            const ids = await fetchAvailableModels(g.customApiUrl, g.customApiKey);
            notify(`成功拉取 ${ids.length} 个可用模型`, 'success');
            lastAiTestResult = null;
            renderModalContent();
        } catch (err) {
            btn.disabled = false;
            btn.textContent = '🔄 拉取模型列表';
            statusEl.innerHTML = `<span class="stbs-status-err">❌ ${escapeHtml(err.message)}</span>`;
            notify(err.message, 'error');
        }
    };

    card.querySelector('#stbs-hub-test').onclick = async (e) => {
        const btn = e.currentTarget;
        g.customApiUrl = urlEl.value.trim();
        g.customApiKey = keyEl.value.trim();
        g.customModel = inpEl.value.trim();
        saveSettings();
        btn.disabled = true;
        btn.textContent = '⏳ 测试中…';
        statusEl.innerHTML = '<span class="stbs-muted">⏳ 正在发送 Ping 测试请求…</span>';
        try {
            const res = await testAiConnection();
            lastAiTestResult = res;
            statusEl.innerHTML = `<span class="stbs-status-ok">✅ 连接成功 · ${escapeHtml(res.modelLabel)} · 延迟 ${res.latencyMs} ms（回复：${escapeHtml(res.reply)}）</span>`;
            notify(`连接成功！延迟 ${res.latencyMs} ms`, 'success');
        } catch (err) {
            lastAiTestResult = { ok: false, error: err.message };
            statusEl.innerHTML = `<span class="stbs-status-err">❌ 测试失败：${escapeHtml(err.message)}</span>`;
            notify(`测试连接失败：${err.message}`, 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = '⚡ 测试连接';
        }
    };
}

function renderAiStyleSub(body) {
    const g = getSettings().gender;
    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title"><span>✨ AI 气泡样式工坊（直连右侧画布实时试穿）</span></div>
        <div id="stbs-as-banner"></div>
        <textarea class="stbs-textarea" id="stbs-as-req" style="min-height:74px;" placeholder="描述想要的样式（留空点随机即可），例如：古风宣纸带右上角朱砂印章 / 赛博透明切角 / 甜美手账蕾丝纸条…"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-as-gen-req">✨ 按要求生成</button>
            <button type="button" class="stbs-btn" id="stbs-as-gen-rand">🎲 随机灵感生成</button>
        </div>
        <div id="stbs-as-status" class="stbs-muted">${aiStyleDraft ? `✅ 当前试穿草稿：「${escapeHtml(aiStyleDraft.name)}」——${escapeHtml(aiStyleDraft.desc)}` : '生成的样式自动消毒并绑定色组变量，立刻在右侧画布试穿！'}</div>
        <div id="stbs-as-actions" style="display:${aiStyleDraft ? 'flex' : 'none'}; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-as-save">✅ 满意！加入样式池</button>
            <button type="button" class="stbs-btn" id="stbs-as-swap">🎨 换色组试穿</button>
            <button type="button" class="stbs-btn" id="stbs-as-clear">清除草稿</button>
        </div>
    `;
    body.appendChild(card);
    card.querySelector('#stbs-as-banner').appendChild(createAiStatusBanner());

    const statusEl = card.querySelector('#stbs-as-status');
    const actEl = card.querySelector('#stbs-as-actions');

    const runGen = async (isRandom) => {
        const req = isRandom ? '' : card.querySelector('#stbs-as-req').value;
        statusEl.textContent = isRandom ? '🎲 正在让模型自由设计一款新样式…' : '✨ 正在按你的要求定制样式配方…';
        try {
            aiStyleDraft = await generateStyleWithAI({ requirement: req, provider: g.aiProvider });
            statusEl.textContent = `✅ 生成成功：「${aiStyleDraft.name}」— ${aiStyleDraft.desc}。右侧画布已自动试穿！`;
            actEl.style.display = 'flex';
            if (window.innerWidth <= 760 && mobileCanvasCollapsed) {
                mobileCanvasCollapsed = false;
                modalOverlay?.querySelector('#stbs-m-canvas')?.classList.remove('is-collapsed');
                const tBtn = modalOverlay?.querySelector('#stbs-canvas-toggle');
                if (tBtn) tBtn.textContent = '收起预览 ▴';
            }
            renderLiveCanvas();
        } catch (err) {
            statusEl.textContent = `❌ 生成失败：${err.message}`;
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
        notify(`已将新样式「${saved.name}」加入样式池！`, 'success');
    };
}

function renderAiPaletteSub(body) {
    const s = getSettings();
    const g = s.gender;
    const effMode = getEffectiveThemeMode();

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title"><span>🎨 AI 色卡工坊（日/夜双模自动对比度校准）</span></div>
        <div id="stbs-ap-banner"></div>
        <textarea class="stbs-textarea" id="stbs-ap-req" style="min-height:68px;" placeholder="描述想要的主题配色（留空点随机），例如：红楼梦清冷病弱风 / 敦煌壁画石青朱砂 / 哥特古堡酒红暗金…"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ap-gen-req">✨ 按要求生成 3 套</button>
            <button type="button" class="stbs-btn" id="stbs-ap-gen-rand">🎲 随机灵感生成 3 套</button>
        </div>
        <div id="stbs-ap-status" class="stbs-muted">生成的色组会自动做 WCAG 对比度安全校准，确保日间与夜间都清晰不费眼。</div>
        <div id="stbs-ap-results" style="display:none; flex-direction:column; gap:10px;">
            <div class="stbs-row">
                <b>勾选想要保留的色组：</b>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ap-save-sel">✅ 导入已勾选</button>
            </div>
            <div id="stbs-ap-preview-list" style="display:flex; flex-direction:column; gap:8px;"></div>
        </div>
    `;
    body.appendChild(card);
    card.querySelector('#stbs-ap-banner').appendChild(createAiStatusBanner());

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
                bodyText: `这是「${p.name}」在${effMode === 'dark' ? '夜间' : '日间'}模式下的真实试穿效果。`,
                themeMode: effMode,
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
        statusEl.textContent = isRandom ? '🎲 正在创作 3 套双模色组…' : '✨ 正在按你的主题定制 3 套双模色组…';
        resWrap.style.display = 'none';
        try {
            aiPaletteDrafts = await generatePalettesWithAI({ requirement: req, count: 3, provider: g.aiProvider });
            statusEl.textContent = `✅ 生成成功（共 ${aiPaletteDrafts.length} 套），勾选满意的色组一键入池：`;
            paintDrafts();
        } catch (err) {
            statusEl.textContent = `❌ 生成失败：${err.message}`;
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
        if (picked.length === 0) return notify('请至少勾选 1 套色组', 'warning');
        if (!Array.isArray(s.customPalettes)) s.customPalettes = [];
        picked.forEach((p) => {
            const idx = s.customPalettes.findIndex((x) => x.id === p.id);
            if (idx >= 0) s.customPalettes[idx] = p; else s.customPalettes.push(p);
        });
        aiPaletteDrafts = [];
        saveSettings(); onRerenderAll(); renderModalContent();
        notify(`已将 ${picked.length} 套 AI 色组加入角色色组池！`, 'success');
    };
}

function renderAiFormatSub(body) {
    const g = getSettings().gender;
    const effMode = getEffectiveThemeMode();

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title"><span>📋 AI 格式提示词 & 自动规则映射工坊</span></div>
        <div id="stbs-fa-banner"></div>
        <textarea class="stbs-textarea" id="stbs-fa-req" style="min-height:80px;" placeholder="描述你想要的格式，或直接贴一段旧角色卡对话样例让 AI 反向配规则！例如：&#10;1）想要极简省 Token 格式：@姓名(心情): 说话内容 和 #姓名(心情): 心声&#10;2）帮我兼容旧卡样例：[沈砚-冷淡] 不用。 / (沈砚心想：她没发现)"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-fa-gen">✨ 生成提示词 + 映射规则</button>
        </div>
        <div id="stbs-fa-status" class="stbs-muted">AI 会同时产出酒馆提示词、正则映射规则与自检样例，并在下方实时验收。</div>
        <div id="stbs-fa-result" style="display:none; flex-direction:column; gap:10px;">
            <div class="stbs-row">
                <b id="stbs-fa-title"></b>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-fa-apply-copy">✅ 写入规则并复制提示词</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-fa-copy-only">📋 仅复制</button>
                </div>
            </div>
            <textarea class="stbs-textarea" id="stbs-fa-prompt" style="min-height:120px;"></textarea>
            <div id="stbs-fa-rules-preview" style="display:flex; flex-direction:column; gap:5px;"></div>
            <div class="stbs-preview-stage" id="stbs-fa-bubble-preview"></div>
        </div>
    `;
    body.appendChild(card);
    card.querySelector('#stbs-fa-banner').appendChild(createAiStatusBanner());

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
        card.querySelector('#stbs-fa-title').textContent = `方案：${aiFormatDraft.title}`;
        promptTa.value = aiFormatDraft.promptText;
        rulesPreview.innerHTML = '';
        const showRule = (tag, r) => {
            const row = document.createElement('div');
            row.className = 'stbs-code-line';
            row.textContent = r.pattern
                ? `[${tag}] ${r.name} => ${r.pattern} (姓名#${r.nameGroup} 心情#${r.moodGroup} 正文#${r.bodyGroup})`
                : `[${tag}] ${r.name} => 开始:${r.openPattern} | 结束:${r.closePattern}`;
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
                p.textContent = `[旁白] ${item.body}`;
                bubblePreview.appendChild(p);
            } else {
                hitBubbles++;
                bubblePreview.appendChild(buildBubbleElement({
                    type: item.type, rawName: item.name, rawMood: item.mood, bodyText: item.body, themeMode: effMode,
                }));
            }
        });
        statusEl.textContent = hitBubbles > 0
            ? `✅ 通过自检！样例精准解析出 ${hitBubbles} 个气泡，满意点「写入规则并复制提示词」即刻生效。`
            : '⚠️ 规则语法合法，但未命中自带样例，建议微调描述再试。';
        resultWrap.style.display = 'flex';
    };

    paintFormatDraft();

    card.querySelector('#stbs-fa-gen').onclick = async () => {
        const req = card.querySelector('#stbs-fa-req').value;
        statusEl.textContent = '✨ 正在生成格式提示词与正则映射规则…';
        resultWrap.style.display = 'none';
        try {
            aiFormatDraft = await generateFormatAndRulesWithAI({ requirement: req, provider: g.aiProvider });
            paintFormatDraft();
        } catch (err) {
            statusEl.textContent = `❌ 生成失败：${err.message}`;
        }
    };

    card.querySelector('#stbs-fa-copy-only').onclick = async () => {
        const ok = await copyTextToClipboard(promptTa.value);
        notify(ok ? '已复制格式提示词' : '复制失败，请手动全选复制', ok ? 'success' : 'warning');
    };
    card.querySelector('#stbs-fa-apply-copy').onclick = async () => {
        if (!aiFormatDraft) return;
        const added = applyFormatBundleRules(aiFormatDraft);
        const copied = await copyTextToClipboard(promptTa.value);
        aiFormatDraft = null;
        onRerenderAll(); renderModalContent();
        notify(`已写入 ${added} 条映射规则并启用${copied ? '，提示词已复制到剪贴板！' : ''}`, 'success');
    };
}
