/**
 * ST-BubbleSkin · 界面交互层
 * - 可拖拽吸附悬浮按钮（可一键隐藏）
 * - 魔法棒（#extensionsMenu）常驻入口 + 扩展抽屉快捷入口
 * - 点击气泡头像/姓名就地弹出「角色快捷菜单」（一键重摇 / 切色组 / 切样式 / 切性别）
 * - 完整 4 Tab 配置弹窗：
 *     1. 色卡与外观（日/夜/自动、对齐、悬浮球、9 样式开关、色卡编辑/导入/导出+对比度告警）
 *     2. 规则分组（块级规则 + 对白组 + 心声组，独立开关/增删 + 实时正则测试器）
 *     3. 心情映射（手动把任意心情词归桶 + 8 大情绪家族预览）
 *     4. 角色覆盖与性别（手动锁色组/样式/性别、一键重摇、三层性别设置与会话缓存提升为全局）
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
    testParseText,
    buildBubbleElement,
    compileHumanTemplateToRule,
} from './parser.js';

let onRerenderAll = () => {};
let activeTab = 'appearance';
let modalOverlay = null;
let quickPop = null;
let quickBackdrop = null;
let prevBodyOverflow = '';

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
        item.addEventListener('click', () => {
            openSettingsModal();
        });
        menu.appendChild(item);
    };
    tryInject();
    // 兼容 Luker/ST 延迟渲染魔法棒菜单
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
                <b>💬 ST-BubbleSkin 气泡美化</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <div class="stbs-drawer-box">
                    <div class="stbs-muted">对话/心声气泡美化、多规则分组兼容、双维度哈希配色与一键重摇。</div>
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

    // 桌面端按触发器坐标定位防出屏；手机端由 CSS 底部抽屉接管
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
        const val = ev.target.value;
        const target = ensureOv();
        if (val) target.paletteId = val;
        else delete target.paletteId;
        saveSettings();
        onRerenderAll();
    };

    pop.querySelector('#stbs-qp-style').onchange = (ev) => {
        const val = ev.target.value;
        const target = ensureOv();
        if (val) target.styleId = val;
        else delete target.styleId;
        saveSettings();
        onRerenderAll();
    };

    pop.querySelector('#stbs-qp-motion').onchange = (ev) => {
        const val = ev.target.value;
        const target = ensureOv();
        const key = bblType === 'thought' ? 'thoughtMotion' : 'dialogueMotion';
        if (val) target[key] = val;
        else delete target[key];
        saveSettings();
        onRerenderAll();
    };

    pop.querySelectorAll('.stbs-qp-gbtn').forEach((btn) => {
        btn.onclick = () => {
            const g = btn.dataset.g;
            const target = ensureOv();
            target.gender = g;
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
        activeTab = 'characters';
        openSettingsModal();
    };
}

/* ==========================================================================
 * 4. 完整配置弹窗 Modal
 * ========================================================================== */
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
                    <span class="stbs-m-ver">v1.5.2</span>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                    <button type="button" class="stbs-theme-cycle" id="stbs-theme-cycle" title="切换日间 / 夜间 / 自动模式"></button>
                    <button type="button" class="stbs-master-toggle" id="stbs-master-toggle" title="一键停用或启用气泡美化，无需在扩展管理里关闭"></button>
                    <button type="button" class="stbs-m-close" id="stbs-m-close">×</button>
                </div>
            </div>
            <div class="stbs-m-tabs">
                <button type="button" class="stbs-m-tab" data-tab="appearance">🎨 外观</button>
                <button type="button" class="stbs-m-tab" data-tab="rules">🧩 规则</button>
                <button type="button" class="stbs-m-tab" data-tab="moods">💊 心情</button>
                <button type="button" class="stbs-m-tab" data-tab="characters">🎭 角色</button>
            </div>
            <div class="stbs-m-body" id="stbs-m-body"></div>
        </div>
    `;
    prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.appendChild(modalOverlay);

    modalOverlay.addEventListener('click', (e) => {
        if (e.target === modalOverlay) closeSettingsModal();
    });
    modalOverlay.querySelector('#stbs-m-close').onclick = closeSettingsModal;
    modalOverlay.querySelector('#stbs-theme-cycle').onclick = () => {
        const s = getSettings();
        const order = ['auto', 'light', 'dark'];
        const curIdx = order.indexOf(s.themeMode || 'auto');
        s.themeMode = order[(curIdx + 1) % order.length];
        saveSettings();
        syncUITheme();
        syncFabVisibility();
        onRerenderAll();
        renderModalContent();
        const label = s.themeMode === 'auto'
            ? `自动模式（当前：${getEffectiveThemeMode() === 'dark' ? '夜间' : '日间'}）`
            : (s.themeMode === 'light' ? '日间模式' : '夜间模式');
        notify(`已切换为：${label}`);
    };
    modalOverlay.querySelector('#stbs-master-toggle').onclick = () => {
        const s = getSettings();
        s.enabled = !s.enabled;
        saveSettings();
        syncFabVisibility();
        onRerenderAll();
        renderModalContent();
        notify(s.enabled ? '已开启气泡美化' : '已暂停气泡美化（随时可再打开）');
    };
    modalOverlay.querySelectorAll('.stbs-m-tab').forEach((btn) => {
        btn.onclick = () => {
            activeTab = btn.dataset.tab;
            renderModalContent();
        };
    });

    renderModalContent();
}

export function closeSettingsModal() {
    if (modalOverlay) {
        modalOverlay.remove();
        modalOverlay = null;
        document.body.style.overflow = prevBodyOverflow;
    }
}

function getEffectiveThemeMode() {
    const mode = getSettings().themeMode || 'auto';
    return mode === 'auto' ? detectHostThemeMode() : mode;
}

function getThemeModeIconSvg(mode) {
    if (mode === 'light') {
        // ☀️ 太阳图标
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
    }
    if (mode === 'dark') {
        // 🌙 弯月图标
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/></svg>';
    }
    // 🌗 自动模式：左半太阳 + 右半月亮
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="M12 7.5a4.5 4.5 0 0 0 0 9"/><path d="M4 12h2.2M6.3 6.3l1.5 1.5M6.3 17.7l1.5-1.5"/><path d="M12 7.5a4.5 4.5 0 0 1 4.4 5.4A3.2 3.2 0 0 1 12 16.5" fill="currentColor" fill-opacity="0.28"/><path d="M15.6 8.2a3.8 3.8 0 0 0 2.6 5.2 4.5 4.5 0 0 1-6.2 3.1"/></svg>';
}

function renderModalContent() {
    if (!modalOverlay) return;
    syncUITheme();
    syncFabVisibility();
    const s = getSettings();
    const tc = modalOverlay.querySelector('#stbs-theme-cycle');
    if (tc) {
        const tm = s.themeMode || 'auto';
        const eff = getEffectiveThemeMode();
        tc.innerHTML = getThemeModeIconSvg(tm);
        tc.title = tm === 'auto'
            ? `日夜模式：自动（当前${eff === 'dark' ? '夜间' : '日间'}，点击切换）`
            : (tm === 'light' ? '日夜模式：日间（点击切换夜间）' : '日夜模式：夜间（点击切换自动）');
    }
    const mt = modalOverlay.querySelector('#stbs-master-toggle');
    if (mt) {
        mt.classList.toggle('is-off', !s.enabled);
        mt.innerHTML = `<span class="stbs-mt-dot"></span><span>${s.enabled ? '已开启' : '已关闭'}</span>`;
    }
    modalOverlay.querySelectorAll('.stbs-m-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tab === activeTab);
    });
    const body = modalOverlay.querySelector('#stbs-m-body');
    const prevScroll = body.scrollTop;
    body.innerHTML = '';

    if (activeTab === 'appearance') renderAppearanceTab(body);
    else if (activeTab === 'rules') renderRulesTab(body);
    else if (activeTab === 'moods') renderMoodsTab(body);
    else if (activeTab === 'characters') renderCharactersTab(body);

    body.scrollTop = prevScroll;
}

/* ---------- Tab 1: 色卡与外观 ---------- */
function renderAppearanceTab(body) {
    const s = getSettings();
    const styles = getAllStyles();
    const palettes = getAllPalettes();
    const effMode = getEffectiveThemeMode();

    // 基础外观开关卡片
    const baseCard = document.createElement('div');
    baseCard.className = 'stbs-card';
    baseCard.innerHTML = `
        <div class="stbs-card-title">
            <span>⚙️ 基础外观与交互</span>
            <div style="display:flex; gap:6px;">
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-cfg-export">导出全量配置</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-cfg-import">导入全量配置</button>
            </div>
        </div>
        <div class="stbs-grid-2">
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-enabled" ${s.enabled ? 'checked' : ''} /> 启用气泡美化渲染</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-fab" ${s.fabVisible ? 'checked' : ''} /> 显示可拖拽悬浮按钮</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-user-right" ${s.alignUserRight ? 'checked' : ''} /> {{user}} 角色气泡靠右对齐</label>
            <div class="stbs-row">
                <span style="font-size:12px; color:var(--stbs-ui-muted);">日间 / 夜间模式</span>
                <select class="stbs-select" id="stbs-opt-theme" style="width:auto; min-width:130px;">
                    <option value="auto" ${s.themeMode === 'auto' ? 'selected' : ''}>自动（当前：${effMode === 'dark' ? '夜间' : '日间'}）</option>
                    <option value="dark" ${s.themeMode === 'dark' ? 'selected' : ''}>夜间模式</option>
                    <option value="light" ${s.themeMode === 'light' ? 'selected' : ''}>日间模式</option>
                </select>
            </div>
            <div class="stbs-row">
                <span style="font-size:12px; color:var(--stbs-ui-muted);">心声头像风格</span>
                <select class="stbs-select" id="stbs-opt-tstyle" style="width:auto; min-width:150px;">
                    <option value="quiet" ${(s.thoughtAvatarStyle || 'quiet') === 'quiet' ? 'selected' : ''}>静谧虚影（默认推荐）</option>
                    <option value="breathe" ${s.thoughtAvatarStyle === 'breathe' ? 'selected' : ''}>轻柔呼吸（微光脉动）</option>
                    <option value="minimal" ${s.thoughtAvatarStyle === 'minimal' ? 'selected' : ''}>极简留白（无尾巴）</option>
                </select>
            </div>
        </div>
        <div class="stbs-preview-stage" id="stbs-live-preview"></div>
    `;
    body.appendChild(baseCard);

    // 实时预览区：一条对白 + 一条心声，切换日间/夜间/心声头像风格立刻看见效果
    const previewStage = baseCard.querySelector('#stbs-live-preview');
    previewStage.appendChild(buildBubbleElement({
        type: 'dialogue',
        rawName: '林晚',
        rawMood: '温柔',
        bodyText: `当前预览：${effMode === 'dark' ? '🌙 夜间模式' : '☀️ 日间模式'} · 实心对白头像`,
        themeMode: effMode,
    }));
    previewStage.appendChild(buildBubbleElement({
        type: 'thought',
        rawName: '沈砚',
        rawMood: '警觉',
        bodyText: '雾面虚线头像 + 三点思考泡衔接 + 极简云朵图标，无土味文字，一眼分辨心声。',
        themeMode: effMode,
    }));

    baseCard.querySelector('#stbs-opt-enabled').onchange = (e) => {
        s.enabled = e.target.checked;
        saveSettings();
        syncFabVisibility();
        onRerenderAll();
        renderModalContent();
    };
    baseCard.querySelector('#stbs-opt-fab').onchange = (e) => {
        s.fabVisible = e.target.checked; saveSettings(); syncFabVisibility();
    };
    baseCard.querySelector('#stbs-opt-user-right').onchange = (e) => {
        s.alignUserRight = e.target.checked;
        saveSettings();
        onRerenderAll();
        renderModalContent();
    };
    baseCard.querySelector('#stbs-opt-theme').onchange = (e) => {
        s.themeMode = e.target.value;
        saveSettings();
        syncUITheme();
        syncFabVisibility();
        onRerenderAll();
        renderModalContent();
    };
    baseCard.querySelector('#stbs-opt-tstyle').onchange = (e) => {
        s.thoughtAvatarStyle = e.target.value;
        saveSettings();
        onRerenderAll();
        renderModalContent();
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
                const obj = JSON.parse(await f.text());
                importSettingsBundle(obj);
                syncFabVisibility();
                onRerenderAll();
                renderModalContent();
                notify('配置导入成功', 'success');
            } catch (err) {
                notify(`导入失败：${err.message}`, 'error');
            }
        };
        inp.click();
    };

    // 🎭 一键场景主题套组（换角色卡题材时一键切全套气质，不破坏手动角色锁定）
    const SCENE_PRESETS = [
        {
            id: 'omni',
            name: '✨ 万相・全库随机',
            desc: '启用全部样式与色组，百花齐放',
            enableStyles: null,
            dlgMotion: 'breathe',
            thtMotion: 'undercurrent',
        },
        {
            id: 'sujian',
            name: '🍃 素笺・清光文艺',
            desc: '圆泡/书简/骑边/折角/素线/玻璃 + 轻呼吸',
            enableStyles: ['pill', 'letter-center', 'edge-rider', 'folded', 'minimal-line', 'glass'],
            dlgMotion: 'breathe',
            thtMotion: 'mist',
        },
        {
            id: 'yelan',
            name: '🌃 夜澜・赛博浮光',
            desc: '霓虹/玻璃/卡片/渐变/骑边 + 掠光暗波',
            enableStyles: ['neon', 'glass', 'card', 'gradient', 'edge-rider', 'terminal-cli', 'chamfer-cut'],
            dlgMotion: 'sheen',
            thtMotion: 'undercurrent',
        },
        {
            id: 'gujuan',
            name: '📜 古卷・宋韵印笺',
            desc: '古卷宋体/云锦/侧署竖排/书简/折角/邮票 + 潮汐涟漪',
            enableStyles: ['scroll-ornate', 'scroll', 'rail-left', 'letter-center', 'folded', 'stamp', 'xuan-seal'],
            dlgMotion: 'halo',
            thtMotion: 'ripple',
        },
    ];
    const sceneCard = document.createElement('div');
    sceneCard.className = 'stbs-card';
    sceneCard.innerHTML = `
        <div class="stbs-card-title">
            <span>🎭 一键场景主题套组（换题材秒切全套气质）</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-global-reroll-top">🎲 全员重摇</button>
        </div>
        <div class="stbs-grid-2">
            ${SCENE_PRESETS.map((sc) => `
                <button type="button" class="stbs-btn ${s.activeScenePreset === sc.id ? 'stbs-btn-primary' : ''} stbs-scene-btn" data-id="${escapeHtml(sc.id)}" style="text-align:left; display:flex; flex-direction:column; gap:2px; padding:9px 11px;">
                    <span style="font-weight:800;">${escapeHtml(sc.name)}</span>
                    <span style="font-size:11px; opacity:0.82; font-weight:400; white-space:normal;">${escapeHtml(sc.desc)}</span>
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
            if (!sc.enableStyles) {
                s.disabledStyles = [];
            } else {
                const allow = new Set(sc.enableStyles);
                s.disabledStyles = styles.map((x) => x.id).filter((id) => !allow.has(id));
            }
            s.motion.dialogueMode = 'global';
            s.motion.thoughtMode = 'global';
            s.motion.dialogueMotion = sc.dlgMotion;
            s.motion.thoughtMotion = sc.thtMotion;
            saveSettings();
            syncMotionRootClasses();
            onRerenderAll();
            renderModalContent();
            notify(`已切换场景主题：${sc.name}`, 'success');
        };
    });
    sceneCard.querySelector('#stbs-global-reroll-top').onclick = () => {
        s.globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        saveSettings();
        onRerenderAll();
        renderModalContent();
        notify('🎲 已全员重摇（已手动锁定的角色保持不变）', 'success');
    };

    // 🌊 气泡动效控制卡片（对白/心声独立开关 + 全局统一/按人随机 + 7 款动效 + 三档强度）
    const m = s.motion;
    const motions = getAllMotions();
    const motionCard = document.createElement('div');
    motionCard.className = 'stbs-card';
    const motionOptHtml = (selected) => motions.map((mt) =>
        `<option value="${escapeHtml(mt.id)}" ${selected === mt.id ? 'selected' : ''}>${escapeHtml(mt.name)} · ${mt.group === 'thought' ? '心声系' : '对白系'}</option>`,
    ).join('');
    motionCard.innerHTML = `
        <div class="stbs-card-title">
            <span>🌊 气泡动效（零冲突正交层 · 自动随色卡与样式气质微调）</span>
            <select class="stbs-select" id="stbs-m-intensity" style="width:auto; min-width:118px;">
                <option value="soft" ${m.intensity === 'soft' ? 'selected' : ''}>强度：轻柔(推荐)</option>
                <option value="normal" ${m.intensity === 'normal' ? 'selected' : ''}>强度：标准</option>
                <option value="vivid" ${m.intensity === 'vivid' ? 'selected' : ''}>强度：醒目</option>
            </select>
        </div>
        <div class="stbs-muted">所有动效按角色错峰相位防齐步走，纸质/古风自动收敛缩放、玻璃/霓虹更通透，未来新增任意色卡与 AI 样式均可无缝适配。</div>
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
        saveSettings();
        syncMotionRootClasses();
        onRerenderAll();
        renderModalContent();
    };
    motionCard.querySelector('#stbs-m-intensity').onchange = (e) => { m.intensity = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-dlg-on').onchange = (e) => { m.dialogueEnabled = e.target.checked; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-tht-on').onchange = (e) => { m.thoughtEnabled = e.target.checked; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-dlg-mode').onchange = (e) => { m.dialogueMode = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-tht-mode').onchange = (e) => { m.thoughtMode = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-dlg-pick').onchange = (e) => { m.dialogueMotion = e.target.value; onMotionChanged(); };
    motionCard.querySelector('#stbs-m-tht-pick').onchange = (e) => { m.thoughtMotion = e.target.value; onMotionChanged(); };

    // 样式池（内置 9 种 + 社区导入 / AI 生成自定义样式）
    const styleCard = document.createElement('div');
    styleCard.className = 'stbs-card';
    const disabledStyles = new Set(s.disabledStyles || []);
    styleCard.innerHTML = `
        <div class="stbs-card-title">
            <span>✨ 气泡样式池（共 ${styles.length} 款，可自由开关）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-open-ai-workshop">🤖 AI 样式工坊</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-open-style-hub">🌐 在线选样式</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-style-export">导出自定义</button>
            </div>
        </div>
        <div id="stbs-ai-workshop-slot"></div>
        <div id="stbs-style-hub-slot"></div>
        <div class="stbs-grid-3">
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
    styleCard.querySelectorAll('.stbs-style-toggle').forEach((chk) => {
        chk.onchange = () => {
            const set = new Set(s.disabledStyles || []);
            if (chk.checked) set.delete(chk.dataset.id);
            else set.add(chk.dataset.id);
            s.disabledStyles = Array.from(set);
            saveSettings();
            onRerenderAll();
            renderModalContent();
        };
    });
    styleCard.querySelectorAll('.stbs-style-del').forEach((btn) => {
        btn.onclick = () => {
            deleteCustomStyleRecipe(btn.dataset.id);
            onRerenderAll();
            renderModalContent();
            notify('已删除自定义样式');
        };
    });
    styleCard.querySelector('#stbs-style-export').onclick = () => {
        if (!s.customStyles || s.customStyles.length === 0) {
            return notify('当前还没有自定义/AI 生成的样式可导出', 'warning');
        }
        downloadJson('ST-BubbleSkin-custom-styles.json', exportCustomStylesJson());
        notify('已导出自定义样式 JSON');
    };
    styleCard.querySelector('#stbs-open-ai-workshop').onclick = () => {
        const slot = styleCard.querySelector('#stbs-ai-workshop-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; injectCustomStylesCss(); return; }
        renderAiStyleWorkshop(slot, effMode);
    };
    styleCard.querySelector('#stbs-open-style-hub').onclick = () => {
        const slot = styleCard.querySelector('#stbs-style-hub-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        renderRemoteStyleBrowser(slot);
    };

    // 色卡池管理 + AI 色卡工坊 + 在线开源色卡浏览器 + 导入导出 + 对比度检查
    const palCard = document.createElement('div');
    palCard.className = 'stbs-card';
    palCard.innerHTML = `
        <div class="stbs-card-title">
            <span>🎨 角色色组池（共 ${palettes.length} 套 · 当前预览：${effMode === 'dark' ? '夜间' : '日间'}）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-open-ai-pal">🤖 AI 色卡工坊</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-open-pal-hub">🌐 开源色卡库</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pal-import">导入本地 JSON</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pal-export">导出色卡</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pal-reset">重置内置</button>
            </div>
        </div>
        <div id="stbs-ai-pal-slot"></div>
        <div id="stbs-pal-hub-slot"></div>
        <div id="stbs-pal-warn"></div>
        <div class="stbs-grid-2" id="stbs-pal-list"></div>
    `;
    body.appendChild(palCard);
    palCard.querySelector('#stbs-open-ai-pal').onclick = () => {
        const slot = palCard.querySelector('#stbs-ai-pal-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        renderAiPaletteWorkshop(slot, effMode);
    };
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
            if (ev.target.checked) set.delete(p.id);
            else set.add(p.id);
            s.disabledPalettes = Array.from(set);
            saveSettings();
            onRerenderAll();
            renderModalContent();
        };
        item.querySelector('.stbs-pal-edit').onclick = () => openPaletteEditor(p, effMode);
        const delBtn = item.querySelector('.stbs-pal-del');
        if (delBtn) {
            delBtn.onclick = () => {
                s.customPalettes = (s.customPalettes || []).filter((x) => x.id !== p.id);
                saveSettings();
                onRerenderAll();
                renderModalContent();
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
        saveSettings();
        onRerenderAll();
        renderModalContent();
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
                    if (idx >= 0) existingCustom[idx] = normPal;
                    else existingCustom.push(normPal);
                    imported++;
                }
                s.customPalettes = existingCustom;
                saveSettings();
                onRerenderAll();
                renderModalContent();
                if (warnings.length > 0) {
                    const warnBox = modalOverlay?.querySelector('#stbs-pal-warn');
                    if (warnBox) {
                        warnBox.innerHTML = `<div class="stbs-warn-box"><b>⚠️ 已导入 ${imported} 套色组，但有对比度/字段提醒（不阻塞使用）：</b><br>${warnings.map(escapeHtml).join('<br>')}</div>`;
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

/** 🤖 AI 色卡工坊（提要求或随机生成 1~3 套日/夜双模高对比度色组 + 实时气泡试穿预览 + 勾选入池） */
function renderAiPaletteWorkshop(slot, effMode) {
    const s = getSettings();
    const g = s.gender;
    let draftPalettes = [];

    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>🤖 AI 色卡工坊（日/夜双模自动对比度校准 · 预览满意再勾选入池）</b>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ap-close">收起</button>
            </div>
            <div class="stbs-row">
                <span class="stbs-muted">生成模型（与样式/格式工坊共用）：</span>
                <select class="stbs-select" id="stbs-ap-provider" style="width:auto; min-width:190px;">
                    <option value="st_quiet" ${g.aiProvider === 'st_quiet' ? 'selected' : ''}>酒馆当前 API</option>
                    <option value="custom_openai" ${g.aiProvider === 'custom_openai' ? 'selected' : ''}>自定义轻量小模型</option>
                </select>
            </div>
            <div id="stbs-ap-custom-cfg" style="display:${g.aiProvider === 'custom_openai' ? 'grid' : 'none'};" class="stbs-grid-3">
                <input class="stbs-input" id="stbs-ap-url" placeholder="API URL" value="${escapeHtml(g.customApiUrl || '')}" />
                <input class="stbs-input" id="stbs-ap-key" type="password" placeholder="API Key" value="${escapeHtml(g.customApiKey || '')}" />
                <input class="stbs-input" id="stbs-ap-model" placeholder="模型名" value="${escapeHtml(g.customModel || '')}" />
            </div>
            <textarea class="stbs-textarea" id="stbs-ap-req" style="min-height:56px;" placeholder="描述你想要的主题配色（留空点随机即可），例如：红楼梦清冷病弱风 / 敦煌壁画石青朱砂 / 哥特古堡酒红暗金…"></textarea>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ap-gen-req">✨ 按要求生成 3 套</button>
                <button type="button" class="stbs-btn" id="stbs-ap-gen-rand">🎲 随机灵感生成 3 套</button>
            </div>
            <div id="stbs-ap-status" class="stbs-muted">生成的色组会自动进行日间/夜间 WCAG 对比度安全校准，确保清晰不费眼。</div>
            <div id="stbs-ap-results" style="display:none; flex-direction:column; gap:10px;">
                <div class="stbs-row">
                    <b>勾选想要保留的色组：</b>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ap-save-sel">✅ 导入已勾选色组</button>
                </div>
                <div id="stbs-ap-preview-list" style="display:flex; flex-direction:column; gap:10px;"></div>
            </div>
        </div>
    `;

    const statusEl = slot.querySelector('#stbs-ap-status');
    const resWrap = slot.querySelector('#stbs-ap-results');
    const listEl = slot.querySelector('#stbs-ap-preview-list');

    const runGen = async (isRandom) => {
        const req = isRandom ? '' : slot.querySelector('#stbs-ap-req').value;
        statusEl.textContent = isRandom ? '🎲 正在让模型自由创作 3 套日/夜双模色组…' : '✨ 正在按你的主题定制 3 套双模色组…';
        resWrap.style.display = 'none';
        try {
            draftPalettes = await generatePalettesWithAI({ requirement: req, count: 3, provider: g.aiProvider });
            statusEl.textContent = `✅ 生成成功（共 ${draftPalettes.length} 套），以下为当前${effMode === 'dark' ? '夜间' : '日间'}模式真实气泡试穿效果：`;
            listEl.innerHTML = '';
            draftPalettes.forEach((p, idx) => {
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
                    bodyText: `这是「${p.name}」在当前模式下的真实气泡效果，不满意可以取消勾选或重新生成。`,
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
        } catch (err) {
            statusEl.textContent = `❌ 生成失败：${err.message}`;
        }
    };

    slot.querySelector('#stbs-ap-close').onclick = () => { slot.innerHTML = ''; };
    slot.querySelector('#stbs-ap-provider').onchange = (e) => {
        g.aiProvider = e.target.value;
        slot.querySelector('#stbs-ap-custom-cfg').style.display = g.aiProvider === 'custom_openai' ? 'grid' : 'none';
        saveSettings();
    };
    slot.querySelector('#stbs-ap-url').onchange = (e) => { g.customApiUrl = e.target.value.trim(); saveSettings(); };
    slot.querySelector('#stbs-ap-key').onchange = (e) => { g.customApiKey = e.target.value.trim(); saveSettings(); };
    slot.querySelector('#stbs-ap-model').onchange = (e) => { g.customModel = e.target.value.trim(); saveSettings(); };
    slot.querySelector('#stbs-ap-gen-req').onclick = () => runGen(false);
    slot.querySelector('#stbs-ap-gen-rand').onclick = () => runGen(true);
    slot.querySelector('#stbs-ap-save-sel').onclick = () => {
        const picked = [];
        listEl.querySelectorAll('.stbs-ap-chk:checked').forEach((chk) => {
            const p = draftPalettes[Number(chk.dataset.idx)];
            if (p) picked.push(p);
        });
        if (picked.length === 0) return notify('请至少勾选 1 套色组', 'warning');
        if (!Array.isArray(s.customPalettes)) s.customPalettes = [];
        picked.forEach((p) => {
            const idx = s.customPalettes.findIndex((x) => x.id === p.id);
            if (idx >= 0) s.customPalettes[idx] = p;
            else s.customPalettes.push(p);
        });
        saveSettings();
        onRerenderAll();
        renderModalContent();
        notify(`已将 ${picked.length} 套 AI 色组加入角色色组池！`, 'success');
    };
}

/** 🌐 开源色卡库在线浏览器（支持内置默认源一键点选 + 自定义 URL + 单选/多选导入） */
function renderRemotePaletteBrowser(slot, effMode) {
    const s = getSettings();
    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>🌐 开源色卡库浏览器（点选默认源或贴入任意 JSON 地址）</b>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ph-close">收起</button>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;" id="stbs-ph-presets">
                ${BUILTIN_PALETTE_SOURCES.map((src) => `
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-ph-src" data-url="${escapeHtml(src.url)}" data-fb="${escapeHtml(src.localFallback || '')}">
                        ${escapeHtml(src.name)}
                    </button>
                `).join('')}
            </div>
            <div class="stbs-row">
                <input class="stbs-input" id="stbs-ph-url" placeholder="输入开源色卡 JSON 地址（支持 ST 格式 / Catppuccin / OpenColor / 通用 hex JSON）" style="flex:1; min-width:180px;" />
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ph-fetch">拉取色卡</button>
            </div>
            <div id="stbs-ph-status" class="stbs-muted">点上方任一默认开源源即可立刻浏览并勾选单选/多选导入。</div>
            <div id="stbs-ph-results" style="display:none; flex-direction:column; gap:8px;">
                <div class="stbs-row">
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ph-all">全选</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ph-none">取消全选</button>
                    </div>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ph-import-sel">✅ 导入已勾选色组</button>
                </div>
                <div class="stbs-grid-2" id="stbs-ph-grid" style="max-height:280px; overflow-y:auto;"></div>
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
            statusEl.textContent = `✅ 已加载 ${loadedList.length} 套色组（勾选你喜欢的单套或多套，点击右侧按钮导入）`;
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
                        ${check.warnings.length > 0 ? '<span class="stbs-muted" title="存在轻微对比度提醒">⚠️</span>' : '<span class="stbs-muted">AA✓</span>'}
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
    slot.querySelectorAll('.stbs-ph-src').forEach((btn) => {
        btn.onclick = () => doLoad(btn.dataset.url, btn.dataset.fb);
    });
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
            if (idx >= 0) custom[idx] = p;
            else custom.push(p);
        }
        s.customPalettes = custom;
        saveSettings();
        onRerenderAll();
        renderModalContent();
        notify(`已导入 ${picked.length} 套色组${warnCount ? `（其中 ${warnCount} 套有对比度提醒）` : ''}`, 'success');
    };
}

/** 🌐 在线样式库浏览器（内置社区精选样式包 + 自定义 URL 单选/多选导入） */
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
                <input class="stbs-input" id="stbs-sh-url" placeholder="输入样式包 JSON 地址…" style="flex:1; min-width:180px;" />
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-sh-fetch">拉取样式</button>
            </div>
            <div id="stbs-sh-status" class="stbs-muted">点上方默认样式包或贴入自定义样式 JSON URL 即可勾选导入。</div>
            <div id="stbs-sh-results" style="display:none; flex-direction:column; gap:8px;">
                <div class="stbs-row">
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-sh-all">全选</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-sh-none">取消全选</button>
                    </div>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-sh-import-sel">✅ 导入已勾选样式</button>
                </div>
                <div class="stbs-grid-2" id="stbs-sh-grid" style="max-height:240px; overflow-y:auto;"></div>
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
            statusEl.textContent = `✅ 已加载 ${loaded.length} 款样式，请勾选需要导入的款式：`;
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
    slot.querySelectorAll('.stbs-sh-src').forEach((btn) => {
        btn.onclick = () => doLoad(btn.dataset.url, btn.dataset.fb);
    });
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
        onRerenderAll();
        renderModalContent();
        notify(`成功导入 ${count} 款气泡样式`, 'success');
    };
}

/** 🤖 AI 样式工坊（支持酒馆当前模型 / 轻量小模型，随机或按要求出样式，实时预览满意再保存） */
function renderAiStyleWorkshop(slot, effMode) {
    const s = getSettings();
    const g = s.gender;
    const allPalettes = getAllPalettes();
    let previewPaletteIdx = 0;
    let draftRecipe = null;

    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>🤖 AI 气泡样式工坊（随机出 / 提要求出 · 预览满意再加入）</b>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ai-close">收起</button>
            </div>
            <div class="stbs-row">
                <span class="stbs-muted">生成模型来源（与性别补全共用配置）：</span>
                <select class="stbs-select" id="stbs-ai-provider" style="width:auto; min-width:190px;">
                    <option value="st_quiet" ${g.aiProvider === 'st_quiet' ? 'selected' : ''}>酒馆当前 API</option>
                    <option value="custom_openai" ${g.aiProvider === 'custom_openai' ? 'selected' : ''}>自定义轻量小模型</option>
                </select>
            </div>
            <div id="stbs-ai-custom-cfg" style="display:${g.aiProvider === 'custom_openai' ? 'grid' : 'none'};" class="stbs-grid-3">
                <input class="stbs-input" id="stbs-ai-url" placeholder="API URL（如 https://newapi.apizy.icu/v1）" value="${escapeHtml(g.customApiUrl || '')}" />
                <input class="stbs-input" id="stbs-ai-key" type="password" placeholder="API Key" value="${escapeHtml(g.customApiKey || '')}" />
                <input class="stbs-input" id="stbs-ai-model" placeholder="模型名（如 gpt-4o-mini）" value="${escapeHtml(g.customModel || '')}" />
            </div>
            <textarea class="stbs-textarea" id="stbs-ai-req" style="min-height:60px;" placeholder="说说你想要的样式要求（留空可直接点随机），例如：古风宣纸带右上角朱砂印章 / 赛博透明荧光切角 / 甜美手账蕾丝纸条…"></textarea>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ai-gen-req">✨ 按要求生成样式</button>
                <button type="button" class="stbs-btn" id="stbs-ai-gen-rand">🎲 随机灵感生成</button>
            </div>
            <div id="stbs-ai-status" class="stbs-muted">生成的样式会自动消毒并绑定色组变量，绝不影响酒馆其他界面。</div>
            <div id="stbs-ai-preview-wrap" style="display:none; flex-direction:column; gap:8px;">
                <div class="stbs-row">
                    <span id="stbs-ai-preview-meta" style="font-weight:700;"></span>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ai-swap-pal">🎨 换套色组看效果</button>
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ai-save">✅ 满意！加入样式池</button>
                    </div>
                </div>
                <div class="stbs-preview-stage" id="stbs-ai-preview-stage"></div>
            </div>
        </div>
    `;

    const statusEl = slot.querySelector('#stbs-ai-status');
    const previewWrap = slot.querySelector('#stbs-ai-preview-wrap');
    const previewStage = slot.querySelector('#stbs-ai-preview-stage');
    const previewMeta = slot.querySelector('#stbs-ai-preview-meta');

    const renderDraftPreview = () => {
        if (!draftRecipe) return;
        injectCustomStylesCss(draftRecipe);
        previewMeta.textContent = `预览：${draftRecipe.name}（${draftRecipe.desc}）`;
        previewStage.innerHTML = '';
        const pal = allPalettes[previewPaletteIdx % Math.max(1, allPalettes.length)];
        const makePreview = (type, name, mood, text) => {
            const el = buildBubbleElement({ type, rawName: name, rawMood: mood, bodyText: text, themeMode: effMode });
            // 强制套用临时预览样式类与当前试穿色组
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
        previewStage.appendChild(makePreview('dialogue', '林晚', '温柔', '这就是 AI 刚刚为你设计的新样式对白预览，点右侧可换色组验收！'));
        previewStage.appendChild(makePreview('thought', '沈砚', '若有所思', '心声状态下依然清晰保留虚线、思考小点与轻雾感。'));
        previewWrap.style.display = 'flex';
    };

    const runGen = async (isRandom) => {
        const req = isRandom ? '' : slot.querySelector('#stbs-ai-req').value;
        statusEl.textContent = isRandom ? '🎲 正在让模型自由发挥设计一款新样式…' : '✨ 正在按你的要求定制样式配方…';
        try {
            draftRecipe = await generateStyleWithAI({ requirement: req, provider: g.aiProvider });
            statusEl.textContent = '✅ 生成成功！下方可直接预览，满意就点「加入样式池」，不满意随时再生成一版。';
            renderDraftPreview();
        } catch (err) {
            statusEl.textContent = `❌ 生成失败：${err.message}`;
        }
    };

    slot.querySelector('#stbs-ai-close').onclick = () => { slot.innerHTML = ''; injectCustomStylesCss(); };
    slot.querySelector('#stbs-ai-provider').onchange = (e) => {
        g.aiProvider = e.target.value;
        slot.querySelector('#stbs-ai-custom-cfg').style.display = g.aiProvider === 'custom_openai' ? 'grid' : 'none';
        saveSettings();
    };
    slot.querySelector('#stbs-ai-url').onchange = (e) => { g.customApiUrl = e.target.value.trim(); saveSettings(); };
    slot.querySelector('#stbs-ai-key').onchange = (e) => { g.customApiKey = e.target.value.trim(); saveSettings(); };
    slot.querySelector('#stbs-ai-model').onchange = (e) => { g.customModel = e.target.value.trim(); saveSettings(); };
    slot.querySelector('#stbs-ai-gen-req').onclick = () => runGen(false);
    slot.querySelector('#stbs-ai-gen-rand').onclick = () => runGen(true);
    slot.querySelector('#stbs-ai-swap-pal').onclick = () => { previewPaletteIdx++; renderDraftPreview(); };
    slot.querySelector('#stbs-ai-save').onclick = () => {
        if (!draftRecipe) return;
        const saved = saveCustomStyleRecipe(draftRecipe);
        draftRecipe = null;
        onRerenderAll();
        renderModalContent();
        notify(`已将新样式「${saved.name}」加入样式池！`, 'success');
    };
}

/** 轻量内置/自定义色组编辑弹窗 */
function openPaletteEditor(palette, mode) {
    const s = getSettings();
    const c = palette[mode] || palette.dark;
    const editor = document.createElement('div');
    editor.className = 'stbs-card';
    editor.style.borderColor = '#8b5cf6';
    editor.innerHTML = `
        <div class="stbs-card-title">
            <span>✏️ 编辑色组：${escapeHtml(palette.name)}（${mode === 'dark' ? '夜间' : '日间'}模式）</span>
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
        <div id="stbs-ed-warn"></div>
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
        if (check.warnings.length > 0) {
            notify(check.warnings[0], 'warning');
        }
        if (palette.isBuiltin) {
            if (!s.editedBuiltinPalettes) s.editedBuiltinPalettes = {};
            const prev = s.editedBuiltinPalettes[palette.id] || {};
            s.editedBuiltinPalettes[palette.id] = { ...prev, [mode]: updatedMode };
        } else {
            s.customPalettes = (s.customPalettes || []).map((x) => (x.id === palette.id ? { ...x, [mode]: updatedMode } : x));
        }
        saveSettings();
        onRerenderAll();
        renderModalContent();
        notify('色组已保存', 'success');
    };
}

/* ---------- Tab 2: 规则分组（默认提示词复制 + AI 格式工坊 + 块级/对白/心声组 + 实时测试器） ---------- */
function renderRulesTab(body) {
    const s = getSettings();
    const rg = s.ruleGroups;
    const effMode = getEffectiveThemeMode();

    // 0) 格式提示词一键复制 + AI 格式与规则工坊入口卡片
    const promptCard = document.createElement('div');
    promptCard.className = 'stbs-card';
    promptCard.innerHTML = `
        <div class="stbs-card-title">
            <span>📋 格式提示词 & AI 规则联动工坊</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-copy-def-prompt">📋 复制默认提示词</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-toggle-def-prompt">查看默认全文</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-open-fmt-ai">🤖 AI 生成新格式并自动映射</button>
            </div>
        </div>
        <div class="stbs-muted">
            直接点「复制默认提示词」贴进酒馆预设即可用；如果想换成别的格式（或兼容旧角色卡写法），点「🤖 AI 生成新格式并自动映射」，AI 会同时为你写出提示词、配好正则映射并预览验收。
        </div>
        <div id="stbs-def-prompt-box" style="display:none; flex-direction:column; gap:6px;">
            <textarea class="stbs-textarea" readonly style="min-height:160px;">${escapeHtml(DEFAULT_FORMAT_PROMPT)}</textarea>
        </div>
        <div id="stbs-fmt-ai-slot"></div>
    `;
    body.appendChild(promptCard);

    promptCard.querySelector('#stbs-copy-def-prompt').onclick = async () => {
        const ok = await copyTextToClipboard(DEFAULT_FORMAT_PROMPT);
        notify(ok ? '已复制默认格式提示词，直接贴进酒馆预设或作者注释即可' : '复制失败，请点「查看默认全文」手动复制', ok ? 'success' : 'warning');
    };
    promptCard.querySelector('#stbs-toggle-def-prompt').onclick = () => {
        const box = promptCard.querySelector('#stbs-def-prompt-box');
        box.style.display = box.style.display === 'none' ? 'flex' : 'none';
    };
    promptCard.querySelector('#stbs-open-fmt-ai').onclick = () => {
        const slot = promptCard.querySelector('#stbs-fmt-ai-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        renderAiFormatWorkshop(slot, effMode);
    };

    const topInfo = document.createElement('div');
    topInfo.className = 'stbs-card';
    topInfo.innerHTML = `
        <div class="stbs-card-title">
            <span>🧩 自定义格式规则分组（多规则可同时开启，无缝兼容历史聊天）</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-rules-reset">恢复默认规则</button>
        </div>
        <div class="stbs-muted">
            默认开启 <code>[[BUBBLE|...]] ... [[END]]</code> 块标记，同时内置历史单行 <code>【对话|姓名|正文】</code> 与 <code>【心声|姓名|正文】</code> 兼容规则（无心情、无性别自动优雅降级）。你可以为不同角色卡在「对白组」或「心声组」添加任意多条正则规则并单独开关。
        </div>
    `;
    body.appendChild(topInfo);
    topInfo.querySelector('#stbs-rules-reset').onclick = () => {
        s.ruleGroups = createDefaultRuleGroups();
        saveSettings();
        onRerenderAll();
        renderModalContent();
        notify('已恢复默认规则分组');
    };

    const triggerRuleReparse = () => {
        saveSettings();
        const ctx = globalThis.SillyTavern?.getContext?.();
        if (ctx && typeof ctx.reloadCurrentChat === 'function') {
            ctx.reloadCurrentChat();
        } else {
            onRerenderAll();
        }
    };

    // 1) 块级规则组
    const blockCard = document.createElement('div');
    blockCard.className = 'stbs-card';
    blockCard.innerHTML = `<div class="stbs-card-title"><span>📦 块级多行规则（支持多行正文与流式输出）</span></div>`;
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
        el.querySelector('input').onchange = (e) => {
            r.enabled = e.target.checked; triggerRuleReparse();
        };
        blockCard.appendChild(el);
    });
    body.appendChild(blockCard);

    // 2) 对白组 & 心声组单行规则渲染辅助
    const renderSingleGroup = (title, groupKey, badge) => {
        const card = document.createElement('div');
        card.className = 'stbs-card';
        card.innerHTML = `
            <div class="stbs-card-title">
                <span>${title}</span>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-add-rule">+ 新增${badge}规则</button>
            </div>
        `;
        const list = rg[groupKey] || [];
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
                <div class="stbs-muted">捕获组索引：姓名 #${r.nameGroup || 0} ｜ 心情 #${r.moodGroup || 0}（0=无心情）｜ 正文 #${r.bodyGroup || 0}</div>
            `;
            el.querySelector('input').onchange = (e) => {
                r.enabled = e.target.checked; triggerRuleReparse();
            };
            const delBtn = el.querySelector('.stbs-del-rule');
            if (delBtn) {
                delBtn.onclick = () => {
                    rg[groupKey] = list.filter((x) => x.id !== r.id);
                    saveSettings();
                    onRerenderAll();
                    renderModalContent();
                };
            }
            card.appendChild(el);
        });

        card.querySelector('.stbs-add-rule').onclick = () => {
            const form = document.createElement('div');
            form.className = 'stbs-rule-item';
            form.style.borderColor = '#8b5cf6';
            form.innerHTML = `
                <div class="stbs-row">
                    <b>新增${badge}匹配规则</b>
                    <select class="stbs-select" id="r-mode" style="width:auto; min-width:170px;">
                        <option value="human">✨ 人话模板（免写正则，推荐）</option>
                        <option value="regex">⚙️ 高级正则模式</option>
                    </select>
                </div>
                <input class="stbs-input" id="r-name" placeholder="规则名称，例如：古风言念格式" />
                <div id="r-human-box" style="display:flex; flex-direction:column; gap:6px;">
                    <input class="stbs-input" id="r-tpl" placeholder="人话模板，如：【言|{name}|{mood}|{text}】 或 <对话|{name}|{text}>" />
                    <div class="stbs-muted">占位符：{name} 姓名（可省）、{mood} 心情（可省）、{text} 正文（必填）；自动兼容全半角符号与漏闭合括号。</div>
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
            card.appendChild(form);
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
                        saveSettings();
                        onRerenderAll();
                        renderModalContent();
                        notify(`已通过人话模板添加${badge}规则：${rule.name}`, 'success');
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
                    name,
                    enabled: true,
                    builtin: false,
                    pattern,
                    nameGroup: Number(form.querySelector('#r-ng').value) || 0,
                    moodGroup: Number(form.querySelector('#r-mg').value) || 0,
                    bodyGroup: Number(form.querySelector('#r-bg').value) || 1,
                    desc: '用户自定义规则',
                });
                saveSettings();
                onRerenderAll();
                renderModalContent();
                notify(`已添加${badge}规则：${name}`, 'success');
            };
        };

        body.appendChild(card);
    };

    renderSingleGroup('💬 对白规则组（可同时开启多条）', 'dialogueRules', '对白');
    renderSingleGroup('💭 心声规则组（可同时开启多条）', 'thoughtRules', '心声');

    // 3) 实时规则测试器
    const testCard = document.createElement('div');
    testCard.className = 'stbs-card';
    testCard.innerHTML = `
        <div class="stbs-card-title">
            <span>🧪 规则实时测试器</span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-run-test">立即解析预览</button>
        </div>
        <textarea class="stbs-textarea" id="stbs-test-input">酒馆的木门被推开，雨声灌了进来。
[[BUBBLE|type=对白|name=林晚|mood=温柔]]
这么大的雨，怎么还站在门口？
[[END]]
【心声|沈砚|她应该还没翻到最后一页。】
【对话|知薇|你回来啦。】
「最早无美化老聊天：纯直角引号也能直接变气泡。」
“最早无美化老聊天：纯双引号也能直接变气泡。”</textarea>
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
                    type: item.type,
                    rawName: item.name,
                    rawMood: item.mood,
                    bodyText: item.body,
                    themeMode: mode,
                }));
            }
        });
    };
    testCard.querySelector('#stbs-run-test').onclick = runTest;
    runTest();
}

/** 🤖 AI 格式提示词 + 规则自动映射工坊 */
function renderAiFormatWorkshop(slot, effMode) {
    const s = getSettings();
    const g = s.gender;
    let draftBundle = null;

    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>🤖 AI 自定义格式提示词 & 自动规则映射</b>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-fa-close">收起</button>
            </div>
            <div class="stbs-row">
                <span class="stbs-muted">生成模型来源（与样式工坊 / 性别补全共用）：</span>
                <select class="stbs-select" id="stbs-fa-provider" style="width:auto; min-width:190px;">
                    <option value="st_quiet" ${g.aiProvider === 'st_quiet' ? 'selected' : ''}>酒馆当前 API</option>
                    <option value="custom_openai" ${g.aiProvider === 'custom_openai' ? 'selected' : ''}>自定义轻量小模型</option>
                </select>
            </div>
            <div id="stbs-fa-custom-cfg" style="display:${g.aiProvider === 'custom_openai' ? 'grid' : 'none'};" class="stbs-grid-3">
                <input class="stbs-input" id="stbs-fa-url" placeholder="API URL（如 https://newapi.apizy.icu/v1）" value="${escapeHtml(g.customApiUrl || '')}" />
                <input class="stbs-input" id="stbs-fa-key" type="password" placeholder="API Key" value="${escapeHtml(g.customApiKey || '')}" />
                <input class="stbs-input" id="stbs-fa-model" placeholder="模型名（如 gpt-4o-mini）" value="${escapeHtml(g.customModel || '')}" />
            </div>
            <textarea class="stbs-textarea" id="stbs-fa-req" style="min-height:74px;" placeholder="描述你想要的格式，或直接贴一段旧角色卡的对话样例让 AI 反向配规则！例如：&#10;1）想要极简省 Token 格式：@姓名(心情): 说话内容 和 #姓名(心情): 心声内容&#10;2）帮我兼容旧卡样例：[沈砚-冷淡] 不用。 / (沈砚心想：她没发现)"></textarea>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-fa-gen">✨ 生成格式提示词 + 映射规则</button>
            </div>
            <div id="stbs-fa-status" class="stbs-muted">AI 会同时生成「酒馆格式提示词」「正则映射规则」与「自检样例」，并在下方实时渲染气泡供你验收。</div>
            <div id="stbs-fa-result" style="display:none; flex-direction:column; gap:10px;">
                <div class="stbs-row">
                    <b id="stbs-fa-title"></b>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-fa-apply-copy">✅ 写入规则组并复制提示词</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-fa-copy-only">📋 仅复制提示词</button>
                    </div>
                </div>
                <div>
                    <div class="stbs-muted" style="margin-bottom:4px;">生成的格式提示词（可微调后再复制）：</div>
                    <textarea class="stbs-textarea" id="stbs-fa-prompt" style="min-height:130px;"></textarea>
                </div>
                <div>
                    <div class="stbs-muted" style="margin-bottom:4px;">配套映射规则：</div>
                    <div id="stbs-fa-rules-preview" style="display:flex; flex-direction:column; gap:5px;"></div>
                </div>
                <div>
                    <div class="stbs-muted" style="margin-bottom:4px;">样例实时命中验收（用新规则真实解析渲染）：</div>
                    <div class="stbs-preview-stage" id="stbs-fa-bubble-preview"></div>
                </div>
            </div>
        </div>
    `;

    const statusEl = slot.querySelector('#stbs-fa-status');
    const resultWrap = slot.querySelector('#stbs-fa-result');
    const promptTa = slot.querySelector('#stbs-fa-prompt');
    const rulesPreview = slot.querySelector('#stbs-fa-rules-preview');
    const bubblePreview = slot.querySelector('#stbs-fa-bubble-preview');

    slot.querySelector('#stbs-fa-close').onclick = () => { slot.innerHTML = ''; };
    slot.querySelector('#stbs-fa-provider').onchange = (e) => {
        g.aiProvider = e.target.value;
        slot.querySelector('#stbs-fa-custom-cfg').style.display = g.aiProvider === 'custom_openai' ? 'grid' : 'none';
        saveSettings();
    };
    slot.querySelector('#stbs-fa-url').onchange = (e) => { g.customApiUrl = e.target.value.trim(); saveSettings(); };
    slot.querySelector('#stbs-fa-key').onchange = (e) => { g.customApiKey = e.target.value.trim(); saveSettings(); };
    slot.querySelector('#stbs-fa-model').onchange = (e) => { g.customModel = e.target.value.trim(); saveSettings(); };

    slot.querySelector('#stbs-fa-gen').onclick = async () => {
        const req = slot.querySelector('#stbs-fa-req').value;
        statusEl.textContent = '✨ 正在让模型生成格式提示词与正则映射规则…';
        resultWrap.style.display = 'none';
        try {
            draftBundle = await generateFormatAndRulesWithAI({ requirement: req, provider: g.aiProvider });
            slot.querySelector('#stbs-fa-title').textContent = `方案：${draftBundle.title}`;
            promptTa.value = draftBundle.promptText;

            // 展示生成的规则明细
            rulesPreview.innerHTML = '';
            const showRule = (tag, r) => {
                const row = document.createElement('div');
                row.className = 'stbs-code-line';
                row.textContent = r.pattern
                    ? `[${tag}] ${r.name} => ${r.pattern} (姓名#${r.nameGroup} 心情#${r.moodGroup} 正文#${r.bodyGroup})`
                    : `[${tag}] ${r.name} => 开始:${r.openPattern} | 结束:${r.closePattern}`;
                rulesPreview.appendChild(row);
            };
            draftBundle.blockRules.forEach((r) => showRule('块', r));
            draftBundle.dialogueRules.forEach((r) => showRule('对白', r));
            draftBundle.thoughtRules.forEach((r) => showRule('心声', r));

            // 用新规则直接解析 sampleOutput，实时渲染气泡验收！
            bubblePreview.innerHTML = '';
            const tempGroups = {
                blockRules: draftBundle.blockRules,
                dialogueRules: draftBundle.dialogueRules,
                thoughtRules: draftBundle.thoughtRules,
            };
            const parsed = testParseText(draftBundle.sampleOutput, tempGroups);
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
                        type: item.type,
                        rawName: item.name,
                        rawMood: item.mood,
                        bodyText: item.body,
                        themeMode: effMode,
                    }));
                }
            });

            statusEl.textContent = hitBubbles > 0
                ? `✅ 生成并通过自检！样例已精准解析出 ${hitBubbles} 个气泡，满意点「写入规则组并复制提示词」即可立即生效。`
                : '⚠️ 规则语法合法，但未能命中自带样例，建议点「生成」再试一次或微调描述。';
            resultWrap.style.display = 'flex';
        } catch (err) {
            statusEl.textContent = `❌ 生成失败：${err.message}`;
        }
    };

    slot.querySelector('#stbs-fa-copy-only').onclick = async () => {
        const ok = await copyTextToClipboard(promptTa.value);
        notify(ok ? '已复制格式提示词' : '复制失败，请手动全选复制', ok ? 'success' : 'warning');
    };

    slot.querySelector('#stbs-fa-apply-copy').onclick = async () => {
        if (!draftBundle) return;
        const added = applyFormatBundleRules(draftBundle);
        const copied = await copyTextToClipboard(promptTa.value);
        onRerenderAll();
        renderModalContent();
        notify(
            `已写入 ${added} 条映射规则并启用${copied ? '，提示词已复制到剪贴板！' : '（请手动复制提示词）'}`,
            'success',
        );
    };
}

/* ---------- Tab 3: 心情映射 ---------- */
function renderMoodsTab(body) {
    const s = getSettings();
    const buckets = getMoodBuckets();
    const mode = getEffectiveThemeMode();
    const overrides = s.moodOverrides || {};

    const infoCard = document.createElement('div');
    infoCard.className = 'stbs-card';
    infoCard.innerHTML = `
        <div class="stbs-card-title"><span>💊 8 大情绪家族桶（与角色色组完全解耦）</span></div>
        <div class="stbs-muted">路由优先级：手动映射 → 内置中文情绪词根语义归桶 → 陌生词确定性哈希兜底。</div>
        <div class="stbs-grid-2">
            ${buckets.map((b) => {
                const c = b[mode] || b.dark;
                return `
                    <div class="stbs-palette-item">
                        <div class="stbs-row">
                            <span class="stbs-mood" style="--stbs-mood-bg:${escapeHtml(c.bg)};--stbs-mood-border:${escapeHtml(c.border)};--stbs-mood-text:${escapeHtml(c.text)};">${escapeHtml(b.name)}</span>
                            <span class="stbs-muted">${escapeHtml(b.id)}</span>
                        </div>
                        <div class="stbs-muted">代表词根：${escapeHtml((b.keywords || []).slice(0, 10).join('、'))}…</div>
                    </div>
                `;
            }).join('')}
        </div>
    `;
    body.appendChild(infoCard);

    const mapCard = document.createElement('div');
    mapCard.className = 'stbs-card';
    mapCard.innerHTML = `
        <div class="stbs-card-title"><span>🎯 手动指定心情词归桶</span></div>
        <div class="stbs-row">
            <input class="stbs-input" id="stbs-mood-word" placeholder="输入心情词，例如：病娇 / 吃醋 / 摆烂" style="flex:1; min-width:160px;" />
            <select class="stbs-select" id="stbs-mood-bucket" style="width:auto; min-width:140px;">
                ${buckets.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
            </select>
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-mood-add">添加映射</button>
        </div>
        <div id="stbs-mood-list" style="display:flex; flex-direction:column; gap:6px;"></div>
    `;
    body.appendChild(mapCard);

    mapCard.querySelector('#stbs-mood-add').onclick = () => {
        const w = normalizeMood(mapCard.querySelector('#stbs-mood-word').value);
        const bid = mapCard.querySelector('#stbs-mood-bucket').value;
        if (!w) return notify('请输入心情词', 'warning');
        s.moodOverrides[w] = bid;
        saveSettings();
        onRerenderAll();
        renderModalContent();
    };

    const listEl = mapCard.querySelector('#stbs-mood-list');
    const entries = Object.entries(overrides);
    if (entries.length === 0) {
        listEl.innerHTML = '<div class="stbs-muted">暂无手动心情映射，目前全部由内置语义词根与稳定哈希自动归桶。</div>';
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
                saveSettings();
                onRerenderAll();
                renderModalContent();
            };
            listEl.appendChild(row);
        });
    }
}

/* ---------- Tab 4: 角色覆盖（全员重摇 + 自动扫描出场角色 + 单人锁）与三层性别 ---------- */
function renderCharactersTab(body) {
    const s = getSettings();
    const palettes = getAllPalettes();
    const styles = getAllStyles();
    const motions = getAllMotions();
    const overrides = s.characterOverrides || {};

    // 自动收集当前聊天页面中所有已出场的角色名 + 已保存的手动覆盖角色名
    const discoveredNames = new Map();
    try {
        document.querySelectorAll('#chat .stbs-bubble[data-stbs-norm]').forEach((el) => {
            const norm = el.dataset.stbsNorm || '';
            const disp = el.dataset.stbsName || norm;
            if (norm && disp !== '未知' && !discoveredNames.has(norm)) {
                discoveredNames.set(norm, disp);
            }
        });
    } catch { /* ignore */ }
    Object.keys(overrides).forEach((norm) => {
        if (norm && !discoveredNames.has(norm)) discoveredNames.set(norm, norm);
    });

    // 1) 全员重摇 + 手动新增角色
    const addCard = document.createElement('div');
    addCard.className = 'stbs-card';
    addCard.innerHTML = `
        <div class="stbs-card-title">
            <span>🎭 角色外观管理（已自动发现当前聊天出场角色 ${discoveredNames.size} 位）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ch-reroll-all">🎲 全员一键重摇</button>
                ${s.globalSeedSalt ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ch-reset-salt">恢复默认盐</button>' : ''}
            </div>
        </div>
        <div class="stbs-muted">所有已出场角色直接列在下方，点一下就能单独重摇或锁定色组/样式/动效/性别；也可直接点击聊天里的任意气泡头像就地修改。</div>
        <div class="stbs-row">
            <input class="stbs-input" id="stbs-ch-name" placeholder="手动添加未出场角色姓名，如：林晚" style="flex:1; min-width:160px;" />
            <button type="button" class="stbs-btn" id="stbs-ch-add-manual">+ 加入列表</button>
        </div>
        <div id="stbs-ch-list" style="display:flex; flex-direction:column; gap:8px; margin-top:4px;"></div>
    `;
    body.appendChild(addCard);

    addCard.querySelector('#stbs-ch-reroll-all').onclick = () => {
        s.globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        saveSettings();
        onRerenderAll();
        renderModalContent();
        notify('🎲 已全员重摇（手动锁定的角色保持不变）', 'success');
    };
    const resetSaltBtn = addCard.querySelector('#stbs-ch-reset-salt');
    if (resetSaltBtn) {
        resetSaltBtn.onclick = () => {
            s.globalSeedSalt = '';
            saveSettings();
            onRerenderAll();
            renderModalContent();
            notify('已恢复默认全局随机盐');
        };
    }
    addCard.querySelector('#stbs-ch-add-manual').onclick = () => {
        const raw = addCard.querySelector('#stbs-ch-name').value.trim();
        const norm = normalizeName(raw);
        if (!norm) return notify('请输入有效的角色姓名', 'warning');
        if (!s.characterOverrides[norm]) s.characterOverrides[norm] = {};
        saveSettings();
        renderModalContent();
    };

    const listEl = addCard.querySelector('#stbs-ch-list');
    if (discoveredNames.size === 0) {
        listEl.innerHTML = '<div class="stbs-muted">当前聊天还没有识别到出场角色；发一条对话或上方手动输入角色名即可管理。</div>';
    } else {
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
            row.querySelector('.stbs-ov-pal').onchange = (e) => {
                const t = ensureOv();
                if (e.target.value) t.paletteId = e.target.value; else delete t.paletteId;
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            row.querySelector('.stbs-ov-sty').onchange = (e) => {
                const t = ensureOv();
                if (e.target.value) t.styleId = e.target.value; else delete t.styleId;
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            row.querySelector('.stbs-ov-mot').onchange = (e) => {
                const t = ensureOv();
                if (e.target.value) t.dialogueMotion = e.target.value; else delete t.dialogueMotion;
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            row.querySelector('.stbs-ov-gen').onchange = (e) => {
                const t = ensureOv();
                if (e.target.value) t.gender = e.target.value; else delete t.gender;
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            row.querySelector('.stbs-ov-reroll').onclick = () => {
                const t = ensureOv();
                delete t.paletteId;
                delete t.styleId;
                delete t.dialogueMotion;
                delete t.thoughtMotion;
                t.rerollSalt = (Number(t.rerollSalt) || 0) + 1;
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            const delBtn = row.querySelector('.stbs-ov-del');
            if (delBtn) {
                delBtn.onclick = () => {
                    delete s.characterOverrides[norm];
                    saveSettings(); onRerenderAll(); renderModalContent();
                };
            }
            listEl.appendChild(row);
        });
    }

    // 2) 三层性别记录与可选异步模型补全
    const g = s.gender;
    const chatKey = getCurrentChatKey();
    const curSession = (g.sessionCache && g.sessionCache[chatKey]) || {};
    const genCard = document.createElement('div');
    genCard.className = 'stbs-card';
    genCard.innerHTML = `
        <div class="stbs-card-title"><span>❤️ 性别记录与可选模型补全</span></div>
        <div class="stbs-muted">优先级：全局手动映射 → 角色卡只读元数据 → 会话级记录（按 chatId 隔离）→ 可选异步补全 → 未知灰心。</div>
        <div class="stbs-grid-2">
            <label class="stbs-switch"><input type="checkbox" id="stbs-g-autorec" ${g.autoRecord ? 'checked' : ''} /> 开启会话级自动记录</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-g-ai" ${g.aiInferEnabled ? 'checked' : ''} /> 开启异步模型性别补全（默认关，失败静默）</label>
        </div>
        <div class="stbs-row">
            <span>补全模型来源</span>
            <select class="stbs-select" id="stbs-g-provider" style="width:auto; min-width:200px;">
                <option value="st_quiet" ${g.aiProvider === 'st_quiet' ? 'selected' : ''}>酒馆当前 API (generateQuietPrompt)</option>
                <option value="custom_openai" ${g.aiProvider === 'custom_openai' ? 'selected' : ''}>自定义轻量 OpenAI 兼容小模型</option>
            </select>
        </div>
        <div id="stbs-g-custom-box" style="display:${g.aiProvider === 'custom_openai' ? 'grid' : 'none'};" class="stbs-grid-3">
            <input class="stbs-input" id="stbs-g-url" placeholder="API Base URL（如 https://newapi.apizy.icu/v1）" value="${escapeHtml(g.customApiUrl || '')}" />
            <input class="stbs-input" id="stbs-g-key" type="password" placeholder="API Key" value="${escapeHtml(g.customApiKey || '')}" />
            <input class="stbs-input" id="stbs-g-model" placeholder="轻量模型名（如 gpt-4o-mini）" value="${escapeHtml(g.customModel || '')}" />
        </div>
        <div style="margin-top:4px; font-weight:700; font-size:12px;">当前会话已记录性别（${escapeHtml(chatKey)}）：</div>
        <div id="stbs-g-session-list" style="display:flex; flex-direction:column; gap:6px;"></div>
    `;
    body.appendChild(genCard);

    genCard.querySelector('#stbs-g-autorec').onchange = (e) => { g.autoRecord = e.target.checked; saveSettings(); };
    genCard.querySelector('#stbs-g-ai').onchange = (e) => { g.aiInferEnabled = e.target.checked; saveSettings(); };
    genCard.querySelector('#stbs-g-provider').onchange = (e) => {
        g.aiProvider = e.target.value;
        genCard.querySelector('#stbs-g-custom-box').style.display = g.aiProvider === 'custom_openai' ? 'grid' : 'none';
        saveSettings();
    };
    genCard.querySelector('#stbs-g-url').onchange = (e) => { g.customApiUrl = e.target.value.trim(); saveSettings(); };
    genCard.querySelector('#stbs-g-key').onchange = (e) => { g.customApiKey = e.target.value.trim(); saveSettings(); };
    genCard.querySelector('#stbs-g-model').onchange = (e) => { g.customModel = e.target.value.trim(); saveSettings(); };

    const sesEl = genCard.querySelector('#stbs-g-session-list');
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
                onRerenderAll();
                renderModalContent();
                notify(`已将「${norm}」提升为全局性别映射`, 'success');
            };
            row.querySelector('.stbs-del-ses').onclick = () => {
                delete curSession[norm];
                saveSettings();
                onRerenderAll();
                renderModalContent();
            };
            sesEl.appendChild(row);
        });
    }
}
