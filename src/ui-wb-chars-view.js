/**
 * ST-BubbleSkin · 工作台「角色」App 视图 v2（P2a 样板，D22）
 * - 左栏：搜索 + 添加、范围分段、角色列表（启用开关 / 头像 / 摘要）、底部「用户消息映射」入口、同步条
 * - 右栏：所选对象的检查器（外观 / 头像与情绪 / 语音 / 别称 / 角色资料 / 改名）
 * - 业务与写回全部复用旧函数（profiles / settings / pickers / avatars / tts / external-memory）
 * - 旧 renderCharsUnifiedSub + createProfileCard 仅留给旧面板与手机兜底；工作台不再挂它们
 */

import { escapeHtml, normalizeName, getAvatarGlyph, bindSoftConfirm } from './utils.js';
import {
    getSettings, saveSettings, getSTContext,
    DEMO_CHAR_KEY, DEMO_CHAR_NAME, DEMO_CHAR_2_KEY, DEMO_CHAR_2_NAME,
    createDemoCharacterOverride, createDemoCharacter2Override,
} from './settings.js';
import { getCurrentChatKey, resolveGender } from './gender.js';
import {
    getProfilesList, createIdentityProfile, renameIdentityProfile, deleteIdentityProfile, splitAliasInput,
} from './profiles.js';
import { resolveCharacterVisual } from './palettes.js';
import { getAllMotions, resolveBubbleMotion } from './motion.js';
import { resolveAvatarImageUrl, suggestAliasesWithAI } from './aliases.js';
import { openCharSetsPopover } from './ui-char-sets-pop.js';
import { mountThumbImg } from './ui-char-avatars.js';
import { renderWbAvatarGrid } from './ui-wb-avatar-grid.js';
import { wbEmptyHtml, wbHeadHtml, createWbListInspectorShell, wbGuardScroll } from './ui-wb-kit.js';
import { rerollCharacterTrueRandom, openCharPalettePicker, openCharStylePicker, openCharMotionPicker } from './ui-char-pickers.js';
import { getChatCharacterInfo, saveManualCharacterNote, syncExternalCharacterInfo, getActiveChatIdStrict } from './external-memory.js';
import { ALL_TTS_VOICES, speakNow } from './tts.js';
import { renderMemorySyncBar } from './ui-memory-sync.js';
import { autoSyncSessionCharacters } from './session-char-sync.js';

const DEFAULT_VIEW = {
    kind: 'chars',      // chars | users
    scope: 'chat',      // 角色范围：chat | global | all
    userScope: 'all',   // 用户范围：all | chat | global
    selKey: '',         // 选中的角色 key（saved id / vchar:norm / demo key）
    userSel: '',
    filter: '',
    userFilter: '',
    addOpen: false,
    footMoreOpen: false,
    moreOpen: false,
};
const viewStates = new WeakMap();
let lastViewState = { ...DEFAULT_VIEW };
function getHostView(host, initialKind) {
    let v = host && typeof host === 'object' ? viewStates.get(host) : null;
    if (!v) {
        v = { ...DEFAULT_VIEW };
        if (initialKind === 'users') v.kind = 'users';
        if (host && typeof host === 'object') viewStates.set(host, v);
    }
    lastViewState = v;
    return v;
}

const ICO_CHEV_L = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
const ICO_CHEV_R = '<svg class="wbch-chev" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>';
const ICO_DICE = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>';
const ICO_SPARK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>';

const ICO_ALIGN_L = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h12M4 12h8M4 18h16"/></svg>';
const ICO_ALIGN_C = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M7 12h10M4 18h16"/></svg>';
const ICO_ALIGN_R = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h12M12 12h8M4 18h16"/></svg>';
const ICO_POPOUT = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="12" height="12" rx="2"/><path d="M9 15l9-9M14 6h4v4"/></svg>';

function countActiveByName(list) {
    const map = new Map();
    for (const p of list) {
        if (!p || p.enabled === false) continue;
        const n = normalizeName(p.name);
        if (n) map.set(n, (map.get(n) || 0) + 1);
    }
    return map;
}

function collectCharItemsForScope(scope = 'chat', onVirtualCreated = null) {
    autoSyncSessionCharacters();
    const s = getSettings();
    const chatKey = getCurrentChatKey();
    const savedList = getProfilesList('character');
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
    const visible = savedList.filter((p) => {
        if (scope === 'global') return Boolean(p.isGlobal);
        if (scope === 'chat') return p.isGlobal || !p.chatKey || p.chatKey === chatKey || inChatNames.has(normalizeName(p.name));
        return true;
    });
    const virtualChat = scope === 'global'
        ? []
        : Array.from(inChatNames.entries()).filter(([n]) => !savedNorms.has(n)).map(([norm, name]) => ({ norm, name }));
    const dupCounts = countActiveByName(visible);
    const items = [];
    visible.forEach((p) => items.push({
        key: p.id, kind: 'character', name: p.name, profile: p, isDemo: false, isVirtual: false,
        dup: dupCounts.get(normalizeName(p.name)) || 0, ensure: () => p,
    }));
    virtualChat.forEach(({ norm, name }) => {
        let created = null;
        const key = 'vchar:' + norm;
        items.push({
            key, kind: 'character', name, profile: null, isDemo: false, isVirtual: true, dup: 0,
            ensure: () => {
                if (!created) {
                    created = createIdentityProfile('character', { name, isGlobal: false, chatKey });
                    if (typeof onVirtualCreated === 'function') onVirtualCreated(created.id);
                }
                return created;
            },
        });
    });
    items.push({
        key: DEMO_CHAR_KEY, kind: 'demo', name: s.demoProfile?.displayName || DEMO_CHAR_NAME,
        demoKey: DEMO_CHAR_KEY, profile: s.demoProfile, isDemo: true, isVirtual: false, dup: 0,
        ensure: () => {
            const cur = getSettings();
            if (!cur.demoProfile) cur.demoProfile = createDemoCharacterOverride();
            return cur.demoProfile;
        },
    });
    items.push({
        key: DEMO_CHAR_2_KEY, kind: 'demo', name: s.demoProfile2?.displayName || DEMO_CHAR_2_NAME,
        demoKey: DEMO_CHAR_2_KEY, profile: s.demoProfile2, isDemo: true, isVirtual: false, dup: 0,
        ensure: () => {
            const cur = getSettings();
            if (!cur.demoProfile2) cur.demoProfile2 = createDemoCharacter2Override();
            return cur.demoProfile2;
        },
    });
    return items;
}


export function getWorkbenchCharsViewState() { return { ...lastViewState }; }

/** P4b 桌面组件用：与角色 App 同源的角色列表（scope = chat，与工作台默认范围一致） */
export function collectWidgetCharItems() {
    return collectCharItemsForScope('chat');
}

export function renderWorkbenchCharsView(host, deps = {}) {
    if (!host) return;
    const view = getHostView(host, deps.initialKind || '');
    const {
        mode = 'dark',
        setPreviewChar = null,
        notify = () => {},
        onRerenderAll = () => {},
        onOpenQueueTab = null,
        onOpenSetsTab = null,
        onOpenAvatarStation = null,
        openAlbum = null,
    } = deps;

    host.innerHTML = '';
    host.classList.add('has-wbch');
    const root = document.createElement('div');
    root.className = 'wbch';
    root.innerHTML = `
        <aside class="wbch-side">
            <div class="wbch-search">
                <input class="stbs-input wbch-search-in" id="wbch-search" placeholder="搜索角色" autocomplete="off" />
                <button type="button" class="stbs-btn stbs-btn-sm" id="wbch-add-toggle" title="添加">+ 添加</button>
            </div>
            <div class="wbch-addrow" id="wbch-addrow" hidden>
                <input class="stbs-input wbch-add-in" id="wbch-add-in" placeholder="添加角色名（支持重名）" autocomplete="off" />
                <button type="button" class="stbs-btn stbs-btn-sm" id="wbch-add-ok">添加</button>
            </div>
            <div class="wbch-kind-seg" id="wbch-kind-seg" role="tablist" aria-label="角色 / 用户"></div>
            <div class="wbch-scope" id="wbch-scope" role="tablist"></div>
            <div class="wbch-list" id="wbch-list"></div>
            <div class="wbch-foot">
                <div class="wbch-foot-pop" id="wbch-foot-pop" hidden>
                    <div class="wbch-foot-pop-t">批量与同步</div>
                    <div class="wbch-foot-rand" id="wbch-foot-rand">
                        <button type="button" class="stbs-btn stbs-btn-sm" id="wbch-reroll" title="给全部角色重摇外观与动效">全员随机</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="wbch-reset-salt" title="清掉全局随机盐，回到默认种子">重置随机</button>
                    </div>
                    <div class="wbch-msync" id="wbch-msync"></div>
                </div>
                <div class="wbch-foot-row">
                    <button type="button" class="wbch-foot-more" id="wbch-foot-more" title="批量与同步" aria-haspopup="true" aria-expanded="false">⋯</button>
                </div>
            </div>
        </aside>
        <section class="wbch-main" id="wbch-main" aria-live="polite"></section>
    `;
    host.appendChild(root);
    const shell = createWbListInspectorShell({
        root, host, view, paint: () => paint(), roKey: '__wbchRO',
    });
    shell.mount();
    const $ = (sel) => root.querySelector(sel);
    const listEl = $('#wbch-list');
    const scopeEl = $('#wbch-scope');
    const mainEl = $('#wbch-main');
    const searchEl = $('#wbch-search');
    const addRow = $('#wbch-addrow');
    const addIn = $('#wbch-add-in');
    const usersBtn = $('#wbch-users-btn');
    const footRand = $('#wbch-foot-rand');
    const msyncSlot = $('#wbch-msync');

    // ---------- 数据收集 ----------
    function collectCharItems() {
        return collectCharItemsForScope(view.scope, (id) => { view.selKey = id; });
    }
    function personaName() {
        return String(getSTContext()?.name1 || '').trim() || 'User';
    }

    function collectUserItems() {
        const chatKey = getCurrentChatKey();
        const pName = personaName();
        const pNorm = normalizeName(pName);
        const savedList = getProfilesList('user');
        const visible = savedList.filter((p) => {
            if (view.userScope === 'global') return Boolean(p.isGlobal);
            if (view.userScope === 'chat') return p.isGlobal || !p.chatKey || p.chatKey === chatKey;
            return true;
        });
        const hasPersona = savedList.some((p) => p.isPersonaBound || normalizeName(p.name) === pNorm);
        const dupCounts = countActiveByName(visible);
        const items = [];
        if (!hasPersona) {
            let created = null;
            const key = 'vuser:' + pNorm;
            items.push({
                key, kind: 'user', name: pName, profile: { isPersonaBound: true }, isDemo: false, isVirtual: true,
                isPersona: true, dup: 0,
                ensure: () => {
                    if (!created) {
                        created = createIdentityProfile('user', { name: pName, isGlobal: true, isPersonaBound: true });
                        view.userSel = created.id;
                    }
                    return created;
                },
            });
        }
        visible.forEach((p) => items.push({
            key: p.id, kind: 'user', name: p.name, profile: p, isDemo: false, isVirtual: false,
            isPersona: Boolean(p.isPersonaBound || normalizeName(p.name) === pNorm),
            dup: dupCounts.get(normalizeName(p.name)) || 0, ensure: () => p,
        }));
        return items;
    }

    const selField = () => (view.kind === 'chars' ? 'selKey' : 'userSel');
    const filterText = () => (view.kind === 'chars' ? view.filter : view.userFilter).trim().toLowerCase();

    function currentItems() {
        const raw = view.kind === 'chars' ? collectCharItems() : collectUserItems();
        const q = filterText();
        return q ? raw.filter((it) => it.name.toLowerCase().includes(q)) : raw;
    }

    function previewTarget(item) {
        const ov = item.profile || {};
        return {
            name: item.isDemo ? (ov.displayName || item.name) : item.name,
            key: item.isDemo ? item.demoKey : '',
            profileId: (!item.isDemo && item.profile?.id) ? item.profile.id : '',
            kind: item.isDemo ? 'demo' : item.kind,
        };
    }

    // ---------- 列表 ----------
    function itemSummary(item) {
        const ov = item.profile || {};
        const aliases = item.isDemo ? (Array.isArray(ov.demoAliases) ? ov.demoAliases : []) : (Array.isArray(ov.aliases) ? ov.aliases : []);
        if (item.kind === 'user') {
            return item.isPersona ? '当前人设' : (aliases.length ? `${aliases.length} 个称呼` : '未设称呼');
        }
        const moods = Object.keys(ov.moodAvatars || {}).length;
        return `${moods ? moods + ' 图' : '未配头像'}${aliases.length ? ' · ' + aliases.length + ' 别称' : ''}`;
    }

    function buildRow(item) {
        const ov = item.profile || {};
        const enabled = ov.enabled !== false;
        const row = document.createElement('div');
        row.className = `wbch-item ${!enabled ? 'is-off' : ''} ${item.isDemo ? 'is-demo' : ''}`;
        row.dataset.key = item.key;
        row.dataset.kind = item.isDemo ? 'demo' : item.kind;
        row.dataset.charName = item.name;
        row.dataset.charNorm = item.isDemo ? item.demoKey : normalizeName(item.name);
        const badges = [];
        if (item.isDemo) badges.push('<em class="wbch-tag">演示</em>');
        if (item.isPersona) badges.push('<em class="wbch-tag wbch-tag-user">当前人设</em>');
        if (item.isVirtual) badges.push('<em class="wbch-tag wbch-tag-ghost">未建档</em>');
        if (item.dup > 1 && enabled) badges.push(`<em class="wbch-tag wbch-tag-dup">随机×${item.dup}</em>`);
        const glyph = escapeHtml(getAvatarGlyph(item.isDemo ? (ov.displayName || item.name) : item.name));
        row.innerHTML = `
            <button type="button" class="wbch-sw ${enabled ? 'is-on' : ''}" data-sw role="switch" aria-checked="${enabled}" title="${enabled ? '已启用，点击停用' : '已停用，点击启用'}"></button>
            <span class="wbch-av" data-av><span>${glyph}</span></span>
            <span class="wbch-txt">
                <b class="wbch-name">${escapeHtml(item.name)}${badges.join('')}</b>
                <small>${escapeHtml(itemSummary(item))}</small>
            </span>
        `;
        const avBox = row.querySelector('[data-av]');
        const avRef = resolveAvatarImageUrl(item.isDemo ? item.demoKey : normalizeName(item.name), item.name, '', { profileOverride: item.profile, isUser: item.kind === 'user' });
        if (avRef) mountThumbImg(avBox, avRef);
        row.querySelector('[data-sw]').onclick = (e) => {
            e.stopPropagation();
            const keepTop = listEl.scrollTop;
            const t = item.ensure();
            t.enabled = t.enabled === false;
            saveSettings();
            if (!item.isDemo) onRerenderAll();
            paint();
            const liveList = (host.querySelector && host.querySelector('#wbch-list')) || listEl;
            if (liveList && keepTop > 0) { try { liveList.scrollTop = keepTop; } catch { /* ignore */ } }
        };
        row.onclick = () => selectItem(item);
        return row;
    }

    function paintList(items, selItem) {
        wbGuardScroll(listEl);
        listEl.innerHTML = '';
        if (!items.length) {
            const empty = document.createElement('div');
            empty.className = 'wbch-empty-inline';
            empty.textContent = filterText() ? '没有匹配的名字' : (view.kind === 'chars' ? '这里还没有角色' : '还没有用户映射');
            listEl.appendChild(empty);
            return;
        }
        items.forEach((it) => {
            const row = buildRow(it);
            if (selItem && it.key === selItem.key) row.classList.add('is-sel');
            listEl.appendChild(row);
        });
        // 若当前选中不在列表（被删/换筛选），清掉
        const sf = selField();
        if (view[sf] && !items.some((it) => it.key === view[sf])) { view[sf] = ''; }
    }

    function paintScope() {
        const defs = view.kind === 'chars'
            ? [['chat', '当前对话'], ['global', '全局人物'], ['all', '全部']]
            : [['all', '全部'], ['chat', '当前对话'], ['global', '全局']];
        const cur = view.kind === 'chars' ? view.scope : view.userScope;
        scopeEl.innerHTML = defs.map(([id, label]) => `<button type="button" class="wbch-scope-btn ${cur === id ? 'is-active' : ''}" data-scope="${id}" role="tab" aria-selected="${cur === id}">${label}</button>`).join('');
        scopeEl.querySelectorAll('[data-scope]').forEach((btn) => {
            btn.onclick = () => {
                if (view.kind === 'chars') view.scope = btn.dataset.scope; else view.userScope = btn.dataset.scope;
                paint();
            };
        });
    }

    function paintKind() {
        const seg = $('#wbch-kind-seg');
        if (!seg) return;
        const isChars = view.kind === 'chars';
        const charsN = getProfilesList('character').length;
        const usersN = getProfilesList('user').length;
        seg.innerHTML = `
            <button type="button" class="wbch-kind-btn ${isChars ? 'is-active' : ''}" role="tab" data-kind="chars" aria-selected="${isChars}">角色 <b>${charsN}</b></button>
            <button type="button" class="wbch-kind-btn ${!isChars ? 'is-active' : ''}" role="tab" data-kind="users" aria-selected="${!isChars}">用户 <b>${usersN}</b></button>
            <button type="button" class="wbch-kind-pop" id="wbch-kind-pop" title="${isChars ? '在新窗口打开用户列表' : '在新窗口打开角色列表'}" aria-label="在新窗口打开">${ICO_POPOUT}</button>
        `;
        seg.querySelectorAll('[data-kind]').forEach((b) => { b.onclick = () => setKind(b.dataset.kind); });
        const pop = seg.querySelector('#wbch-kind-pop');
        if (pop) pop.onclick = () => {
            const target = isChars ? 'users' : 'chars';
            if (typeof deps.openInNewWindow === 'function') deps.openInNewWindow(target);
            else notify('当前环境不支持多开窗口', 'warning');
        };
    }

    function setKind(next) {
        const k = next === 'users' ? 'users' : 'chars';
        if (view.kind === k) return;
        view.kind = k;
        view.footMoreOpen = false;
        searchEl.placeholder = k === 'chars' ? '搜索角色' : '搜索用户';
        searchEl.value = k === 'chars' ? view.filter : view.userFilter;
        paint();
    }

    function paintFoot() {
        const isChars = view.kind === 'chars';
        const moreBtn = $('#wbch-foot-more');
        if (moreBtn) {
            moreBtn.hidden = false;
            moreBtn.setAttribute('aria-expanded', String(Boolean(view.footMoreOpen)));
            moreBtn.classList.toggle('is-open', Boolean(view.footMoreOpen));
        }
        const pop = $('#wbch-foot-pop');
        if (pop) pop.hidden = !(view.footMoreOpen && isChars);
        footRand.style.display = isChars ? '' : 'none';
        msyncSlot.style.display = isChars ? '' : 'none';
        const resetSaltBtn = $('#wbch-reset-salt');
        if (resetSaltBtn) resetSaltBtn.hidden = !getSettings().globalSeedSalt;
    }

    function paintMsync() {
        if (view.kind !== 'chars') return;
        msyncSlot.innerHTML = '';
        try {
            renderMemorySyncBar(msyncSlot, { notify, onRerenderAll, renderModalContent: () => paint() });
        } catch (err) { console.warn('[wbch] 同步条渲染失败', err); }
    }

    // ---------- 选中 ----------
    function selectItem(item) {
        const sf = selField();
        const keepTop = listEl.scrollTop;
        view[sf] = item.key;
        paint();
        try { setPreviewChar?.(previewTarget(item)); } catch { /* ignore */ }
        // setPreviewChar 可能同步触发窗口重挂载（config:changed），重挂载后把滚动位置补回来
        const liveList = (host.querySelector && host.querySelector('#wbch-list')) || listEl;
        if (liveList && keepTop > 0) { try { liveList.scrollTop = keepTop; } catch { /* ignore */ } }
    }

    // ---------- 检查器 ----------
    function paintMain(item) {
        mainEl.innerHTML = '';
        if (!item) {
            mainEl.innerHTML = wbEmptyHtml('从左侧选择一个对象', '选中后在这里编辑外观、头像、语音与别称');
            return;
        }
        const ov = item.profile || {};
        const isUser = item.kind === 'user';
        const isDemo = item.isDemo;
        const visualKey = isDemo ? item.demoKey : item.name;
        const vis = resolveCharacterVisual({ rawName: visualKey, isUnknown: false, profileOverride: item.profile });
        const gInfo = resolveGender(visualKey, false, item.profile);
        const enabled = ov.enabled !== false;
        const isGlobal = Boolean(ov.isGlobal);
        const moodCount = Object.keys(ov.moodAvatars || {}).length;
        const myAliases = isDemo ? (Array.isArray(ov.demoAliases) ? ov.demoAliases : []) : (Array.isArray(ov.aliases) ? ov.aliases : []);
        const motions = getAllMotions();
        const dlgM = resolveBubbleMotion({ type: 'dialogue', rawName: visualKey, styleId: vis.style?.id || 'pill', profileOverride: item.profile });
        const thtM = resolveBubbleMotion({ type: 'thought', rawName: visualKey, styleId: vis.style?.id || 'pill', profileOverride: item.profile });
        const mLabel = (v, id) => (v === 'none' ? '关' : (v === 'random' ? '随机' : (motions.find((x) => x.id === id)?.name.slice(0, 2) || '默认')));
        const genderText = (ov.gender || gInfo.gender) === 'female' ? '女性' : ((ov.gender || gInfo.gender) === 'male' ? '男性' : '未知');
        const genderTxt = gInfo.gender === 'female' ? '女' : (gInfo.gender === 'male' ? '男' : '未知');
        const sideTxt = ov.alignSide === 'left' ? '靠左' : (ov.alignSide === 'right' ? '靠右' : '默认');
        const palColors = vis.palette ? (vis.palette[mode] || vis.palette.dark || {}) : {};
        const curV = ov.ttsVoice || '';
        const curSpd = Number.isFinite(Number(ov.ttsSpeed)) && Number(ov.ttsSpeed) > 0 ? Number(ov.ttsSpeed) : 1.0;
        const curPit = Number.isFinite(Number(ov.ttsPitch)) ? Number(ov.ttsPitch) : 0;
        const info = isUser || isDemo ? null : getChatCharacterInfo(item.name);
        const hasChat = Boolean(getActiveChatIdStrict());
        const tblTag = info?.syncedTables?.length ? `${info.sourceLabel || '表格'} · ${info.syncedTables.join(' / ')}` : '';
        const glyph = escapeHtml(getAvatarGlyph(isDemo ? (ov.displayName || item.name) : item.name));

        mainEl.innerHTML = `
            ${wbHeadHtml({
                back: true,
                lead: `<span class="wbch-av wbch-av-lg" data-av><span>${glyph}</span></span>`,
                name: `
                        <b>${escapeHtml(item.name)}</b>
                        <button type="button" class="wbch-badge ${enabled ? 'is-on' : 'is-off'}" data-act="toggle" title="${enabled ? '点击停用' : '点击启用'}">${enabled ? '已启用' : '已停用'}</button>
                        ${isDemo ? '<em class="wbch-tag">演示</em>' : ''}
                        ${item.isPersona ? '<em class="wbch-tag wbch-tag-user">当前人设</em>' : ''}
                        ${item.isVirtual ? '<em class="wbch-tag wbch-tag-ghost">未建档</em>' : ''}
                        ${item.dup > 1 && enabled ? `<em class="wbch-tag wbch-tag-dup">随机×${item.dup}</em>` : ''}
                    `,
                sub: `${isUser ? '用户映射' : (isDemo ? '演示角色' : (isGlobal ? '全局收藏' : '本会话'))}${myAliases.length ? ` · ${myAliases.length} 个别称` : ''}${moodCount ? ` · ${moodCount} 张情绪头像` : ''}`,
                acts: `
                    <button type="button" class="wbch-primary" data-act="dice" title="随机重摇全套外观与动效">${ICO_DICE}<span>重摇外观</span></button>
                    <button type="button" class="wbch-icon-btn" data-act="more" id="wbch-more-btn" aria-haspopup="true" aria-expanded="${view.moreOpen}" title="更多操作">⋯</button>
                `,
                extra: `
                <div class="wbch-more" id="wbch-more" role="menu" ${view.moreOpen ? '' : 'hidden'}>
                    ${item.isVirtual ? '' : `<button type="button" role="menuitem" data-act="star">${isGlobal ? '取消全局收藏' : '设为全局生效'}</button>`}
                    ${isDemo ? '<button type="button" role="menuitem" data-act="demo-reset">恢复演示默认外观</button>' : ''}
                    ${(!isDemo && !item.isVirtual) ? '<button type="button" role="menuitem" class="is-danger" data-act="del">删除方案</button>' : ''}
                    ${(!item.isVirtual && !isDemo) ? '' : ''}
                </div>`,
            })}

            <div class="wbch-sec">
                <div class="wbch-sec-t">外观</div>
                <div class="wbch-props">
                    <button type="button" class="wbch-prop ${ov.paletteId ? 'is-set' : ''}" data-act="pal"><span class="wbch-prop-k"><i class="wbch-dot" style="background:${escapeHtml(palColors.accent || palColors.bg || '#8b5cf6')};"></i>配色</span><span class="wbch-prop-v">${escapeHtml(vis.palette?.name || '跟随默认')}${ICO_CHEV_R}</span></button>
                    <button type="button" class="wbch-prop ${ov.styleId ? 'is-set' : ''}" data-act="sty"><span class="wbch-prop-k">样式</span><span class="wbch-prop-v">${escapeHtml(vis.style?.name || '跟随默认')}${ICO_CHEV_R}</span></button>
                    <button type="button" class="wbch-prop ${(ov.dialogueMotion || ov.thoughtMotion) ? 'is-set' : ''}" data-act="mot"><span class="wbch-prop-k">动效</span><span class="wbch-prop-v">${escapeHtml(`${mLabel(ov.dialogueMotion, dlgM.id)} / ${mLabel(ov.thoughtMotion, thtM.id)}`)}${ICO_CHEV_R}</span></button>
                    <div class="wbch-prop wbch-prop-inline" data-prop-row="gender">
                        <span class="wbch-prop-k">性别</span>
                        <span class="wbch-seg-inline" role="group" aria-label="性别">
                            ${[['female', '♀', '女'], ['male', '♂', '男'], ['unknown', '?', '未知'], ['', '↺', '跟随推断']].map(([v, ic, lb]) => `<button type="button" class="${(ov.gender || '') === v ? 'is-on' : ''}" data-act="gen" data-val="${v}" title="${lb}" aria-pressed="${(ov.gender || '') === v}">${ic}</button>`).join('')}
                        </span>
                    </div>
                    <div class="wbch-prop wbch-prop-inline" data-prop-row="side">
                        <span class="wbch-prop-k">站位</span>
                        <span class="wbch-seg-inline" role="group" aria-label="站位">
                            <button type="button" class="${ov.alignSide === 'left' ? 'is-on' : ''}" data-act="side" data-val="left" title="靠左" aria-pressed="${ov.alignSide === 'left'}">${ICO_ALIGN_L}</button>
                            <button type="button" class="${!ov.alignSide ? 'is-on' : ''}" data-act="side" data-val="" title="默认" aria-pressed="${!ov.alignSide}">${ICO_ALIGN_C}</button>
                            <button type="button" class="${ov.alignSide === 'right' ? 'is-on' : ''}" data-act="side" data-val="right" title="靠右" aria-pressed="${ov.alignSide === 'right'}">${ICO_ALIGN_R}</button>
                        </span>
                    </div>
                    <button type="button" class="wbch-prop" data-act="sets"><span class="wbch-prop-k">套系</span><span class="wbch-prop-v">切换 / 保存${ICO_CHEV_R}</span></button>
                </div>
            </div>

            <div class="wbch-sec">
                <div class="wbch-sec-t"><span>头像与情绪</span>${moodCount ? `<span class="wbch-sec-sub">${moodCount} 张</span>` : ''}${typeof onOpenAvatarStation === 'function' ? '<button type="button" class="wbch-link" data-act="station">头像工位 ›</button>' : ''}</div>
                <div class="wbch-avsec" data-avsec></div>
            </div>

            <div class="wbch-sec">
                <div class="wbch-sec-t">语音</div>
                <div class="wbch-form">
                    <label class="wbch-field wbch-field-wide"><span>专属音色</span>
                        <select class="stbs-select" data-f="voice">
                            <option value="">跟随全局默认</option>
                            ${ALL_TTS_VOICES.map((v) => `<option value="${escapeHtml(v.id)}" ${v.id === curV ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="wbch-field"><span>专属语速</span><input type="range" data-f="spd" min="0.7" max="1.4" step="0.05" value="${curSpd}" /><em data-v="spd">${ov.ttsSpeed ? `${curSpd.toFixed(2)}×` : '默认'}</em></label>
                    <label class="wbch-field"><span>专属语调</span><input type="range" data-f="pit" min="-10" max="10" step="1" value="${curPit}" /><em data-v="pit">${ov.ttsPitch !== undefined && ov.ttsPitch !== null ? `${curPit >= 0 ? '+' : ''}${curPit}Hz` : '默认'}</em></label>
                    <div class="wbch-field-acts">
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="vreset">恢复默认</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="vtest">试听</button>
                    </div>
                </div>
            </div>

            <div class="wbch-sec">
                <div class="wbch-sec-t">${isUser ? '映射称呼' : '别称'}${myAliases.length ? `<span class="wbch-sec-sub">${myAliases.length} 个</span>` : ''}</div>
                <div class="wbch-alias-add">
                    <input class="stbs-input wbch-al-in" data-f="alias-in" placeholder="${isUser ? '输入剧情里对你的称呼（逗号、顿号或空格可填多个）' : '输入别称（逗号、顿号或空格隔开可填多个）'}" autocomplete="off" />
                    ${!isUser ? `<button type="button" class="stbs-btn stbs-btn-sm wbch-al-ai" data-act="alias-ai" title="AI 推荐 3 个高频别称">${ICO_SPARK}</button>` : ''}
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="alias-add">添加</button>
                </div>
                <div class="wbch-alias-list">
                    ${myAliases.length ? myAliases.map((a) => `<span class="wbch-alias-chip">${escapeHtml(a)}<button type="button" data-act="alias-del" data-a="${escapeHtml(a)}" title="移除" aria-label="移除">×</button></span>`).join('') : '<span class="wbch-sec-sub">暂未绑定称呼</span>'}
                </div>
            </div>

            ${(!isDemo && !isUser) ? `
            <div class="wbch-sec">
                <div class="wbch-sec-t">角色资料<span class="wbch-sec-sub">${tblTag ? escapeHtml(tblTag) : '数据库 / 记忆表格'}</span><button type="button" class="stbs-btn stbs-btn-sm wbch-link-btn" data-act="info-sync" ${hasChat ? '' : 'disabled'}>同步此人</button></div>
                <div class="wbch-info-synced">${!hasChat ? '<span class="wbch-sec-sub">进入具体会话后按会话隔离展示与同步</span>' : (info?.syncedText ? escapeHtml(info.syncedText) : '<span class="wbch-sec-sub">暂未同步到表格记录，点「同步此人」或左栏底部「同步全部资料」获取</span>')}</div>
                <label class="wbch-field wbch-field-col"><span>手填补充（本会话有效，优先用于 AI 生成头像，自动同步不覆盖）</span>
                    <textarea class="stbs-textarea wbch-info-manual" placeholder="可补充外貌、发色、衣着或性格细节…" ${hasChat ? '' : 'disabled'}>${escapeHtml(info?.manualNote || '')}</textarea>
                </label>
            </div>` : ''}

            <div class="wbch-sec">
                <div class="wbch-sec-t">${isDemo ? '演示名称' : '改名'}<span class="wbch-sec-sub">${isDemo ? '仅改演示角色显示名' : '整套外观 / 头像 / 别称整体迁户'}</span></div>
                <div class="wbch-rename">
                    <input class="stbs-input wbch-rename-in" data-f="rename-in" value="${escapeHtml(isDemo ? (ov.displayName || item.name) : item.name)}" autocomplete="off" />
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="rename">保存名称</button>
                </div>
            </div>
        `;

        const avEl = mainEl.querySelector('.wbch-head [data-av]');
        const avRef = resolveAvatarImageUrl(isDemo ? item.demoKey : normalizeName(item.name), item.name, '', { profileOverride: item.profile, isUser });
        if (avRef) mountThumbImg(avEl, avRef);

        const markChanged = () => {
            view.moreOpen = false;
            saveSettings();
            if (!isDemo) onRerenderAll();
            paint();
        };
        const ovOf = () => item.ensure();

        mainEl.querySelectorAll('[data-act]').forEach((btn) => {
            const act = btn.dataset.act;
            if (act === 'alias-del') {
                btn.onclick = () => {
                    const t = ovOf();
                    const k = isDemo ? 'demoAliases' : 'aliases';
                    t[k] = (t[k] || []).filter((x) => x !== btn.dataset.a);
                    markChanged();
                };
                return;
            }
            btn.onclick = () => {
                if (act === 'back') { view[selField()] = ''; paint(); return; }
                if (act === 'more') {
                    view.moreOpen = !view.moreOpen;
                    const menu = mainEl.querySelector('#wbch-more');
                    if (menu) menu.hidden = !view.moreOpen;
                    btn.setAttribute('aria-expanded', String(view.moreOpen));
                    return;
                }
                if (act === 'toggle') { const t = ovOf(); t.enabled = t.enabled === false; markChanged(); return; }
                if (act === 'star') { const t = ovOf(); t.isGlobal = !t.isGlobal; markChanged(); return; }
                if (act === 'del') {
                    bindSoftConfirm(btn, () => {
                        deleteIdentityProfile(item.kind, item.profile.id);
                        if (view[selField()] === item.key) view[selField()] = '';
                        onRerenderAll();
                        paint();
                    });
                    return;
                }
                if (act === 'demo-reset') {
                    const cur = getSettings();
                    if (item.demoKey === DEMO_CHAR_2_KEY) cur.demoProfile2 = createDemoCharacter2Override();
                    else cur.demoProfile = createDemoCharacterOverride();
                    saveSettings();
                    paint();
                    return;
                }
                if (act === 'dice') {
                    rerollCharacterTrueRandom(ovOf(), { curPaletteId: vis.palette?.id || '', curStyleId: vis.style?.id || '', curDlgMotion: dlgM.id, curThtMotion: thtM.id });
                    markChanged();
                    return;
                }
                if (act === 'pal') {
                    openCharPalettePicker({ title: `配色 · ${item.name}`, currentId: ov.paletteId || '', mode, anchor: btn, onPick: (id) => { ovOf().paletteId = id || ''; markChanged(); } });
                    return;
                }
                if (act === 'sty') {
                    openCharStylePicker({ title: `样式 · ${item.name}`, currentId: ov.styleId || '', anchor: btn, onPick: (id) => { ovOf().styleId = id || ''; markChanged(); } });
                    return;
                }
                if (act === 'mot') {
                    openCharMotionPicker({ title: `动效 · ${item.name}`, currentDialogue: ov.dialogueMotion || '', currentThought: ov.thoughtMotion || '', anchor: btn, onSave: ({ dialogueMotion, thoughtMotion }) => { const t = ovOf(); t.dialogueMotion = dialogueMotion || ''; t.thoughtMotion = thoughtMotion || ''; markChanged(); } });
                    return;
                }
                if (act === 'gen') {
                    const t = ovOf();
                    t.gender = btn.dataset.val || '';
                    markChanged();
                    return;
                }
                if (act === 'side') {
                    const t = ovOf();
                    t.alignSide = btn.dataset.val || '';
                    markChanged();
                    return;
                }
                if (act === 'sets') {
                    openCharSetsPopover(btn, { norm: item.name, displayName: item.name, kind: isUser ? 'user' : 'character', notify, onRerenderAll, onOpenSetsTab });
                    return;
                }
                if (act === 'station' && typeof onOpenAvatarStation === 'function') {
                    onOpenAvatarStation({
                        toolKind: 'avatar-station',
                        target: isDemo ? (item.demoKey === DEMO_CHAR_2_KEY ? 'demo2' : 'demo1') : (item.profile?.id || ('char-' + normalizeName(item.name))),
                        title: isDemo ? (ov.displayName || item.name) : item.name,
                        kind: isDemo ? 'demo' : item.kind,
                        profile: ov,
                        norm: isDemo ? item.demoKey : normalizeName(item.name),
                        displayName: item.name,
                        genderText,
                        ensureOv: ovOf,
                    });
                    return;
                }
                if (act === 'vreset') {
                    const t = ovOf();
                    t.ttsVoice = '';
                    delete t.ttsSpeed;
                    delete t.ttsPitch;
                    markChanged();
                    return;
                }
                if (act === 'vtest') {
                    speakNow({ name: item.name, gender: ov.gender || gInfo.gender, text: `你好，我是${item.name}。`, onError: (err) => notify(`试听失败：${err.message}`, 'error') });
                    return;
                }
                if (act === 'alias-add') {
                    const inEl = mainEl.querySelector('[data-f="alias-in"]');
                    const parts = splitAliasInput(inEl?.value || '').filter((x) => normalizeName(x) !== normalizeName(item.name));
                    if (!parts.length) return;
                    const t = ovOf();
                    const k = isDemo ? 'demoAliases' : 'aliases';
                    t[k] = Array.from(new Set([...(Array.isArray(t[k]) ? t[k] : []), ...parts]));
                    markChanged();
                    return;
                }
                if (act === 'alias-ai') {
                    btn.disabled = true;
                    const inEl = mainEl.querySelector('[data-f="alias-in"]');
                    suggestAliasesWithAI(item.name, ov.gender || gInfo.gender)
                        .then((arr) => { if (inEl) { inEl.value = (arr || []).join(', '); inEl.focus(); } })
                        .catch((err) => notify(`推荐失败：${err.message}`, 'error'))
                        .finally(() => { btn.disabled = false; });
                    return;
                }
                if (act === 'info-sync') {
                    const res = syncExternalCharacterInfo({ force: true, singleNorm: normalizeName(item.name) });
                    if (!res.ok) notify(res.reason || '同步失败', 'warning');
                    if (res.genderChanged) onRerenderAll();
                    paint();
                    return;
                }
                if (act === 'rename') {
                    const inEl = mainEl.querySelector('[data-f="rename-in"]');
                    const nextName = (inEl?.value || '').trim();
                    if (!nextName || nextName === item.name) return;
                    if (isDemo) {
                        ovOf().displayName = nextName;
                        saveSettings();
                        paint();
                        try { setPreviewChar?.({ name: nextName, key: item.demoKey, profileId: '', kind: 'demo' }); } catch { /* ignore */ }
                    } else {
                        const t = ovOf();
                        renameIdentityProfile(item.kind, t.id, nextName);
                        try { setPreviewChar?.({ name: nextName, key: '', profileId: t.id, kind: item.kind }); } catch { /* ignore */ }
                        onRerenderAll();
                        paint();
                    }
                    return;
                }
            };
        });

        // 语音控件
        const voSel = mainEl.querySelector('[data-f="voice"]');
        if (voSel) voSel.onchange = (e) => { ovOf().ttsVoice = e.target.value; saveSettings(); };
        const spd = mainEl.querySelector('[data-f="spd"]');
        if (spd) spd.oninput = (e) => {
            const v = Number(e.target.value) || 1;
            ovOf().ttsSpeed = v;
            saveSettings();
            const em = mainEl.querySelector('[data-v="spd"]');
            if (em) em.textContent = `${v.toFixed(2)}×`;
        };
        const pit = mainEl.querySelector('[data-f="pit"]');
        if (pit) pit.oninput = (e) => {
            const v = Math.round(Number(e.target.value) || 0);
            ovOf().ttsPitch = v;
            saveSettings();
            const em = mainEl.querySelector('[data-v="pit"]');
            if (em) em.textContent = `${v >= 0 ? '+' : ''}${v}Hz`;
        };

        // 别称输入回车
        const alIn = mainEl.querySelector('[data-f="alias-in"]');
        if (alIn) alIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); mainEl.querySelector('[data-act="alias-add"]')?.click(); } };

        // 手填补充
        const manTa = mainEl.querySelector('.wbch-info-manual');
        if (manTa) manTa.onchange = () => { saveManualCharacterNote(item.name, manTa.value); };

        // 改名回车
        const rnIn = mainEl.querySelector('[data-f="rename-in"]');
        if (rnIn) rnIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); mainEl.querySelector('[data-act="rename"]')?.click(); } };

        // 头像区
        const avsec = mainEl.querySelector('[data-avsec]');
        if (avsec) {
            try {
                renderWbAvatarGrid(avsec, {
                    kind: isDemo ? 'demo' : item.kind,
                    profile: ov,
                    norm: isDemo ? item.demoKey : normalizeName(item.name),
                    displayName: item.name,
                    genderText,
                    ensureOv: ovOf,
                    notify,
                    onOpenQueueTab,
                    openAlbum,
                    onChanged: () => { if (!isDemo) onRerenderAll(); paint(); },
                });
            } catch (err) { console.warn('[wbch] 头像区渲染失败', err); }
        }
    }

    // ---------- 总绘制 ----------
    function paint() {
        const { narrow } = shell.begin();
        const items = currentItems();
        const sf = selField();
        if (!narrow && !view[sf] && items.length) view[sf] = items[0].key;
        let selItem = items.find((it) => it.key === view[sf]) || null;
        if (narrow && view[sf] && !selItem) { view[sf] = ''; }
        const hasSel = Boolean(selItem);
        shell.end(narrow, hasSel);
        paintKind();
        paintScope();
        paintList(items, selItem);
        paintFoot();
        paintMain(selItem);
        paintMsync();
    }

    function paintListOnly() {
        const items = currentItems();
        const sf = selField();
        const selItem = items.find((it) => it.key === view[sf]) || null;
        paintList(items, selItem);
    }

    // ---------- 骨架上的事件 ----------
    searchEl.placeholder = view.kind === 'chars' ? '搜索角色' : '搜索用户';
    searchEl.value = view.kind === 'chars' ? view.filter : view.userFilter;
    searchEl.oninput = () => {
        if (view.kind === 'chars') view.filter = searchEl.value; else view.userFilter = searchEl.value;
        paintListOnly();
    };
    $('#wbch-add-toggle').onclick = () => {
        view.addOpen = !view.addOpen;
        addRow.hidden = !view.addOpen;
        if (view.addOpen) { addIn.placeholder = view.kind === 'chars' ? '添加角色名（支持重名）' : '添加用户 / 自设名（支持重名）'; addIn.focus(); }
    };
    const doAdd = () => {
        const raw = addIn.value.trim();
        if (!raw) return notify('请输入角色名称', 'warning');
        const chatKey = getCurrentChatKey();
        let created;
        if (view.kind === 'chars') {
            created = createIdentityProfile('character', { name: raw, isGlobal: view.scope === 'global', chatKey });
            view.selKey = created.id;
        } else {
            created = createIdentityProfile('user', { name: raw, isGlobal: view.userScope !== 'chat', chatKey, isPersonaBound: normalizeName(raw) === normalizeName(personaName()) });
            view.userSel = created.id;
        }
        addIn.value = '';
        view.addOpen = false;
        addRow.hidden = true;
        onRerenderAll();
        paint();
    };
    $('#wbch-add-ok').onclick = doAdd;
    addIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } else if (e.key === 'Escape') { view.addOpen = false; addRow.hidden = true; } };

    if (usersBtn) usersBtn.onclick = () => setKind(view.kind === 'chars' ? 'users' : 'chars');
    const footMoreBtn = $('#wbch-foot-more');
    if (footMoreBtn) footMoreBtn.onclick = () => {
        view.footMoreOpen = !view.footMoreOpen;
        paintFoot();
    };
    $('#wbch-reroll').onclick = () => {
        getSettings().globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        saveSettings();
        onRerenderAll();
        paint();
    };
    $('#wbch-reset-salt').onclick = () => {
        getSettings().globalSeedSalt = '';
        saveSettings();
        onRerenderAll();
        paint();
    };

    // P4b 窗口直达：组件卡点角色 → 开窗即选中（focus 由窗口管理器挂载时消费一次）
    if (deps.focus && deps.focus.kind === 'char') {
        const f = deps.focus;
        for (const sc of ['chat', 'all', 'global']) {
            const list = collectCharItemsForScope(sc);
            const hit = list.find((it) => (f.id && it.key === f.id) || (f.name && normalizeName(it.name) === normalizeName(f.name)));
            if (hit) { view.kind = 'chars'; view.scope = sc; view.filter = ''; view.selKey = hit.key; break; }
        }
    }
    paint();
}
