/**
 * ST-BubbleSkin v2.0.1 · 界面交互层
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
import { bindPanelGestures } from './panel-gestures.js';
import { renderVisualStyleEditor } from './style-editor.js';
import { renderCharsUnifiedSub } from './ui-characters.js';
import { renderCharsMoodSub as renderCharsMoodPanel } from './ui-moods.js';
import { renderAiModelHubSub as renderAiModelPanel } from './ui-models.js';
import { renderAiImageEngineSub } from './ui-image-gen.js';
import { renderAiPromptsSub } from './ui-prompts.js';
import { buildAvatarPromptWithAI, generateAvatarImage } from './image-gen.js';
import { saveAvatarBlob, deleteAvatarBlob, isIdbRef } from './avatar-store.js';

const APP_VERSION = 'v2.4.0';
const DEFAULT_PREVIEW_SAMPLE = `酒馆的木门被推开，风铃轻响了一声。
[[BUBBLE|type=对白|name=林晚|mood=温柔]]
外面雨这么大，快进来烤烤火吧。
[[END]]
[[BUBBLE|type=心声|name=沈砚|mood=警觉]]
门外的脚步声停在第三级台阶，不是熟客。
[[END]]
[[BUBBLE|type=对白|name=苏念|mood=欣喜]]
书我带来了，还温着一壶姜茶。
[[END]]`;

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
            { id: 'mood', label: '心情色标' },
        ],
    },
    {
        id: 'ai',
        icon: '✦',
        label: 'AI 助手',
        subs: [
            { id: 'model', label: '模型' },
            { id: 'image', label: '生图' },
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
let quickPop = null;
let quickBackdrop = null;
let prevBodyOverflow = '';
let mobileCanvasCollapsed = true;
let cleanupGestures = null;
let fabPeekTimer = null;

let aiStyleDraft = null;
let manualStyleDraft = null;
let aiStylePreviewPaletteIdx = 0;
let aiPaletteDrafts = [];
let aiFormatDraft = null;
let lastAiTestResult = null;

let previewFilter = 'all'; // all | dialogue | thought
let previewEditorOpen = false;
let previewFocusStyleId = '';
let previewFocusPaletteId = '';
let previewFocusMotionId = '';
let previewFocusChar = '';
let paletteSearch = '';
let paletteFilter = 'all'; // all | enabled | custom

function notify(msg, type = 'info') {
    try {
        if (typeof globalThis.toastr !== 'undefined' && typeof globalThis.toastr[type] === 'function') {
            globalThis.toastr[type](msg, 'BubbleSkin');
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

function scheduleFabPeek(fab, delay = 1500) {
    if (!fab) return;
    if (fabPeekTimer) clearTimeout(fabPeekTimer);
    fab.classList.remove('stbs-fab-peek');
    fabPeekTimer = setTimeout(() => {
        if (!fab.classList.contains('stbs-fab-dragging')) {
            fab.classList.add('stbs-fab-peek');
        }
    }, delay);
}

function mountFab() {
    if (document.getElementById('stbs-fab')) return;
    const fab = document.createElement('button');
    fab.id = 'stbs-fab';
    fab.type = 'button';
    fab.title = 'BubbleSkin 设置';
    fab.textContent = '💬';
    document.body.appendChild(fab);
    applyFabPosition(fab);
    syncFabVisibility();
    scheduleFabPeek(fab, 1500);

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
        if (fabPeekTimer) clearTimeout(fabPeekTimer);
        fab.classList.remove('stbs-fab-peek');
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
        scheduleFabPeek(fab, 1500);
    };

    fab.addEventListener('pointerup', endDrag);
    fab.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', () => applyFabPosition(fab));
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
 * 3. 角色快捷弹窗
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
        if (trigger.closest('#stbs-modal')) return;
        const bubble = trigger.closest('.stbs-bubble');
        if (!bubble) return;
        const displayName = bubble.dataset.stbsName || '';
        const norm = bubble.dataset.stbsNorm || '';
        if (!norm || displayName === '未知') {
            notify('未署名角色不支持固定外观', 'warning');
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

    const rawNorm = bubble.dataset.stbsRawNorm || norm;
    const isAliased = rawNorm && rawNorm !== norm;
    const pop = document.createElement('div');
    pop.id = 'stbs-quick-pop';
    if (getEffectiveThemeMode() === 'light') pop.classList.add('stbs-ui-light');
    pop.innerHTML = `
        <div class="stbs-qp-head">
            <span class="stbs-qp-title">${escapeHtml(displayName)}${isAliased ? ` <small style="opacity:.65;">→ ${escapeHtml(norm)}</small>` : ''}</span>
            <button type="button" class="stbs-qp-close" aria-label="关闭">×</button>
        </div>
        ${isAliased ? '<div class="stbs-qp-row"><button type="button" class="stbs-btn stbs-btn-sm" id="stbs-qp-unalias">拆开别名归并</button></div>' : ''}
        <div class="stbs-qp-row">
            <label>配色</label>
            <select id="stbs-qp-palette">
                <option value="">自动</option>
                ${palettes.map((p) => `<option value="${escapeHtml(p.id)}" ${ov.paletteId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}${p.enabled ? '' : '（已停用）'}</option>`).join('')}
            </select>
        </div>
        <div class="stbs-qp-row">
            <label>样式</label>
            <select id="stbs-qp-style">
                <option value="">自动</option>
                ${styles.map((st) => `<option value="${escapeHtml(st.id)}" ${ov.styleId === st.id ? 'selected' : ''}>${escapeHtml(st.name)}</option>`).join('')}
            </select>
        </div>
        <div class="stbs-qp-row">
            <label>${bblType === 'thought' ? '心声动效' : '对白动效'}</label>
            <select id="stbs-qp-motion">
                <option value="">跟随全局</option>
                <option value="none" ${currentMotionOv === 'none' ? 'selected' : ''}>关闭</option>
                ${motions.map((mt) => `<option value="${escapeHtml(mt.id)}" ${currentMotionOv === mt.id ? 'selected' : ''}>${escapeHtml(mt.name)}</option>`).join('')}
            </select>
        </div>
        <div class="stbs-qp-row">
            <label>头像图片链接（留空自动）</label>
            <input class="stbs-input" id="stbs-qp-avatar" placeholder="https://..." value="${escapeHtml(ov.avatarUrl || '')}" />
        </div>
        <div class="stbs-qp-row">
            <label>性别</label>
            <div class="stbs-qp-gender-group">
                <button type="button" class="stbs-qp-gbtn ${currentGender === 'female' ? 'active' : ''}" data-g="female">女</button>
                <button type="button" class="stbs-qp-gbtn ${currentGender === 'male' ? 'active' : ''}" data-g="male">男</button>
                <button type="button" class="stbs-qp-gbtn ${currentGender === 'unknown' ? 'active' : ''}" data-g="unknown">未知</button>
            </div>
        </div>
        <div id="stbs-qp-custom-slot"></div>
        <div id="stbs-qp-gen-status" class="stbs-muted" style="margin-bottom:4px;"></div>
        <div class="stbs-qp-actions">
            <button type="button" class="stbs-btn-primary" id="stbs-qp-gen-av">生成头像</button>
            <button type="button" id="stbs-qp-custom-style">定制样式</button>
            <button type="button" id="stbs-qp-reroll">随机</button>
            <button type="button" id="stbs-qp-open-all">更多</button>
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
        const cur = getSettings();
        if (!cur.characterOverrides[norm]) cur.characterOverrides[norm] = {};
        return cur.characterOverrides[norm];
    };

    pop.querySelector('.stbs-qp-close').onclick = closeQuickPopover;
    const unaliasBtn = pop.querySelector('#stbs-qp-unalias');
    if (unaliasBtn) {
        unaliasBtn.onclick = () => {
            const cur = getSettings();
            if (cur.aliases) delete cur.aliases[rawNorm];
            if (!Array.isArray(cur.aliasBlocklist)) cur.aliasBlocklist = [];
            if (!cur.aliasBlocklist.includes(rawNorm)) cur.aliasBlocklist.push(rawNorm);
            saveSettings(); onRerenderAll(); closeQuickPopover();
            notify(`已拆分「${displayName}」`);
        };
    }
    pop.querySelector('#stbs-qp-avatar').onchange = (ev) => {
        const target = ensureOv();
        const url = ev.target.value.trim();
        if (url) target.avatarUrl = url; else delete target.avatarUrl;
        saveSettings(); onRerenderAll();
    };
    pop.querySelector('#stbs-qp-gen-av').onclick = async (e) => {
        const btn = e.currentTarget;
        const stEl = pop.querySelector('#stbs-qp-gen-status');
        const moodBucketId = bubble.dataset.stbsMoodBucket || '';
        const moodWord = bubble.dataset.stbsMood || '';
        btn.disabled = true;
        stEl.textContent = 'AI 编写头像提示词…';
        try {
            const promptText = await buildAvatarPromptWithAI({
                norm,
                displayName,
                moodName: moodWord || '平静自然',
            });
            const blob = await generateAvatarImage({
                prompt: promptText,
                onProgress: (m) => { stEl.textContent = m; },
            });
            const ref = await saveAvatarBlob(`main_${norm}_${Date.now().toString(36)}`, blob);
            const target = ensureOv();
            if (isIdbRef(target.avatarUrl)) await deleteAvatarBlob(target.avatarUrl);
            target.avatarUrl = ref;
            if (moodBucketId) {
                if (!target.moodAvatars) target.moodAvatars = {};
                if (isIdbRef(target.moodAvatars[moodBucketId])) await deleteAvatarBlob(target.moodAvatars[moodBucketId]);
                target.moodAvatars[moodBucketId] = ref;
            }
            saveSettings(); onRerenderAll();
            stEl.textContent = '头像已更新';
            notify(`已生成「${displayName}」头像`, 'success');
        } catch (err) {
            stEl.textContent = `失败：${err.message}`;
            notify(err.message, 'error');
        } finally {
            btn.disabled = false;
        }
    };
    pop.querySelector('#stbs-qp-custom-style').onclick = () => {
        const slot = pop.querySelector('#stbs-qp-custom-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; injectCustomStylesCss(); return; }
        pop.style.width = '340px';
        const curStyleObj = styles.find((x) => x.id === ov.styleId && x.isCustom) || null;
        renderVisualStyleEditor(slot, {
            existing: curStyleObj || { name: `${displayName}专属`, badge: '专属' },
            notify,
            onPreview: (draft) => {
                injectCustomStylesCss(draft);
                document.querySelectorAll(`.stbs-bubble[data-stbs-norm="${CSS.escape(norm)}"]`).forEach((el) => {
                    el.className = el.className.replace(/stbs-style-[^\s]+/, 'stbs-style-__preview__');
                });
            },
            onCancel: () => { injectCustomStylesCss(); onRerenderAll(); },
            onSaved: (saved) => {
                ensureOv().styleId = saved.id;
                saveSettings(); onRerenderAll(); closeQuickPopover();
                notify(`已为「${displayName}」应用专属样式`, 'success');
            },
        });
    };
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
        notify(`已更新「${displayName}」的外观`);
    };
    pop.querySelector('#stbs-qp-open-all').onclick = () => {
        closeQuickPopover();
        activeMainTab = 'chars';
        activeSubByMain.chars = 'list';
        openSettingsModal();
    };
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

export function openSettingsModal() {
    closeQuickPopover();
    if (modalOverlay) {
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
                    <button type="button" class="stbs-icon-btn" id="stbs-fab-toggle" title="显示或隐藏悬浮入口"></button>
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
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-canvas-edit-btn">编辑样例</button>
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

    modalOverlay.querySelector('#stbs-fab-toggle').onclick = () => {
        const s = getSettings();
        s.fabVisible = !s.fabVisible;
        saveSettings();
        syncFabVisibility();
        renderModalContent();
        notify(s.fabVisible ? '已显示悬浮入口' : '已隐藏悬浮入口');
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
    modalOverlay.querySelector('#stbs-canvas-reset-focus').onclick = () => {
        previewFocusStyleId = '';
        previewFocusPaletteId = '';
        previewFocusMotionId = '';
        previewFocusChar = '';
        renderModalContent();
    };
    modalOverlay.querySelectorAll('#stbs-canvas-filter .stbs-pill').forEach((btn) => {
        btn.onclick = () => {
            previewFilter = btn.dataset.f;
            renderLiveCanvas();
        };
    });
    const editorBox = modalOverlay.querySelector('#stbs-canvas-editor');
    const editorTa = modalOverlay.querySelector('#stbs-canvas-ta');
    modalOverlay.querySelector('#stbs-canvas-edit-btn').onclick = () => {
        previewEditorOpen = !previewEditorOpen;
        editorBox.style.display = previewEditorOpen ? 'flex' : 'none';
        if (previewEditorOpen) {
            editorTa.value = getSettings().previewSampleText || DEFAULT_PREVIEW_SAMPLE;
        }
    };
    editorTa.oninput = () => {
        getSettings().previewSampleText = editorTa.value;
        saveSettings();
        renderLiveCanvas();
    };
    modalOverlay.querySelector('#stbs-canvas-sample-reset').onclick = () => {
        getSettings().previewSampleText = '';
        saveSettings();
        editorTa.value = DEFAULT_PREVIEW_SAMPLE;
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

function renderModalContent({ resetScroll = false } = {}) {
    if (!modalOverlay) return;
    syncUITheme();
    syncFabVisibility();

    const s = getSettings();
    const isAuto = (s.themeMode || 'auto') === 'auto';
    const eff = getEffectiveThemeMode();

    const fabBtn = modalOverlay.querySelector('#stbs-fab-toggle');
    if (fabBtn) {
        fabBtn.innerHTML = getFabToggleSvg(s.fabVisible !== false);
        fabBtn.classList.toggle('is-dim', s.fabVisible === false);
        fabBtn.title = s.fabVisible !== false ? '隐藏悬浮入口' : '显示悬浮入口';
    }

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
        if (currentSub === 'prompt') renderRulesPromptSub(body);
        else if (currentSub === 'dlg') renderRulesSingleGroupSub(body, '对白规则', 'dialogueRules', '对白');
        else if (currentSub === 'tht') renderRulesSingleGroupSub(body, '心声规则', 'thoughtRules', '心声');
        else if (currentSub === 'block_test') renderRulesBlockAndTestSub(body);
    } else if (activeMainTab === 'chars') {
        if (currentSub === 'mood') {
            renderCharsMoodPanel(body, { mode: eff, notify, onRerenderAll, renderModalContent });
        } else {
            renderCharsUnifiedSub(body, {
                previewFocusChar,
                setPreviewChar: (name) => {
                    previewFocusChar = name;
                    previewFocusStyleId = '';
                    previewFocusPaletteId = '';
                    previewFocusMotionId = '';
                    renderModalContent();
                },
                notify,
                onRerenderAll,
                renderModalContent,
            });
        }
    } else if (activeMainTab === 'ai') {
        if (currentSub === 'model') renderAiModelPanel(body, { notify, renderModalContent });
        else if (currentSub === 'image') renderAiImageEngineSub(body, { notify, renderModalContent });
        else if (currentSub === 'prompts') renderAiPromptsSub(body, { notify, renderModalContent });
        else if (currentSub === 'style') renderAiStyleSub(body);
        else if (currentSub === 'palette') renderAiPaletteSub(body);
        else if (currentSub === 'format') renderAiFormatSub(body);
    }

    body.scrollTop = prevScroll;
    renderLiveCanvas();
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

function renderLiveCanvas() {
    if (!modalOverlay) return;
    const body = modalOverlay.querySelector('#stbs-canvas-body');
    const titleEl = modalOverlay.querySelector('#stbs-canvas-title');
    const swapBtn = modalOverlay.querySelector('#stbs-canvas-swap-pal');
    const resetBtn = modalOverlay.querySelector('#stbs-canvas-reset-focus');
    if (!body) return;

    modalOverlay.querySelectorAll('#stbs-canvas-filter .stbs-pill').forEach((b) => {
        b.classList.toggle('active', b.dataset.f === previewFilter);
    });

    const s = getSettings();
    const effMode = getEffectiveThemeMode();
    const allPalettes = getAllPalettes();
    const allStyles = getAllStyles();
    const allMotions = getAllMotions();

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
        tip.className = 'stbs-canvas-narr';
        tip.textContent = `配色：${pal?.name || '默认'}`;
        body.appendChild(tip);
        const items = [
            { type: 'dialogue', name: '林晚', mood: '温柔', text: '雨还没停，进来坐会儿再走吧。' },
            { type: 'thought', name: '沈砚', mood: '警觉', text: '门外的脚步声停在第三级台阶，不是熟客。' },
        ];
        items.forEach((it) => {
            if (previewFilter !== 'all' && it.type !== previewFilter) return;
            const el = buildBubbleElement({ type: it.type, rawName: it.name, rawMood: it.mood, bodyText: it.text, themeMode: effMode });
            applyPreviewOverrides(el, { styleId: '__preview__', palette: pal, effMode });
            body.appendChild(el);
        });
        return;
    }

    injectCustomStylesCss();
    swapBtn.style.display = 'none';

    const focusPal = previewFocusPaletteId ? allPalettes.find((p) => p.id === previewFocusPaletteId) : null;
    const focusStyle = previewFocusStyleId ? allStyles.find((st) => st.id === previewFocusStyleId) : null;
    const focusMotion = previewFocusMotionId ? allMotions.find((mt) => mt.id === previewFocusMotionId) : null;
    const hasFocus = Boolean(focusPal || focusStyle || focusMotion || previewFocusChar);
    resetBtn.style.display = hasFocus ? 'inline-flex' : 'none';

    const tags = [
        previewFocusChar || '',
        focusStyle ? focusStyle.name : '',
        focusPal ? focusPal.name : '',
        focusMotion ? focusMotion.name : '',
    ].filter(Boolean);
    titleEl.textContent = tags.length > 0
        ? `预览 · ${tags.join(' / ')}`
        : (s.enabled ? `预览 · ${effMode === 'dark' ? '深色' : '浅色'}` : '预览（已停用）');

    if (previewFocusChar) {
        const samples = [
            { type: 'dialogue', mood: '温柔', text: '雨声小了些，我们出发吧。' },
            { type: 'thought', mood: '警觉', text: '前面那盏灯，刚才分明还是灭着的。' },
        ];
        samples.forEach((it) => {
            if (previewFilter !== 'all' && it.type !== previewFilter) return;
            const el = buildBubbleElement({
                type: it.type,
                rawName: previewFocusChar,
                rawMood: it.mood,
                bodyText: it.text,
                themeMode: effMode,
            });
            applyPreviewOverrides(el, {
                styleId: previewFocusStyleId,
                palette: focusPal,
                motionId: previewFocusMotionId,
                effMode,
            });
            body.appendChild(el);
        });
        return;
    }

    const rawSample = (s.previewSampleText && s.previewSampleText.trim()) ? s.previewSampleText : DEFAULT_PREVIEW_SAMPLE;
    const parsed = testParseText(rawSample, s.ruleGroups);
    parsed.forEach((item) => {
        if (item.kind === 'narration') {
            if (previewFilter !== 'all') return;
            const p = document.createElement('div');
            p.className = 'stbs-canvas-narr';
            p.textContent = item.body;
            body.appendChild(p);
            return;
        }
        if (previewFilter !== 'all' && item.type !== previewFilter) return;
        const el = buildBubbleElement({
            type: item.type,
            rawName: item.name || '林晚',
            rawMood: item.mood,
            bodyText: item.body,
            themeMode: effMode,
        });
        applyPreviewOverrides(el, {
            styleId: previewFocusStyleId,
            palette: focusPal,
            motionId: previewFocusMotionId,
            effMode,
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
        <div class="stbs-grid-2">
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-enabled" ${s.enabled ? 'checked' : ''} /> 启用气泡渲染</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-fab" ${s.fabVisible ? 'checked' : ''} /> 显示悬浮入口</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-user-right" ${s.alignUserRight ? 'checked' : ''} /> 自己靠右对齐</label>
            <div class="stbs-row">
                <span style="font-size:12px; color:var(--stbs-ui-muted);">心声头像</span>
                <select class="stbs-select" id="stbs-opt-tstyle" style="width:auto; min-width:136px;">
                    <option value="quiet" ${(s.thoughtAvatarStyle || 'quiet') === 'quiet' ? 'selected' : ''}>虚线思考点</option>
                    <option value="breathe" ${s.thoughtAvatarStyle === 'breathe' ? 'selected' : ''}>柔光呼吸</option>
                    <option value="minimal" ${s.thoughtAvatarStyle === 'minimal' ? 'selected' : ''}>极简细框</option>
                </select>
            </div>
        </div>
    `;
    body.appendChild(baseCard);

    baseCard.querySelector('#stbs-opt-enabled').onchange = (e) => {
        getSettings().enabled = e.target.checked;
        saveSettings(); syncFabVisibility(); onRerenderAll(); renderModalContent();
    };
    baseCard.querySelector('#stbs-opt-fab').onchange = (e) => {
        getSettings().fabVisible = e.target.checked;
        saveSettings(); syncFabVisibility();
    };
    baseCard.querySelector('#stbs-opt-user-right').onchange = (e) => {
        getSettings().alignUserRight = e.target.checked;
        saveSettings(); onRerenderAll(); renderModalContent();
    };
    baseCard.querySelector('#stbs-opt-tstyle').onchange = (e) => {
        getSettings().thoughtAvatarStyle = e.target.value;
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
        <div class="stbs-row">
            <span style="font-size:12px; color:var(--stbs-ui-muted);">气泡密度</span>
            <div class="stbs-pills">
                ${[['compact', '紧凑'], ['normal', '标准'], ['relaxed', '宽松']].map(([k, lb]) => `<button type="button" class="stbs-pill stbs-dens-pill ${(s.density || 'normal') === k ? 'active' : ''}" data-d="${k}">${lb}</button>`).join('')}
            </div>
        </div>
        <div class="stbs-row">
            <span style="font-size:12px; color:var(--stbs-ui-muted);">头像来源</span>
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-avm-pill ${(s.avatarMode || 'auto_card') === 'auto_card' ? 'active' : ''}" data-v="auto_card">优先角色图</button>
                <button type="button" class="stbs-pill stbs-avm-pill ${s.avatarMode === 'glyph' ? 'active' : ''}" data-v="glyph">仅文字</button>
            </div>
        </div>
        <div class="stbs-row">
            <span style="font-size:12px; color:var(--stbs-ui-muted);">旁白样式</span>
            <div class="stbs-pills">
                ${[['none', '无'], ['line', '细线'], ['paper', '纸底']].map(([k, lb]) => `<button type="button" class="stbs-pill stbs-narr-pill ${(s.narrationStyle || 'none') === k ? 'active' : ''}" data-n="${k}">${lb}</button>`).join('')}
            </div>
        </div>
        <div class="stbs-grid-2">
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-show-av" ${s.showAvatar !== false ? 'checked' : ''} /> 显示头像</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-show-heart" ${s.showGenderBadge !== false ? 'checked' : ''} /> 显示性别角标</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-show-mood" ${s.showMoodBadge !== false ? 'checked' : ''} /> 显示心情色标</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-inline" ${s.inlineExtract !== false ? 'checked' : ''} /> 提取行内混排对白</label>
        </div>
    `;
    body.appendChild(layoutCard);

    layoutCard.querySelectorAll('.stbs-dens-pill').forEach((btn) => {
        btn.onclick = () => { getSettings().density = btn.dataset.d; saveSettings(); onRerenderAll(); renderModalContent(); };
    });
    layoutCard.querySelectorAll('.stbs-avm-pill').forEach((btn) => {
        btn.onclick = () => { getSettings().avatarMode = btn.dataset.v; saveSettings(); onRerenderAll(); renderModalContent(); };
    });
    layoutCard.querySelectorAll('.stbs-narr-pill').forEach((btn) => {
        btn.onclick = () => { getSettings().narrationStyle = btn.dataset.n; saveSettings(); onRerenderAll(); renderModalContent(); };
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
        <div class="stbs-card-title"><span>渲染性能</span></div>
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

    const SCENE_PRESETS = [
        { id: 'omni', name: '全部风格', desc: '启用全部样式与配色', enableStyles: null, sampleStyle: '', dlgMotion: 'breathe', thtMotion: 'undercurrent' },
        { id: 'sujian', name: '清光素笺', desc: '书简、素线、折角与轻柔呼吸', enableStyles: ['pill', 'letter-center', 'edge-rider', 'folded', 'minimal-line', 'glass'], sampleStyle: 'letter-center', dlgMotion: 'breathe', thtMotion: 'mist' },
        { id: 'yelan', name: '夜色浮光', desc: '霓虹、玻璃、渐变与斜向掠光', enableStyles: ['neon', 'glass', 'card', 'gradient', 'edge-rider', 'terminal-cli', 'chamfer-cut'], sampleStyle: 'neon', dlgMotion: 'sheen', thtMotion: 'undercurrent' },
        { id: 'gujuan', name: '古卷印笺', desc: '古卷宋体、竖排、折角与涟漪', enableStyles: ['scroll-ornate', 'scroll', 'rail-left', 'letter-center', 'folded', 'stamp', 'xuan-seal'], sampleStyle: 'scroll-ornate', dlgMotion: 'halo', thtMotion: 'ripple' },
    ];
    const sceneCard = document.createElement('div');
    sceneCard.className = 'stbs-card';
    sceneCard.innerHTML = `
        <div class="stbs-card-title">
            <span>主题预设</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-global-reroll-top">重新随机</button>
        </div>
        <div class="stbs-grid-2">
            ${SCENE_PRESETS.map((sc) => `
                <button type="button" class="stbs-btn ${s.activeScenePreset === sc.id ? 'stbs-btn-primary' : ''} stbs-scene-btn" data-id="${escapeHtml(sc.id)}" style="text-align:left; display:flex; flex-direction:column; gap:2px; padding:9px 11px;">
                    <span style="font-weight:700;">${escapeHtml(sc.name)}</span>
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
        };
    });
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
            renderModalContent();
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
            delBtn.onclick = () => {
                deleteCustomStyleRecipe(st.id);
                if (previewFocusStyleId === st.id) previewFocusStyleId = '';
                onRerenderAll(); renderModalContent();
                notify('已删除样式');
            };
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
        renderRemotePaletteBrowser(slot, effMode);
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
                delBtn.onclick = () => {
                    const cur = getSettings();
                    cur.customPalettes = (cur.customPalettes || []).filter((x) => x.id !== p.id);
                    if (previewFocusPaletteId === p.id) previewFocusPaletteId = '';
                    saveSettings(); onRerenderAll(); renderModalContent();
                };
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

function renderRemotePaletteBrowser(slot, effMode) {
    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>在线配色库</b>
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
                <input class="stbs-input" id="stbs-ph-url" placeholder="输入配色 JSON 链接" style="flex:1; min-width:160px;" />
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ph-fetch">获取</button>
            </div>
            <div id="stbs-ph-status" class="stbs-muted"></div>
            <div id="stbs-ph-results" style="display:none; flex-direction:column; gap:8px;">
                <div class="stbs-row">
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ph-all">全选</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ph-none">取消</button>
                    </div>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ph-import-sel">导入所选</button>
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
        statusEl.textContent = '正在获取…';
        resWrap.style.display = 'none';
        try {
            loadedList = await fetchPaletteSource(url, fallback || null);
            statusEl.textContent = `已加载 ${loadedList.length} 套配色`;
            gridEl.innerHTML = '';
            loadedList.forEach((p, idx) => {
                const c = p[effMode] || p.dark;
                const el = document.createElement('label');
                el.className = 'stbs-palette-item';
                el.style.cursor = 'pointer';
                el.innerHTML = `
                    <div class="stbs-row">
                        <span style="font-weight:700; display:flex; align-items:center; gap:6px;">
                            <input type="checkbox" class="stbs-ph-chk" data-idx="${idx}" checked />
                            <span>${escapeHtml(p.name)}</span>
                        </span>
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
            statusEl.textContent = `获取失败：${err.message}`;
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
        if (picked.length === 0) return notify('请至少选择一项', 'warning');
        const cur = getSettings();
        const custom = cur.customPalettes || [];
        for (const p of picked) {
            const idx = custom.findIndex((x) => x.id === p.id);
            if (idx >= 0) custom[idx] = p; else custom.push(p);
        }
        cur.customPalettes = custom;
        saveSettings(); onRerenderAll(); renderModalContent();
        notify(`已导入 ${picked.length} 套配色`, 'success');
    };
}

function renderRemoteStyleBrowser(slot) {
    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>在线样式库</b>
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
                <input class="stbs-input" id="stbs-sh-url" placeholder="输入样式包 JSON 链接" style="flex:1; min-width:160px;" />
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-sh-fetch">获取</button>
            </div>
            <div id="stbs-sh-status" class="stbs-muted"></div>
            <div id="stbs-sh-results" style="display:none; flex-direction:column; gap:8px;">
                <div class="stbs-row">
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-sh-all">全选</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-sh-none">取消</button>
                    </div>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-sh-import-sel">导入所选</button>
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
        statusEl.textContent = '正在获取…';
        resWrap.style.display = 'none';
        try {
            loaded = await fetchStyleSource(url, fallback || null);
            statusEl.textContent = `已加载 ${loaded.length} 款样式`;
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
            statusEl.textContent = `获取失败：${err.message}`;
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
        if (count === 0) return notify('请至少选择一项', 'warning');
        onRerenderAll(); renderModalContent();
        notify(`已导入 ${count} 款样式`, 'success');
    };
}

/* ==========================================================================
 * 7. 规则（prompt / dlg / tht / block_test）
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
            <span>格式提示词</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-copy-def-prompt">复制</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-go-ai-format">AI 定制</button>
            </div>
        </div>
        <textarea class="stbs-textarea" readonly style="min-height:240px;">${escapeHtml(DEFAULT_FORMAT_PROMPT)}</textarea>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-copy-def-prompt').onclick = async () => {
        const ok = await copyTextToClipboard(DEFAULT_FORMAT_PROMPT);
        notify(ok ? '已复制' : '复制失败，请手动复制', ok ? 'success' : 'warning');
    };
    card.querySelector('#stbs-go-ai-format').onclick = () => navigateTo('ai', 'format');
}

function renderRulesSingleGroupSub(body, title, groupKey, badge) {
    const rg = getSettings().ruleGroups;
    const list = rg[groupKey] || [];

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>${title}</span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-add-rule">+ 添加规则</button>
        </div>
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
            <div class="stbs-muted">姓名 #${r.nameGroup || 0} · 心情 #${r.moodGroup || 0} · 正文 #${r.bodyGroup || 0}</div>
        `;
        el.querySelector('input').onchange = (e) => { r.enabled = e.target.checked; triggerRuleReparse(); renderLiveCanvas(); };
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
                <b>添加${badge}规则</b>
                <select class="stbs-select" id="r-mode" style="width:auto; min-width:140px;">
                    <option value="human">快捷模板</option>
                    <option value="regex">正则表达式</option>
                </select>
            </div>
            <input class="stbs-input" id="r-name" placeholder="规则名称" />
            <div id="r-human-box" style="display:flex; flex-direction:column; gap:6px;">
                <input class="stbs-input" id="r-tpl" placeholder="模板示例：【言|{name}|{mood}|{text}】" />
                <div class="stbs-muted">变量：{name} 姓名、{mood} 心情、{text} 正文</div>
            </div>
            <div id="r-regex-box" style="display:none; flex-direction:column; gap:6px;">
                <input class="stbs-input" id="r-pat" placeholder="正则表达式" />
                <div class="stbs-grid-3">
                    <label>姓名组 <input type="number" min="0" class="stbs-input" id="r-ng" value="1" /></label>
                    <label>心情组 <input type="number" min="0" class="stbs-input" id="r-mg" value="0" /></label>
                    <label>正文组 <input type="number" min="1" class="stbs-input" id="r-bg" value="2" /></label>
                </div>
            </div>
            <div style="display:flex; gap:8px;">
                <button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" id="r-save">保存</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="r-cancel">取消</button>
            </div>
        `;
        card.insertBefore(form, card.children[1] || null);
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
                if (!tpl) return notify('请填写模板', 'warning');
                try {
                    const rule = compileHumanTemplateToRule(tpl, name || `${badge}模板`);
                    rg[groupKey].push(rule);
                    saveSettings(); onRerenderAll(); renderModalContent();
                    notify('已添加规则', 'success');
                } catch (err) {
                    notify(`模板无效：${err.message}`, 'error');
                }
                return;
            }
            const pattern = form.querySelector('#r-pat').value.trim();
            if (!name || !pattern) return notify('请填写名称与正则表达式', 'warning');
            try { new RegExp(pattern, 'u'); } catch (err) { return notify(`正则无效：${err.message}`, 'error'); }
            rg[groupKey].push({
                id: `custom-${Date.now().toString(36)}`,
                name, enabled: true, builtin: false, pattern,
                nameGroup: Number(form.querySelector('#r-ng').value) || 0,
                moodGroup: Number(form.querySelector('#r-mg').value) || 0,
                bodyGroup: Number(form.querySelector('#r-bg').value) || 1,
                desc: '自定义规则',
            });
            saveSettings(); onRerenderAll(); renderModalContent();
            notify('已添加规则', 'success');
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
            <span>多行块规则</span>
            <div style="display:flex; gap:6px;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-add-block">+ 添加块规则</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-rules-reset">恢复默认</button>
            </div>
        </div>
        <div class="stbs-muted">用于跨多行书写的对白或心声（由“开始行”与“结束行”包裹）。</div>
    `;
    (rg.blockRules || []).forEach((r) => {
        const el = document.createElement('div');
        el.className = 'stbs-rule-item';
        el.innerHTML = `
            <div class="stbs-row">
                <label class="stbs-switch"><input type="checkbox" ${r.enabled ? 'checked' : ''} /> <b>${escapeHtml(r.name)}</b></label>
                ${!r.builtin ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-del-blk">删除</button>' : '<span class="stbs-muted">内置</span>'}
            </div>
            <div class="stbs-code-line">开始: ${escapeHtml(r.openPattern)}</div>
            <div class="stbs-code-line">结束: ${escapeHtml(r.closePattern)}</div>
        `;
        el.querySelector('input').onchange = (e) => { r.enabled = e.target.checked; triggerRuleReparse(); renderLiveCanvas(); };
        const delBtn = el.querySelector('.stbs-del-blk');
        if (delBtn) {
            delBtn.onclick = () => {
                rg.blockRules = rg.blockRules.filter((x) => x.id !== r.id);
                saveSettings(); onRerenderAll(); renderModalContent();
            };
        }
        blockCard.appendChild(el);
    });

    blockCard.querySelector('#stbs-add-block').onclick = () => {
        if (blockCard.querySelector('#stbs-add-blk-form')) return;
        const form = document.createElement('div');
        form.id = 'stbs-add-blk-form';
        form.className = 'stbs-rule-item';
        form.style.borderColor = '#8b5cf6';
        form.innerHTML = `
            <b>添加多行块规则</b>
            <input class="stbs-input" id="b-name" placeholder="规则名称" />
            <input class="stbs-input" id="b-open" placeholder="开始行正则，如：^\\s*\\[\\[SAY\\|([^\\]]+)\\]\\]\\s*$" />
            <input class="stbs-input" id="b-close" placeholder="结束行正则，如：^\\s*\\[\\[/SAY\\]\\]\\s*$" />
            <div style="display:flex; gap:8px;">
                <button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" id="b-save">保存</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="b-cancel">取消</button>
            </div>
        `;
        blockCard.insertBefore(form, blockCard.children[2] || null);
        form.querySelector('#b-cancel').onclick = () => form.remove();
        form.querySelector('#b-save').onclick = () => {
            const name = form.querySelector('#b-name').value.trim();
            const openPattern = form.querySelector('#b-open').value.trim();
            const closePattern = form.querySelector('#b-close').value.trim();
            if (!name || !openPattern || !closePattern) return notify('请填写完整名称与开始/结束正则', 'warning');
            try { new RegExp(openPattern, 'u'); new RegExp(closePattern, 'u'); } catch (err) { return notify(`正则无效：${err.message}`, 'error'); }
            rg.blockRules.push({
                id: `custom-blk-${Date.now().toString(36)}`,
                name, enabled: true, builtin: false, openPattern, closePattern, desc: '自定义块规则',
            });
            saveSettings(); onRerenderAll(); renderModalContent();
            notify('已添加块规则', 'success');
        };
    };

    blockCard.querySelector('#stbs-rules-reset').onclick = () => {
        getSettings().ruleGroups = createDefaultRuleGroups();
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('已恢复默认规则');
    };
    body.appendChild(blockCard);

    const testCard = document.createElement('div');
    testCard.className = 'stbs-card';
    testCard.innerHTML = `
        <div class="stbs-card-title">
            <span>解析测试</span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-open-canvas-edit">在预览区编辑测试</button>
        </div>
        <div class="stbs-muted">右侧预览画布已实时使用当前全部规则解析，可随时点击「编辑样例」贴入任意文本验证。</div>
    `;
    body.appendChild(testCard);
    testCard.querySelector('#stbs-open-canvas-edit').onclick = () => {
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
            box.style.display = 'flex';
            ta.value = getSettings().previewSampleText || DEFAULT_PREVIEW_SAMPLE;
            ta.focus();
        }
        renderLiveCanvas();
    };
}

/* ==========================================================================
 * 8. 角色（list / mood / gender）
 * ========================================================================== */
function renderCharsListSub(body) {
    const s = getSettings();
    const palettes = getAllPalettes();
    const styles = getAllStyles();
    const motions = getAllMotions();
    const overrides = s.characterOverrides || {};

    const discoveredNames = new Map();
    const inChatNorms = new Set();
    try {
        document.querySelectorAll('#chat .stbs-bubble[data-stbs-norm]').forEach((el) => {
            const norm = el.dataset.stbsNorm || '';
            const disp = el.dataset.stbsName || norm;
            if (norm && disp !== '未知') {
                inChatNorms.add(norm);
                if (!discoveredNames.has(norm)) discoveredNames.set(norm, disp);
            }
        });
    } catch { /* ignore */ }
    Object.keys(overrides).forEach((norm) => {
        if (norm && !discoveredNames.has(norm)) discoveredNames.set(norm, norm);
    });

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>角色外观（${discoveredNames.size}）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ch-reroll-all">重新随机</button>
                ${s.globalSeedSalt ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ch-reset-salt">重置随机</button>' : ''}
            </div>
        </div>
        <div class="stbs-row">
            <input class="stbs-input" id="stbs-ch-name" placeholder="输入角色名称" style="flex:1; min-width:150px;" />
            <button type="button" class="stbs-btn" id="stbs-ch-add-manual">+ 添加</button>
        </div>
        <div id="stbs-ch-list" style="display:flex; flex-direction:column; gap:8px;"></div>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-ch-reroll-all').onclick = () => {
        getSettings().globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        saveSettings(); onRerenderAll(); renderModalContent();
        notify('已重新分配外观');
    };
    const resetSaltBtn = card.querySelector('#stbs-ch-reset-salt');
    if (resetSaltBtn) {
        resetSaltBtn.onclick = () => {
            getSettings().globalSeedSalt = '';
            saveSettings(); onRerenderAll(); renderModalContent();
            notify('已重置');
        };
    }
    card.querySelector('#stbs-ch-add-manual').onclick = () => {
        const norm = normalizeName(card.querySelector('#stbs-ch-name').value.trim());
        if (!norm) return notify('请输入角色名称', 'warning');
        const cur = getSettings();
        if (!cur.characterOverrides[norm]) cur.characterOverrides[norm] = {};
        saveSettings(); renderModalContent();
    };

    const listEl = card.querySelector('#stbs-ch-list');
    if (discoveredNames.size === 0) {
        listEl.innerHTML = '<div class="stbs-muted">暂无已识别角色</div>';
        return;
    }

    discoveredNames.forEach((displayName, norm) => {
        const ov = overrides[norm] || {};
        const isManualOnly = !inChatNorms.has(norm);
        const vis = resolveCharacterVisual({ rawName: displayName, isUnknown: false });
        const ensureOv = () => {
            const cur = getSettings();
            if (!cur.characterOverrides[norm]) cur.characterOverrides[norm] = {};
            return cur.characterOverrides[norm];
        };
        const row = document.createElement('div');
        row.className = `stbs-rule-item ${previewFocusChar === displayName ? 'is-previewing' : ''}`;
        row.innerHTML = `
            <div class="stbs-row">
                <span>
                    <b>${escapeHtml(displayName)}</b>
                    <span class="stbs-muted"> · ${escapeHtml(vis.palette?.name || '')} · ${escapeHtml(vis.style?.name || '')}</span>
                </span>
                <div style="display:flex; gap:5px;">
                    <button type="button" class="stbs-btn stbs-btn-sm ${previewFocusChar === displayName ? 'stbs-btn-primary' : ''} stbs-ov-preview">${previewFocusChar === displayName ? '预览中' : '预览'}</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-ov-reroll">随机</button>
                    ${overrides[norm] ? `<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-ov-del">${isManualOnly ? '删除' : '重置'}</button>` : ''}
                </div>
            </div>
            <div class="stbs-grid-2">
                <select class="stbs-select stbs-ov-pal">
                    <option value="">配色：自动</option>
                    ${palettes.map((p) => `<option value="${escapeHtml(p.id)}" ${ov.paletteId === p.id ? 'selected' : ''}>配色：${escapeHtml(p.name)}</option>`).join('')}
                </select>
                <select class="stbs-select stbs-ov-sty">
                    <option value="">样式：自动</option>
                    ${styles.map((st) => `<option value="${escapeHtml(st.id)}" ${ov.styleId === st.id ? 'selected' : ''}>样式：${escapeHtml(st.name)}</option>`).join('')}
                </select>
                <select class="stbs-select stbs-ov-mot">
                    <option value="">动效：跟随全局</option>
                    <option value="none" ${ov.dialogueMotion === 'none' ? 'selected' : ''}>动效：关闭</option>
                    ${motions.map((mt) => `<option value="${escapeHtml(mt.id)}" ${ov.dialogueMotion === mt.id ? 'selected' : ''}>动效：${escapeHtml(mt.name)}</option>`).join('')}
                </select>
                <select class="stbs-select stbs-ov-gen">
                    <option value="">性别：自动</option>
                    <option value="female" ${ov.gender === 'female' ? 'selected' : ''}>性别：女</option>
                    <option value="male" ${ov.gender === 'male' ? 'selected' : ''}>性别：男</option>
                    <option value="unknown" ${ov.gender === 'unknown' ? 'selected' : ''}>性别：未知</option>
                </select>
            </div>
            <input class="stbs-input stbs-ov-av" placeholder="自定义头像图片链接（选填）" value="${escapeHtml(ov.avatarUrl || '')}" />
        `;
        row.querySelector('.stbs-ov-av').onchange = (e) => {
            const t = ensureOv();
            const u = e.target.value.trim();
            if (u) t.avatarUrl = u; else delete t.avatarUrl;
            previewFocusChar = displayName;
            saveSettings(); onRerenderAll(); renderModalContent();
        };
        row.querySelector('.stbs-ov-preview').onclick = () => {
            previewFocusChar = previewFocusChar === displayName ? '' : displayName;
            previewFocusStyleId = '';
            previewFocusPaletteId = '';
            previewFocusMotionId = '';
            renderModalContent();
        };
        row.querySelector('.stbs-ov-pal').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.paletteId = e.target.value; else delete t.paletteId; previewFocusChar = displayName; saveSettings(); onRerenderAll(); renderModalContent(); };
        row.querySelector('.stbs-ov-sty').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.styleId = e.target.value; else delete t.styleId; previewFocusChar = displayName; saveSettings(); onRerenderAll(); renderModalContent(); };
        row.querySelector('.stbs-ov-mot').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.dialogueMotion = e.target.value; else delete t.dialogueMotion; previewFocusChar = displayName; saveSettings(); onRerenderAll(); renderModalContent(); };
        row.querySelector('.stbs-ov-gen').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.gender = e.target.value; else delete t.gender; previewFocusChar = displayName; saveSettings(); onRerenderAll(); renderModalContent(); };
        row.querySelector('.stbs-ov-reroll').onclick = () => {
            const t = ensureOv();
            delete t.paletteId; delete t.styleId; delete t.dialogueMotion; delete t.thoughtMotion;
            t.rerollSalt = (Number(t.rerollSalt) || 0) + 1;
            previewFocusChar = displayName;
            saveSettings(); onRerenderAll(); renderModalContent();
        };
        const delBtn = row.querySelector('.stbs-ov-del');
        if (delBtn) {
            delBtn.onclick = () => {
                delete getSettings().characterOverrides[norm];
                if (previewFocusChar === displayName) previewFocusChar = '';
                saveSettings(); onRerenderAll(); renderModalContent();
            };
        }
        listEl.appendChild(row);
    });

    // 别名归并卡片
    const aliasCard = document.createElement('div');
    aliasCard.className = 'stbs-card';
    const aliasEntries = Object.entries(s.aliases || {});
    aliasCard.innerHTML = `
        <div class="stbs-card-title"><span>称呼归并</span></div>
        <div class="stbs-grid-2">
            <label class="stbs-switch"><input type="checkbox" id="stbs-al-auto" ${s.aliasAutoMatch !== false ? 'checked' : ''} /> 自动识别昵称与敬称</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-al-ai" ${s.aliasAiInfer ? 'checked' : ''} /> AI 辅助识别别名</label>
        </div>
        <div class="stbs-row">
            <input class="stbs-input" id="stbs-al-from" placeholder="别名，如：晚晚" style="flex:1; min-width:100px;" />
            <span class="stbs-muted">→</span>
            <input class="stbs-input" id="stbs-al-to" placeholder="归并至，如：林晚" style="flex:1; min-width:100px;" />
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-al-add">绑定</button>
        </div>
        <div id="stbs-al-list" style="display:flex; flex-direction:column; gap:6px;">
            ${aliasEntries.length === 0
                ? '<div class="stbs-muted">暂无手动归并</div>'
                : aliasEntries.map(([a, b]) => `<div class="stbs-row stbs-rule-item"><span><b>${escapeHtml(a)}</b> → ${escapeHtml(b)}</span><button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-al-del" data-a="${escapeHtml(a)}">移除</button></div>`).join('')}
        </div>
    `;
    body.appendChild(aliasCard);
    aliasCard.querySelector('#stbs-al-auto').onchange = (e) => { getSettings().aliasAutoMatch = e.target.checked; saveSettings(); onRerenderAll(); };
    aliasCard.querySelector('#stbs-al-ai').onchange = (e) => { getSettings().aliasAiInfer = e.target.checked; saveSettings(); };
    aliasCard.querySelector('#stbs-al-add').onclick = () => {
        const from = normalizeName(aliasCard.querySelector('#stbs-al-from').value.trim());
        const to = normalizeName(aliasCard.querySelector('#stbs-al-to').value.trim());
        if (!from || !to || from === to) return notify('请填写有效的别名与主名', 'warning');
        const cur = getSettings();
        if (!cur.aliases) cur.aliases = {};
        cur.aliases[from] = to;
        cur.aliasBlocklist = (cur.aliasBlocklist || []).filter((x) => x !== from);
        saveSettings(); onRerenderAll(); renderModalContent();
        notify(`已归并：${from} → ${to}`);
    };
    aliasCard.querySelectorAll('.stbs-al-del').forEach((btn) => {
        btn.onclick = () => {
            delete getSettings().aliases[btn.dataset.a];
            saveSettings(); onRerenderAll(); renderModalContent();
        };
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
        <div class="stbs-card-title"><span>自定义映射</span></div>
        <div class="stbs-row">
            <input class="stbs-input" id="stbs-mood-word" placeholder="心情词，例如：病娇" style="flex:1; min-width:140px;" />
            <select class="stbs-select" id="stbs-mood-bucket" style="width:auto; min-width:120px;">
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
        getSettings().moodOverrides[w] = bid;
        saveSettings(); onRerenderAll(); renderModalContent();
    };

    const listEl = mapCard.querySelector('#stbs-mood-list');
    const entries = Object.entries(overrides);
    if (entries.length === 0) {
        listEl.innerHTML = '<div class="stbs-muted">暂无自定义映射</div>';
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
                delete getSettings().moodOverrides[word];
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            listEl.appendChild(row);
        });
    }

    const infoCard = document.createElement('div');
    infoCard.className = 'stbs-card';
    infoCard.innerHTML = `
        <div class="stbs-card-title"><span>情绪色系</span></div>
        <div class="stbs-grid-2">
            ${buckets.map((b) => {
                const c = b[mode] || b.dark;
                return `
                    <div class="stbs-palette-item">
                        <div class="stbs-row">
                            <span class="stbs-mood" style="--stbs-mood-bg:${escapeHtml(c.bg)};--stbs-mood-border:${escapeHtml(c.border)};--stbs-mood-text:${escapeHtml(c.text)};">${escapeHtml(b.name)}</span>
                        </div>
                        <div class="stbs-muted">${escapeHtml((b.keywords || []).slice(0, 8).join('、'))}</div>
                    </div>
                `;
            }).join('')}
        </div>
    `;
    body.appendChild(infoCard);
}

function renderCharsGenderSub(body) {
    const g = getSettings().gender;
    const chatKey = getCurrentChatKey();
    const curSession = (g.sessionCache && g.sessionCache[chatKey]) || {};

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title"><span>性别识别</span></div>
        <div class="stbs-grid-2">
            <label class="stbs-switch"><input type="checkbox" id="stbs-g-autorec" ${g.autoRecord ? 'checked' : ''} /> 记住当前会话结果</label>
            <label class="stbs-switch"><input type="checkbox" id="stbs-g-ai" ${g.aiInferEnabled ? 'checked' : ''} /> AI 辅助识别</label>
        </div>
        <div id="stbs-g-ai-banner-slot"></div>
        <div style="margin-top:4px; font-weight:700; font-size:12px;">当前会话记录</div>
        <div id="stbs-g-session-list" style="display:flex; flex-direction:column; gap:6px;"></div>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-g-ai-banner-slot').appendChild(createAiStatusBanner());
    card.querySelector('#stbs-g-autorec').onchange = (e) => { getSettings().gender.autoRecord = e.target.checked; saveSettings(); };
    card.querySelector('#stbs-g-ai').onchange = (e) => { getSettings().gender.aiInferEnabled = e.target.checked; saveSettings(); };

    const sesEl = card.querySelector('#stbs-g-session-list');
    const sesEntries = Object.entries(curSession);
    if (sesEntries.length === 0) {
        sesEl.innerHTML = '<div class="stbs-muted">暂无记录</div>';
    } else {
        sesEntries.forEach(([norm, val]) => {
            const row = document.createElement('div');
            row.className = 'stbs-row stbs-rule-item';
            row.innerHTML = `
                <span><b>${escapeHtml(norm)}</b> · ${val === 'female' ? '女' : val === 'male' ? '男' : '未知'}</span>
                <div style="display:flex; gap:6px;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-promote">设为全局</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-del-ses">移除</button>
                </div>
            `;
            row.querySelector('.stbs-promote').onclick = () => {
                promoteGenderToGlobal(norm, val);
                onRerenderAll(); renderModalContent();
                notify('已设为全局');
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
 * 9. AI 助手（model / style / palette / format）
 * ========================================================================== */
function renderAiModelHubSub(body) {
    const g = getSettings().gender;
    const fetched = Array.isArray(g.fetchedModels) ? g.fetchedModels : [];
    const isCustom = g.aiProvider === 'custom_openai';

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title"><span>模型配置</span></div>

        <div class="stbs-row">
            <span style="font-weight:600;">服务来源</span>
            <select class="stbs-select" id="stbs-hub-provider" style="width:auto; min-width:210px;">
                <option value="custom_openai" ${isCustom ? 'selected' : ''}>自定义接口（OpenAI 兼容）</option>
                <option value="st_quiet" ${!isCustom ? 'selected' : ''}>当前聊天接口</option>
            </select>
        </div>

        <div id="stbs-hub-custom-box" style="display:${isCustom ? 'flex' : 'none'}; flex-direction:column; gap:10px;">
            <div style="display:flex; flex-direction:column; gap:4px;">
                <label class="stbs-muted">接口地址</label>
                <input class="stbs-input" id="stbs-hub-url" placeholder="https://example.com/v1" value="${escapeHtml(g.customApiUrl || '')}" />
            </div>
            <div style="display:flex; flex-direction:column; gap:4px;">
                <label class="stbs-muted">API 密钥</label>
                <div class="stbs-row">
                    <input class="stbs-input" id="stbs-hub-key" type="password" placeholder="sk-..." value="${escapeHtml(g.customApiKey || '')}" style="flex:1;" />
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-hub-toggle-key">显示</button>
                </div>
            </div>
            <div style="display:flex; flex-direction:column; gap:6px;">
                <div class="stbs-row">
                    <label class="stbs-muted">模型${fetched.length ? `（${fetched.length} 个可用）` : ''}</label>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-hub-fetch">获取模型</button>
                </div>
                <div class="stbs-grid-2">
                    <select class="stbs-select" id="stbs-hub-model-select" ${fetched.length === 0 ? 'disabled' : ''}>
                        ${fetched.length === 0
                            ? '<option value="">点击「获取模型」加载列表</option>'
                            : `<option value="">选择模型</option>${fetched.map((m) => `<option value="${escapeHtml(m)}" ${g.customModel === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}`}
                    </select>
                    <input class="stbs-input" id="stbs-hub-model-input" placeholder="或输入模型名称" value="${escapeHtml(g.customModel || '')}" />
                </div>
            </div>
        </div>

        <div class="stbs-row" style="padding-top:6px; border-top:1px solid var(--stbs-ui-border-soft);">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-hub-test">测试连接</button>
            <div id="stbs-hub-status" style="flex:1; font-size:12px;">
                ${lastAiTestResult
                    ? (lastAiTestResult.ok
                        ? `<span class="stbs-status-ok">已连接 · ${lastAiTestResult.latencyMs} ms</span>`
                        : `<span class="stbs-status-err">${escapeHtml(lastAiTestResult.error)}</span>`)
                    : ''}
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
        getSettings().gender.aiProvider = e.target.value;
        lastAiTestResult = null;
        saveSettings();
        renderModalContent();
    };
    urlEl.onchange = () => { getSettings().gender.customApiUrl = urlEl.value.trim(); saveSettings(); };
    keyEl.onchange = () => { getSettings().gender.customApiKey = keyEl.value.trim(); saveSettings(); };
    card.querySelector('#stbs-hub-toggle-key').onclick = (e) => {
        const show = keyEl.type === 'password';
        keyEl.type = show ? 'text' : 'password';
        e.target.textContent = show ? '隐藏' : '显示';
    };
    selEl.onchange = () => {
        if (!selEl.value) return;
        getSettings().gender.customModel = selEl.value;
        inpEl.value = selEl.value;
        saveSettings();
    };
    inpEl.onchange = () => {
        const val = inpEl.value.trim();
        getSettings().gender.customModel = val;
        if (fetched.includes(val)) selEl.value = val;
        saveSettings();
    };

    card.querySelector('#stbs-hub-fetch').onclick = async (e) => {
        const btn = e.currentTarget;
        const curG = getSettings().gender;
        curG.customApiUrl = urlEl.value.trim();
        curG.customApiKey = keyEl.value.trim();
        saveSettings();
        btn.disabled = true;
        btn.textContent = '获取中…';
        statusEl.innerHTML = '<span class="stbs-muted">正在获取模型列表…</span>';
        try {
            const ids = await fetchAvailableModels(curG.customApiUrl, curG.customApiKey);
            notify(`已获取 ${ids.length} 个模型`, 'success');
            lastAiTestResult = null;
            renderModalContent();
        } catch (err) {
            btn.disabled = false;
            btn.textContent = '获取模型';
            statusEl.innerHTML = `<span class="stbs-status-err">${escapeHtml(err.message)}</span>`;
            notify(err.message, 'error');
        }
    };

    card.querySelector('#stbs-hub-test').onclick = async (e) => {
        const btn = e.currentTarget;
        const curG = getSettings().gender;
        curG.customApiUrl = urlEl.value.trim();
        curG.customApiKey = keyEl.value.trim();
        curG.customModel = inpEl.value.trim();
        saveSettings();
        btn.disabled = true;
        btn.textContent = '测试中…';
        statusEl.innerHTML = '<span class="stbs-muted">正在连接…</span>';
        try {
            const res = await testAiConnection();
            lastAiTestResult = res;
            statusEl.innerHTML = `<span class="stbs-status-ok">已连接 · ${res.latencyMs} ms</span>`;
            notify(`已连接 · ${res.latencyMs} ms`, 'success');
        } catch (err) {
            lastAiTestResult = { ok: false, error: err.message };
            statusEl.innerHTML = `<span class="stbs-status-err">${escapeHtml(err.message)}</span>`;
            notify(err.message, 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = '测试连接';
        }
    };
}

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
                    type: item.type, rawName: item.name, rawMood: item.mood, bodyText: item.body, themeMode: effMode,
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
