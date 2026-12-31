/**
 * ST-BubbleSkin · 角色 -> 角色列表 & 用户映射（共用统一方案池与卡片组件）
 */

import { normalizeName } from './utils.js';
import { getSettings, saveSettings, getSTContext, DEMO_CHAR_KEY, DEMO_CHAR_NAME, DEMO_CHAR_2_KEY, DEMO_CHAR_2_NAME, createDemoCharacterOverride, createDemoCharacter2Override } from './settings.js';
import { getCurrentChatKey } from './gender.js';
import { getProfilesList, createIdentityProfile } from './profiles.js';
import { createProfileCard } from './ui-profile-card.js';
import { renderMemorySyncBar } from './ui-memory-sync.js';
import { autoSyncSessionCharacters } from './session-char-sync.js';

let charScope = 'chat'; // chat | global | all
let userScope = 'all';  // chat | global | all
const expandedKeys = new Set();
const activeTabMap = new Map();

function countActiveByName(list) {
    const map = new Map();
    for (const p of list) {
        if (!p || p.enabled === false) continue;
        const n = normalizeName(p.name);
        if (n) map.set(n, (map.get(n) || 0) + 1);
    }
    return map;
}

export function renderCharsUnifiedSub(body, { mode = 'dark', previewFocusChar, setPreviewChar, notify, onRerenderAll, renderModalContent, onOpenQueueTab, onOpenSetsTab, onOpenAvatarStation = null }) {
    autoSyncSessionCharacters();
    const s = getSettings();
    const g = s.gender;
    const chatKey = getCurrentChatKey();
    const savedList = getProfilesList('character');

    // 收集当前对话 DOM 出场的真实角色，未建档者作为临时卡片展示（一修改即自动建档）
    const inChatNames = new Map();
    try {
        document.querySelectorAll('#chat .stbs-bubble[data-stbs-norm]').forEach((el) => {
            if (el.dataset.stbsIsUser === '1') return;
            const norm = el.dataset.stbsNorm || '';
            const disp = el.dataset.stbsName || norm;
            if (norm && disp !== '未知' && !inChatNames.has(norm)) inChatNames.set(norm, disp);
        });
    } catch { /* ignore */ }

    const savedNorms = new Set(savedList.map((p) => normalizeName(p.name)));
    const visibleSaved = savedList.filter((p) => {
        if (charScope === 'global') return Boolean(p.isGlobal);
        if (charScope === 'chat') return p.isGlobal || !p.chatKey || p.chatKey === chatKey || inChatNames.has(normalizeName(p.name));
        return true;
    });
    const virtualChat = charScope === 'global'
        ? []
        : Array.from(inChatNames.entries()).filter(([n]) => !savedNorms.has(n)).map(([norm, name]) => ({ norm, name }));

    const dupCounts = countActiveByName(visibleSaved);

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>角色列表（${visibleSaved.length + virtualChat.length}）</span>
            <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ch-reroll-all">全员随机</button>
                ${s.globalSeedSalt ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ch-reset-salt">重置随机</button>' : ''}
            </div>
        </div>
        <div class="stbs-flag-bar">
            <button type="button" class="stbs-flag-chip ${g.autoRecord ? 'is-on' : ''}" id="stbs-fg-autorec"><i></i>会话性别</button>
            <button type="button" class="stbs-flag-chip ${g.aiInferEnabled ? 'is-on' : ''}" id="stbs-fg-gai"><i></i>AI 判性别</button>
            <button type="button" class="stbs-flag-chip ${s.aliasAutoMatch !== false ? 'is-on' : ''}" id="stbs-fg-alauto"><i></i>自动别名</button>
            <button type="button" class="stbs-flag-chip ${s.aliasAiInfer ? 'is-on' : ''}" id="stbs-fg-alai"><i></i>AI 判别名</button>
        </div>
        <div class="stbs-row">
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'chat' ? 'active' : ''}" data-sc="chat">当前对话</button>
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'global' ? 'active' : ''}" data-sc="global">全局人物</button>
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'all' ? 'active' : ''}" data-sc="all">全部</button>
            </div>
            <div style="display:flex; gap:6px; flex:1; min-width:150px;">
                <input class="stbs-input" id="stbs-ch-name" placeholder="添加角色名（支持重名）" style="flex:1;" />
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ch-add">+ 添加</button>
            </div>
        </div>
        <div id="stbs-ch-msync-slot"></div>
        <div id="stbs-ch-list" style="display:flex; flex-direction:column; gap:7px;"></div>
    `;
    body.appendChild(card);
    renderMemorySyncBar(card.querySelector('#stbs-ch-msync-slot'), { notify, onRerenderAll, renderModalContent });

    card.querySelector('#stbs-fg-autorec').onclick = () => { getSettings().gender.autoRecord = !getSettings().gender.autoRecord; saveSettings(); renderModalContent(); };
    card.querySelector('#stbs-fg-gai').onclick = () => { getSettings().gender.aiInferEnabled = !getSettings().gender.aiInferEnabled; saveSettings(); renderModalContent(); };
    card.querySelector('#stbs-fg-alauto').onclick = () => { getSettings().aliasAutoMatch = getSettings().aliasAutoMatch === false; saveSettings(); onRerenderAll(); renderModalContent(); };
    card.querySelector('#stbs-fg-alai').onclick = () => { getSettings().aliasAiInfer = !getSettings().aliasAiInfer; saveSettings(); renderModalContent(); };
    card.querySelectorAll('.stbs-cs-pill').forEach((btn) => { btn.onclick = () => { charScope = btn.dataset.sc; renderModalContent(); }; });
    card.querySelector('#stbs-ch-reroll-all').onclick = () => { getSettings().globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5); saveSettings(); onRerenderAll(); renderModalContent(); };
    const resetSalt = card.querySelector('#stbs-ch-reset-salt');
    if (resetSalt) resetSalt.onclick = () => { getSettings().globalSeedSalt = ''; saveSettings(); onRerenderAll(); renderModalContent(); };
    const addChar = () => {
        const raw = card.querySelector('#stbs-ch-name').value.trim();
        if (!raw) return notify('请输入角色名称', 'warning');
        const created = createIdentityProfile('character', { name: raw, isGlobal: charScope === 'global', chatKey });
        expandedKeys.add(created.id);
        onRerenderAll(); renderModalContent();
    };
    card.querySelector('#stbs-ch-add').onclick = addChar;
    card.querySelector('#stbs-ch-name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addChar(); } };

    const listEl = card.querySelector('#stbs-ch-list');
    visibleSaved.forEach((p) => {
        listEl.appendChild(createProfileCard({
            kind: 'character', cardKey: p.id, profile: p, displayName: p.name,
            dupActiveCount: dupCounts.get(normalizeName(p.name)) || 0, mode,
            expandedSet: expandedKeys, activeTabMap, isPreviewing: previewFocusChar === p.name,
            ensureProfile: () => p, onSelectPreview: (nm) => setPreviewChar(nm), onOpenQueueTab, onOpenSetsTab, onOpenAvatarStation,
            notify, onRerenderAll, renderModalContent,
        }));
    });
    virtualChat.forEach(({ norm, name }) => {
        let created = null;
        const ck = `vchar:${norm}`;
        listEl.appendChild(createProfileCard({
            kind: 'character', cardKey: ck, profile: null, displayName: name, isVirtual: true, mode,
            expandedSet: expandedKeys, activeTabMap, isPreviewing: previewFocusChar === name,
            ensureProfile: () => {
                if (!created) { created = createIdentityProfile('character', { name, isGlobal: false, chatKey }); expandedKeys.delete(ck); expandedKeys.add(created.id); }
                return created;
            },
            onSelectPreview: (nm) => setPreviewChar(nm), onOpenQueueTab, onOpenSetsTab, onOpenAvatarStation, notify, onRerenderAll, renderModalContent,
        }));
    });
    listEl.appendChild(createProfileCard({
        kind: 'character', cardKey: DEMO_CHAR_KEY, profile: s.demoProfile,
        displayName: s.demoProfile?.displayName || DEMO_CHAR_NAME, isDemo: true, demoKey: DEMO_CHAR_KEY, mode,
        expandedSet: expandedKeys, activeTabMap, isPreviewing: !previewFocusChar || previewFocusChar === DEMO_CHAR_KEY || previewFocusChar === (s.demoProfile?.displayName || DEMO_CHAR_NAME),
        ensureProfile: () => { const cur = getSettings(); if (!cur.demoProfile) cur.demoProfile = createDemoCharacterOverride(); return cur.demoProfile; },
        onSelectPreview: (nm) => setPreviewChar(nm), onOpenQueueTab, onOpenSetsTab, onOpenAvatarStation, notify, onRerenderAll, renderModalContent,
    }));
    listEl.appendChild(createProfileCard({
        kind: 'character', cardKey: DEMO_CHAR_2_KEY, profile: s.demoProfile2,
        displayName: s.demoProfile2?.displayName || DEMO_CHAR_2_NAME, isDemo: true, demoKey: DEMO_CHAR_2_KEY, mode,
        expandedSet: expandedKeys, activeTabMap, isPreviewing: previewFocusChar === DEMO_CHAR_2_KEY || previewFocusChar === (s.demoProfile2?.displayName || DEMO_CHAR_2_NAME),
        ensureProfile: () => { const cur = getSettings(); if (!cur.demoProfile2) cur.demoProfile2 = createDemoCharacter2Override(); return cur.demoProfile2; },
        onSelectPreview: (nm) => setPreviewChar(nm), onOpenQueueTab, onOpenSetsTab, onOpenAvatarStation, notify, onRerenderAll, renderModalContent,
    }));
}

export function renderUsersUnifiedSub(body, { mode = 'dark', previewFocusChar, setPreviewChar, notify, onRerenderAll, renderModalContent, onOpenQueueTab, onOpenSetsTab, onOpenAvatarStation = null }) {
    const s = getSettings();
    const chatKey = getCurrentChatKey();
    const personaName = String(getSTContext()?.name1 || '').trim() || 'User';
    const personaNorm = normalizeName(personaName);
    const savedList = getProfilesList('user');
    const visibleSaved = savedList.filter((p) => {
        if (userScope === 'global') return Boolean(p.isGlobal);
        if (userScope === 'chat') return p.isGlobal || !p.chatKey || p.chatKey === chatKey;
        return true;
    });
    const hasPersonaProfile = savedList.some((p) => p.isPersonaBound || normalizeName(p.name) === personaNorm);
    const dupCounts = countActiveByName(visibleSaved);

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>用户映射（${visibleSaved.length}）</span>
            <span class="stbs-muted">当前人设：${personaName}</span>
        </div>
        <div class="stbs-flag-bar">
            <button type="button" class="stbs-flag-chip ${s.userMatchPersona !== false ? 'is-on' : ''}" id="stbs-ug-persona" title="自动将当前酒馆人设名识别为自己"><i></i>匹配当前人设</button>
            <button type="button" class="stbs-flag-chip ${(s.userMatchSelf !== undefined ? s.userMatchSelf : s.userMatchPronouns !== false) ? 'is-on' : ''}" id="stbs-ug-self" title="自动将 我 / 本人 / Me / I 识别为自己"><i></i>识别「我」</button>
            <button type="button" class="stbs-flag-chip ${(s.userMatchYou !== undefined ? s.userMatchYou : s.userMatchPronouns !== false) ? 'is-on' : ''}" id="stbs-ug-you" title="自动将 你 / 您 / You 识别为自己"><i></i>识别「你」</button>
        </div>
        <div class="stbs-row">
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-us-pill ${userScope === 'all' ? 'active' : ''}" data-sc="all">全部</button>
                <button type="button" class="stbs-pill stbs-us-pill ${userScope === 'chat' ? 'active' : ''}" data-sc="chat">当前对话</button>
                <button type="button" class="stbs-pill stbs-us-pill ${userScope === 'global' ? 'active' : ''}" data-sc="global">全局</button>
            </div>
            <div style="display:flex; gap:6px; flex:1; min-width:150px;">
                <input class="stbs-input" id="stbs-us-name" placeholder="添加用户 / 自设名（支持重名）" style="flex:1;" />
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-us-add">+ 添加</button>
            </div>
        </div>
        <div id="stbs-us-msync-slot"></div>
        <div id="stbs-us-list" style="display:flex; flex-direction:column; gap:7px;"></div>
    `;
    body.appendChild(card);
    renderMemorySyncBar(card.querySelector('#stbs-us-msync-slot'), { notify, onRerenderAll, renderModalContent });

    card.querySelector('#stbs-ug-persona').onclick = () => { getSettings().userMatchPersona = getSettings().userMatchPersona === false; saveSettings(); onRerenderAll(); renderModalContent(); };
    card.querySelector('#stbs-ug-self').onclick = () => {
        const cur = getSettings();
        const prev = cur.userMatchSelf !== undefined ? Boolean(cur.userMatchSelf) : (cur.userMatchPronouns !== false);
        cur.userMatchSelf = !prev;
        saveSettings(); onRerenderAll(); renderModalContent();
    };
    card.querySelector('#stbs-ug-you').onclick = () => {
        const cur = getSettings();
        const prev = cur.userMatchYou !== undefined ? Boolean(cur.userMatchYou) : (cur.userMatchPronouns !== false);
        cur.userMatchYou = !prev;
        saveSettings(); onRerenderAll(); renderModalContent();
    };
    card.querySelectorAll('.stbs-us-pill').forEach((btn) => { btn.onclick = () => { userScope = btn.dataset.sc; renderModalContent(); }; });
    const addUser = () => {
        const raw = card.querySelector('#stbs-us-name').value.trim();
        if (!raw) return notify('请输入用户名称', 'warning');
        const created = createIdentityProfile('user', { name: raw, isGlobal: userScope !== 'chat', chatKey, isPersonaBound: normalizeName(raw) === personaNorm });
        expandedKeys.add(created.id);
        onRerenderAll(); renderModalContent();
    };
    card.querySelector('#stbs-us-add').onclick = addUser;
    card.querySelector('#stbs-us-name').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addUser(); } };

    const listEl = card.querySelector('#stbs-us-list');
    if (!hasPersonaProfile) {
        let created = null;
        const ck = `vuser:${personaNorm}`;
        listEl.appendChild(createProfileCard({
            kind: 'user', cardKey: ck, profile: { isPersonaBound: true }, displayName: personaName, isVirtual: true, mode,
            expandedSet: expandedKeys, activeTabMap, isPreviewing: previewFocusChar === personaName,
            ensureProfile: () => {
                if (!created) { created = createIdentityProfile('user', { name: personaName, isGlobal: true, isPersonaBound: true }); expandedKeys.delete(ck); expandedKeys.add(created.id); }
                return created;
            },
            onSelectPreview: (nm) => setPreviewChar(nm), onOpenQueueTab, onOpenSetsTab, onOpenAvatarStation, notify, onRerenderAll, renderModalContent,
        }));
    }
    visibleSaved.forEach((p) => {
        listEl.appendChild(createProfileCard({
            kind: 'user', cardKey: p.id, profile: p, displayName: p.name,
            dupActiveCount: dupCounts.get(normalizeName(p.name)) || 0, mode,
            expandedSet: expandedKeys, activeTabMap, isPreviewing: previewFocusChar === p.name,
            ensureProfile: () => p, onSelectPreview: (nm) => setPreviewChar(nm), onOpenQueueTab, onOpenAvatarStation,
            notify, onRerenderAll, renderModalContent,
        }));
    });
}
