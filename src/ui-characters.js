/**
 * ST-BubbleSkin · 角色 -> 角色列表（合并性别识别 + 对话隔离 + 全局人物切换 + 折叠摘要卡 + 多情绪头像）
 */

import { escapeHtml, normalizeName, getAvatarGlyph, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings, DEMO_CHAR_KEY, DEMO_CHAR_NAME, createDemoCharacterOverride } from './settings.js';
import { getAllStyles, resolveCharacterVisual } from './palettes.js';
import { getAllMotions, resolveBubbleMotion } from './motion.js';
import { getCurrentChatKey, resolveGender } from './gender.js';
import { resolveAvatarImageUrl, suggestAliasesWithAI } from './aliases.js';
import { renderCharacterAvatarSection, mountThumbImg } from './ui-char-avatars.js';
import { renderMoodPortraitPanel } from './ui-mood-portrait.js';
import {
    rerollCharacterTrueRandom,
    openCharPalettePicker,
    openCharStylePicker,
    openCharMotionPicker,
} from './ui-char-pickers.js';

const ICO_DICE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3.5"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg>';
const ICO_STAR_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const ICO_STAR_ON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const ICO_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/></svg>';
const ICO_CHEV_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const ICO_CHEV_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
const ICO_SPARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>';
const ICO_RESET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';

let charScope = 'chat'; // chat | global | all
const expandedNorms = new Set();
const activeCharTab = new Map(); // norm -> 'avatar' | 'alias'

export function renderCharsUnifiedSub(body, { mode = 'dark', previewFocusChar, setPreviewChar, notify, onRerenderAll, renderModalContent }) {
    const s = getSettings();
    const g = s.gender;
    const chatKey = getCurrentChatKey();
    const styles = getAllStyles();
    const motions = getAllMotions();
    const overrides = s.characterOverrides || {};
    const curSessionGender = (g.sessionCache && g.sessionCache[chatKey]) || {};

    // 1) 收集当前对话出场角色 + 净化历史预览误写入的样式名假角色
    const inChatDomNorms = new Set();
    const inChatNorms = new Set();
    const displayMap = new Map();
    try {
        document.querySelectorAll('#chat .stbs-bubble[data-stbs-norm]').forEach((el) => {
            const norm = el.dataset.stbsNorm || '';
            const disp = el.dataset.stbsName || norm;
            if (norm && disp !== '未知') {
                inChatDomNorms.add(norm);
                inChatNorms.add(norm);
                if (!displayMap.has(norm)) displayMap.set(norm, disp);
            }
        });
    } catch { /* ignore */ }

    const styleGhostNames = new Set(['沈砚', '苏念', '示例人物']);
    styles.forEach((st) => {
        if (!st?.name) return;
        styleGhostNames.add(normalizeName(st.name));
        styleGhostNames.add(normalizeName(st.name.slice(0, 4)));
    });
    let purgedGhosts = false;
    Object.keys(curSessionGender).forEach((norm) => {
        if (norm && styleGhostNames.has(norm) && !inChatDomNorms.has(norm) && !overrides[norm]) {
            delete curSessionGender[norm];
            purgedGhosts = true;
        }
    });
    if (purgedGhosts) saveSettings();

    Object.keys(curSessionGender).forEach((norm) => {
        if (norm) { inChatNorms.add(norm); if (!displayMap.has(norm)) displayMap.set(norm, norm); }
    });
    Object.entries(overrides).forEach(([norm, ov]) => {
        if (!norm) return;
        if (Array.isArray(ov?.seenChats) && ov.seenChats.includes(chatKey)) inChatNorms.add(norm);
        if (!displayMap.has(norm)) displayMap.set(norm, norm);
    });

    const visibleList = Array.from(displayMap.entries()).filter(([norm]) => {
        const ov = overrides[norm];
        const isGlobal = Boolean(ov?.isGlobal);
        if (charScope === 'chat') return inChatNorms.has(norm);
        if (charScope === 'global') return isGlobal;
        return true;
    });
    const renderItems = [
        ...visibleList.map(([norm, displayName]) => ({ norm, displayName, isDemo: false })),
        { norm: DEMO_CHAR_KEY, displayName: s.demoProfile?.displayName || DEMO_CHAR_NAME, isDemo: true },
    ];

    // 顶部筛选 + 4 枚状态开关胶囊带 + 添加角色 + 全员随机
    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>角色列表（${visibleList.length}）</span>
            <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ch-reroll-all">全员随机</button>
                ${s.globalSeedSalt ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ch-reset-salt">重置随机</button>' : ''}
            </div>
        </div>
        <div class="stbs-flag-bar">
            <button type="button" class="stbs-flag-chip ${g.autoRecord ? 'is-on' : ''}" id="stbs-fg-autorec" title="记住当前会话性别识别结果"><i></i>会话性别</button>
            <button type="button" class="stbs-flag-chip ${g.aiInferEnabled ? 'is-on' : ''}" id="stbs-fg-gai" title="使用 AI 自动推断角色性别"><i></i>AI 判性别</button>
            <button type="button" class="stbs-flag-chip ${s.aliasAutoMatch !== false ? 'is-on' : ''}" id="stbs-fg-alauto" title="自动识别昵称与敬称归并"><i></i>自动别名</button>
            <button type="button" class="stbs-flag-chip ${s.aliasAiInfer ? 'is-on' : ''}" id="stbs-fg-alai" title="使用 AI 辅助识别角色别称"><i></i>AI 判别名</button>
        </div>
        <div class="stbs-row">
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'chat' ? 'active' : ''}" data-sc="chat">当前对话</button>
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'global' ? 'active' : ''}" data-sc="global">全局人物</button>
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'all' ? 'active' : ''}" data-sc="all">全部</button>
            </div>
            <div style="display:flex; gap:6px; flex:1; min-width:150px;">
                <input class="stbs-input" id="stbs-ch-name" placeholder="添加角色名" style="flex:1;" />
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ch-add">+ 添加</button>
            </div>
        </div>
        <div id="stbs-ch-list" style="display:flex; flex-direction:column; gap:7px;"></div>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-fg-autorec').onclick = () => { getSettings().gender.autoRecord = !getSettings().gender.autoRecord; saveSettings(); renderModalContent(); };
    card.querySelector('#stbs-fg-gai').onclick = () => { getSettings().gender.aiInferEnabled = !getSettings().gender.aiInferEnabled; saveSettings(); renderModalContent(); };
    card.querySelector('#stbs-fg-alauto').onclick = () => { getSettings().aliasAutoMatch = getSettings().aliasAutoMatch === false; saveSettings(); onRerenderAll(); renderModalContent(); };
    card.querySelector('#stbs-fg-alai').onclick = () => { getSettings().aliasAiInfer = !getSettings().aliasAiInfer; saveSettings(); renderModalContent(); };
    card.querySelectorAll('.stbs-cs-pill').forEach((btn) => {
        btn.onclick = () => { charScope = btn.dataset.sc; renderModalContent(); };
    });
    card.querySelector('#stbs-ch-reroll-all').onclick = () => {
        getSettings().globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        saveSettings(); onRerenderAll(); renderModalContent(); notify('已重新分配外观');
    };
    const resetSalt = card.querySelector('#stbs-ch-reset-salt');
    if (resetSalt) resetSalt.onclick = () => { getSettings().globalSeedSalt = ''; saveSettings(); onRerenderAll(); renderModalContent(); };
    card.querySelector('#stbs-ch-add').onclick = () => {
        const norm = normalizeName(card.querySelector('#stbs-ch-name').value.trim());
        if (!norm) return notify('请输入角色名称', 'warning');
        const cur = getSettings();
        if (!cur.characterOverrides[norm]) cur.characterOverrides[norm] = { seenChats: [chatKey] };
        else {
            if (!Array.isArray(cur.characterOverrides[norm].seenChats)) cur.characterOverrides[norm].seenChats = [];
            if (!cur.characterOverrides[norm].seenChats.includes(chatKey)) cur.characterOverrides[norm].seenChats.push(chatKey);
        }
        if (charScope === 'global') cur.characterOverrides[norm].isGlobal = true;
        expandedNorms.add(norm);
        saveSettings(); renderModalContent();
    };

    const listEl = card.querySelector('#stbs-ch-list');
    if (visibleList.length === 0) {
        const emptyHint = document.createElement('div');
        emptyHint.className = 'stbs-muted';
        emptyHint.textContent = charScope === 'global' ? '暂无全局人物，点击角色右侧星标即可跨对话保留' : '当前对话暂无已识别角色';
        listEl.appendChild(emptyHint);
    }
    renderItems.forEach(({ norm, displayName, isDemo }) => {
        const ov = isDemo ? (s.demoProfile || {}) : (overrides[norm] || {});
        const isGlobal = Boolean(ov.isGlobal);
        const isExpanded = expandedNorms.has(norm);
        const vis = resolveCharacterVisual({ rawName: isDemo ? DEMO_CHAR_KEY : displayName, isUnknown: false });
        const gInfo = resolveGender(isDemo ? DEMO_CHAR_KEY : displayName, false);
        const moodCount = Object.keys(ov.moodAvatars || {}).length;
        const ensureOv = () => {
            const cur = getSettings();
            if (isDemo) {
                if (!cur.demoProfile) cur.demoProfile = createDemoCharacterOverride();
                return cur.demoProfile;
            }
            if (!cur.characterOverrides[norm]) cur.characterOverrides[norm] = { seenChats: [chatKey] };
            return cur.characterOverrides[norm];
        };

        const myAliases = isDemo
            ? (Array.isArray(ov.demoAliases) ? ov.demoAliases : [])
            : Object.entries(s.aliases || {}).filter(([, target]) => target === norm).map(([al]) => al);
        const curTab = activeCharTab.get(norm) || 'avatar';
        const previewTarget = isDemo ? DEMO_CHAR_KEY : displayName;
        const isPreviewing = isDemo ? (!previewFocusChar || previewFocusChar === DEMO_CHAR_KEY) : (previewFocusChar === displayName);
        const palColors = vis.palette ? (vis.palette[mode] || vis.palette.dark || {}) : {};
        const dlgM = resolveBubbleMotion({ type: 'dialogue', rawName: isDemo ? DEMO_CHAR_KEY : displayName, styleId: vis.style?.id || 'pill' });
        const thtM = resolveBubbleMotion({ type: 'thought', rawName: isDemo ? DEMO_CHAR_KEY : displayName, styleId: vis.style?.id || 'pill' });
        const mLabel = (ovVal, resId) => {
            if (ovVal === 'none') return '关';
            if (ovVal === 'random') return '随机';
            const f = motions.find((x) => x.id === resId);
            return f ? f.name.slice(0, 2) : '默认';
        };
        const motionChipText = `${mLabel(ov.dialogueMotion, dlgM.id)}/${mLabel(ov.thoughtMotion, thtM.id)}`;
        const genderChipText = gInfo.gender === 'female' ? '♀ 女' : (gInfo.gender === 'male' ? '♂ 男' : '? 未知');
        const gColor = gInfo.gender === 'female' ? '#e94b6a' : (gInfo.gender === 'male' ? '#3b8ef0' : '#7b8494');

        const row = document.createElement('div');
        row.className = `stbs-char-card ${isPreviewing ? 'is-previewing' : ''}`;
        row.innerHTML = `
            <div class="stbs-char-head">
                <div class="stbs-char-thumb"><span>${escapeHtml(getAvatarGlyph(displayName))}</span><i style="background:${gColor};"></i></div>
                <div class="stbs-char-meta">
                    <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                        <b>${escapeHtml(displayName)}</b>
                        ${isDemo ? '<span class="stbs-demo-tag">演示</span>' : ''}
                        ${moodCount > 0 ? `<span class="stbs-muted">${moodCount}图</span>` : ''}
                        ${myAliases.length > 0 ? `<span class="stbs-muted">${myAliases.length}别称</span>` : ''}
                    </div>
                </div>
                <div style="display:flex; gap:2px; align-items:center;">
                    <button type="button" class="stbs-row-ico stbs-ch-dice" title="随机重摇全套外观与动效">${ICO_DICE}</button>
                    ${!isDemo ? `<button type="button" class="stbs-row-ico ${isGlobal ? 'star-on' : ''} stbs-ch-star" title="${isGlobal ? '取消全局收藏' : '设为全局人物'}">${isGlobal ? ICO_STAR_ON : ICO_STAR_OFF}</button>` : ''}
                    ${isDemo
                        ? `<button type="button" class="stbs-row-ico stbs-ch-demo-reset" title="恢复演示默认">${ICO_RESET}</button>`
                        : `<button type="button" class="stbs-row-ico danger stbs-ch-del" title="${inChatNorms.has(norm) ? '重置外观配置' : '删除角色'}">${ICO_TRASH}</button>`}
                    <button type="button" class="stbs-row-ico stbs-ch-exp" title="${isExpanded ? '收起' : '展开头像与别称'}">${isExpanded ? ICO_CHEV_UP : ICO_CHEV_DOWN}</button>
                </div>
            </div>
            <div class="stbs-attr-bar">
                <button type="button" class="stbs-attr-chip ${ov.paletteId ? 'is-locked' : ''} stbs-ac-pal" title="点击选择配色">
                    <span class="stbs-attr-dot" style="background:${escapeHtml(palColors.accent || palColors.bg || '#8b5cf6')};"></span>
                    <span>${escapeHtml(vis.palette?.name || '配色')}</span>
                </button>
                <button type="button" class="stbs-attr-chip ${ov.styleId ? 'is-locked' : ''} stbs-ac-sty" title="点击选择气泡样式">
                    <span>${escapeHtml(vis.style?.name || '样式')}</span>
                </button>
                <button type="button" class="stbs-attr-chip ${(ov.dialogueMotion || ov.thoughtMotion) ? 'is-locked' : ''} stbs-ac-mot" title="点击分别设置对白与心声动效">
                    <span>✦ ${escapeHtml(motionChipText)}</span>
                </button>
                <button type="button" class="stbs-attr-chip ${ov.gender ? 'is-locked' : ''} stbs-ac-gen" title="点击循环切换性别">
                    <span>${genderChipText}</span>
                </button>
                <button type="button" class="stbs-attr-chip ${ov.alignSide ? 'is-locked' : ''} stbs-ac-side" title="点击循环切换站位（自动 / 靠左 / 靠右）">
                    <span>${ov.alignSide === 'left' ? '靠左' : (ov.alignSide === 'right' ? '靠右' : '站位')}</span>
                </button>
                <button type="button" class="stbs-attr-chip ${myAliases.length > 0 ? 'is-locked' : ''} stbs-ac-alias" title="点击管理该角色别称">
                    <span>别称${myAliases.length > 0 ? ` (${myAliases.length})` : ''}</span>
                </button>
            </div>
            <div class="stbs-char-detail" style="display:${isExpanded ? 'flex' : 'none'};"></div>
        `;

        const avRef = resolveAvatarImageUrl(norm, displayName, '');
        if (avRef) mountThumbImg(row.querySelector('.stbs-char-thumb'), avRef);

        const applyChange = () => {
            saveSettings();
            if (!isDemo) onRerenderAll();
            setPreviewChar(previewTarget);
        };

        row.querySelector('.stbs-ch-dice').onclick = (e) => {
            e.stopPropagation();
            rerollCharacterTrueRandom(ensureOv(), {
                curPaletteId: vis.palette?.id || '',
                curStyleId: vis.style?.id || '',
                curDlgMotion: dlgM.id,
                curThtMotion: thtM.id,
            });
            applyChange();
        };
        const starBtn = row.querySelector('.stbs-ch-star');
        if (starBtn) {
            starBtn.onclick = (e) => {
                e.stopPropagation();
                const t = ensureOv();
                t.isGlobal = !t.isGlobal;
                if (t.isGlobal && !t.gender && gInfo.gender !== 'unknown') t.gender = gInfo.gender;
                saveSettings(); onRerenderAll(); renderModalContent();
            };
        }
        const removeCharacter = () => {
            const cur = getSettings();
            delete cur.characterOverrides[norm];
            if (cur.gender?.sessionCache?.[chatKey]) delete cur.gender.sessionCache[chatKey][norm];
            expandedNorms.delete(norm);
            if (previewFocusChar === displayName) setPreviewChar('');
            saveSettings(); onRerenderAll(); renderModalContent();
        };
        const delHeadBtn = row.querySelector('.stbs-ch-del');
        if (delHeadBtn) bindSoftConfirm(delHeadBtn, () => removeCharacter());
        const demoResetBtn = row.querySelector('.stbs-ch-demo-reset');
        if (demoResetBtn) {
            demoResetBtn.onclick = (e) => {
                e.stopPropagation();
                getSettings().demoProfile = createDemoCharacterOverride();
                saveSettings(); setPreviewChar(DEMO_CHAR_KEY);
            };
        }

        // 第二行 4 枚可点击摘要芯片
        row.querySelector('.stbs-ac-pal').onclick = (e) => {
            e.stopPropagation();
            openCharPalettePicker({
                title: `配色 · ${displayName}`,
                currentId: ov.paletteId || '',
                mode,
                onPick: (id) => { const t = ensureOv(); if (id) t.paletteId = id; else delete t.paletteId; applyChange(); },
            });
        };
        row.querySelector('.stbs-ac-sty').onclick = (e) => {
            e.stopPropagation();
            openCharStylePicker({
                title: `样式 · ${displayName}`,
                currentId: ov.styleId || '',
                onPick: (id) => { const t = ensureOv(); if (id) t.styleId = id; else delete t.styleId; applyChange(); },
            });
        };
        row.querySelector('.stbs-ac-mot').onclick = (e) => {
            e.stopPropagation();
            openCharMotionPicker({
                title: `动效 · ${displayName}`,
                currentDialogue: ov.dialogueMotion || '',
                currentThought: ov.thoughtMotion || '',
                onSave: ({ dialogueMotion, thoughtMotion }) => {
                    const t = ensureOv();
                    if (dialogueMotion) t.dialogueMotion = dialogueMotion; else delete t.dialogueMotion;
                    if (thoughtMotion) t.thoughtMotion = thoughtMotion; else delete t.thoughtMotion;
                    applyChange();
                },
            });
        };
        row.querySelector('.stbs-ac-gen').onclick = (e) => {
            e.stopPropagation();
            const order = ['female', 'male', 'unknown', ''];
            const idx = order.indexOf(ov.gender || '');
            const next = order[(idx + 1) % order.length];
            const t = ensureOv();
            if (next) t.gender = next; else delete t.gender;
            applyChange();
        };
        row.querySelector('.stbs-ac-side').onclick = (e) => {
            e.stopPropagation();
            const curSide = ov.alignSide || '';
            const nextSide = curSide === '' ? 'left' : (curSide === 'left' ? 'right' : '');
            const t = ensureOv();
            if (nextSide) t.alignSide = nextSide; else delete t.alignSide;
            applyChange();
        };
        row.querySelector('.stbs-ac-alias').onclick = (e) => {
            e.stopPropagation();
            expandedNorms.add(norm);
            activeCharTab.set(norm, 'alias');
            if (previewFocusChar !== previewTarget) setPreviewChar(previewTarget);
            else renderModalContent();
        };

        const toggleExp = () => {
            if (expandedNorms.has(norm)) {
                expandedNorms.delete(norm);
                renderModalContent();
            } else {
                expandedNorms.add(norm);
                if (previewFocusChar !== previewTarget) setPreviewChar(previewTarget);
                else renderModalContent();
            }
        };
        row.querySelector('.stbs-ch-exp').onclick = (e) => { e.stopPropagation(); toggleExp(); };
        row.querySelector('.stbs-char-head').onclick = (e) => { if (!e.target.closest('button')) toggleExp(); };

        if (isExpanded) {
            const detail = row.querySelector('.stbs-char-detail');
            detail.innerHTML = `
                ${isDemo ? `<div class="stbs-row" style="gap:6px;"><span class="stbs-muted">演示名称</span><input class="stbs-input stbs-demo-name" value="${escapeHtml(displayName)}" style="flex:1;" /></div>` : ''}
                <div class="stbs-char-tabs">
                    <button type="button" class="stbs-char-tab ${curTab === 'avatar' ? 'active' : ''}" data-ct="avatar">头像${moodCount > 0 ? ` (${moodCount})` : ''}</button>
                    <button type="button" class="stbs-char-tab ${curTab === 'alias' ? 'active' : ''}" data-ct="alias">别称${myAliases.length > 0 ? ` (${myAliases.length})` : ''}</button>
                </div>
                <div class="stbs-char-pane"></div>
            `;
            const demoNameInp = detail.querySelector('.stbs-demo-name');
            if (demoNameInp) {
                demoNameInp.onchange = () => {
                    ensureOv().displayName = demoNameInp.value.trim() || DEMO_CHAR_NAME;
                    saveSettings(); renderModalContent();
                };
            }
            detail.querySelectorAll('.stbs-char-tab').forEach((tb) => {
                tb.onclick = () => { activeCharTab.set(norm, tb.dataset.ct); renderModalContent(); };
            });

            const pane = detail.querySelector('.stbs-char-pane');
            if (curTab === 'avatar') {
                renderMoodPortraitPanel(pane, {
                    norm, displayName, ensureOv, notify,
                    genderText: (ov.gender || gInfo.gender) === 'female' ? '女性' : ((ov.gender || gInfo.gender) === 'male' ? '男性' : '未知'),
                    onChanged: (rerender) => { if (rerender && !isDemo) onRerenderAll(); renderModalContent(); },
                });
                renderCharacterAvatarSection(pane, {
                    norm, displayName, ensureOv, notify,
                    onChanged: () => { if (!isDemo) onRerenderAll(); renderModalContent(); },
                });
            } else {
                    pane.innerHTML = `
                        <div class="stbs-row" style="gap:6px;">
                            <input class="stbs-input stbs-al-in" placeholder="输入别称（逗号、顿号或空格隔开可填多个）" style="flex:1;" />
                            <button type="button" class="stbs-row-ico stbs-al-ai" title="AI 推荐 3 个高频别称">${ICO_SPARK}</button>
                            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-al-add">添加</button>
                        </div>
                        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
                            ${myAliases.length > 0
                                ? myAliases.map((a) => `<span class="stbs-pill">${escapeHtml(a)} <button type="button" class="stbs-al-del" data-a="${escapeHtml(a)}" style="border:none;background:none;color:inherit;cursor:pointer;padding:0 0 0 4px;">×</button></span>`).join('')
                                : '<span class="stbs-muted">暂未绑定别称</span>'}
                        </div>
                    `;
                    const alInput = pane.querySelector('.stbs-al-in');
                    const addFn = () => {
                        const parts = alInput.value
                            .split(/[,，、;；|/\\\s\u3000]+/)
                            .map((x) => normalizeName(x.trim()))
                            .filter((x) => x && x !== norm && x !== normalizeName(displayName));
                        if (parts.length === 0) return;
                        const uniqueParts = Array.from(new Set(parts));
                        if (isDemo) {
                            const t = ensureOv();
                            t.demoAliases = Array.from(new Set([...(Array.isArray(t.demoAliases) ? t.demoAliases : []), ...uniqueParts]));
                        } else {
                            const cur = getSettings();
                            if (!cur.aliases) cur.aliases = {};
                            uniqueParts.forEach((from) => {
                                cur.aliases[from] = norm;
                                cur.aliasBlocklist = (cur.aliasBlocklist || []).filter((x) => x !== from);
                            });
                        }
                        saveSettings(); if (!isDemo) onRerenderAll(); renderModalContent();
                    };
                    pane.querySelector('.stbs-al-add').onclick = addFn;
                    alInput.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addFn(); } };
                    pane.querySelector('.stbs-al-ai').onclick = async (e) => {
                        const btn = e.currentTarget;
                        btn.disabled = true;
                        btn.style.opacity = '0.45';
                        try {
                            const suggested = await suggestAliasesWithAI(displayName, ov.gender || gInfo.gender);
                            alInput.value = suggested.join(', ');
                            alInput.focus();
                            notify('已生成推荐别称，可修改后点添加', 'info');
                        } catch (err) {
                            notify(`推荐失败：${err.message}`, 'error');
                        } finally {
                            btn.disabled = false;
                            btn.style.opacity = '';
                        }
                    };
                    pane.querySelectorAll('.stbs-al-del').forEach((btn) => {
                        btn.onclick = () => {
                            if (isDemo) {
                                const t = ensureOv();
                                t.demoAliases = (t.demoAliases || []).filter((x) => x !== btn.dataset.a);
                            } else {
                                delete getSettings().aliases[btn.dataset.a];
                            }
                            saveSettings(); if (!isDemo) onRerenderAll(); renderModalContent();
                        };
                    });
                }
            }
            listEl.appendChild(row);
        });
}
