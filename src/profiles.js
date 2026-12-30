/**
 * ST-BubbleSkin · 统一角色方案池与用户映射引擎
 * - 独立 ID 方案列表：支持启用/停用开关、彻底改名、允许重名多方案（同时开启时按条真随机）
 * - {{user}} 识别：用户映射方案（主名 + 多分隔符别称） -> 当前 Persona 名 -> 第一/第二人称（我/你/Me/You）
 * - 100% 无痛自动迁移老版 characterOverrides 与 aliases
 */

import { normalizeName, deepClone } from './utils.js';
import { getSettings, saveSettings, getSTContext, DEMO_CHAR_KEY, DEMO_CHAR_2_KEY } from './settings.js';
import { getCurrentChatKey } from './gender.js';

const USER_SELF_WORDS = new Set(['我', '本人', '玩家', 'me', 'i', 'user', 'player', '{{user}}']);
const USER_YOU_WORDS = new Set(['你', '您', 'you']);

export function splitAliasInput(raw) {
    return Array.from(new Set(
        String(raw || '')
            .split(/[,，、;；|\s]+/)
            .map((x) => x.trim())
            .filter(Boolean),
    ));
}

function makeId(prefix = 'cp') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * 首次无痛迁移旧版 characterOverrides + aliases -> characterProfiles
 */
export function ensureProfilesMigrated() {
    const s = getSettings();
    if (!Array.isArray(s.characterProfiles)) s.characterProfiles = [];
    if (!Array.isArray(s.userProfiles)) s.userProfiles = [];
    if (s.profilesMigratedV221) return;

    const oldOv = s.characterOverrides || {};
    const oldAliases = s.aliases || {};
    const aliasByTarget = new Map();
    for (const [al, target] of Object.entries(oldAliases)) {
        const tn = normalizeName(target);
        if (!tn) continue;
        if (!aliasByTarget.has(tn)) aliasByTarget.set(tn, []);
        aliasByTarget.get(tn).push(al);
    }

    const existingNames = new Set(s.characterProfiles.map((p) => normalizeName(p.name)));
    for (const [normKey, ov] of Object.entries(oldOv)) {
        if (!normKey || normKey === DEMO_CHAR_KEY || normKey === DEMO_CHAR_2_KEY || !ov || typeof ov !== 'object') continue;
        const norm = normalizeName(normKey);
        if (!norm || existingNames.has(norm)) continue;
        const cp = {
            id: makeId('cp'),
            name: ov.displayName || normKey,
            enabled: ov.enabled !== false,
            isGlobal: Boolean(ov.isGlobal),
            chatKey: ov.chatKey || '',
            aliases: Array.from(new Set([...(Array.isArray(ov.aliases) ? ov.aliases : []), ...(aliasByTarget.get(norm) || [])])),
            paletteId: ov.paletteId || '',
            styleId: ov.styleId || '',
            dialogueMotion: ov.dialogueMotion || '',
            thoughtMotion: ov.thoughtMotion || '',
            gender: ov.gender || '',
            alignSide: ov.alignSide || '',
            avatarUrl: ov.avatarUrl || '',
            moodAvatars: ov.moodAvatars && typeof ov.moodAvatars === 'object' ? deepClone(ov.moodAvatars) : {},
            appearance: ov.appearance && typeof ov.appearance === 'object' ? deepClone(ov.appearance) : null,
            rerollSalt: Number(ov.rerollSalt) || 0,
        };
        s.characterProfiles.push(cp);
        existingNames.add(norm);
    }
    s.profilesMigratedV221 = true;
}

export function getProfilesList(kind = 'character') {
    ensureProfilesMigrated();
    const s = getSettings();
    return kind === 'user' ? s.userProfiles : s.characterProfiles;
}

export function getProfileById(kind, id) {
    return getProfilesList(kind).find((p) => p && p.id === id) || null;
}

function notifyProfilesChanged(action = 'update') {
    if (typeof window === 'undefined') return;
    try { window.dispatchEvent(new CustomEvent('stbs:internal-bridge', { detail: { type: 'profiles_updated', payload: { action } } })); } catch { /* ignore */ }
}

export function createIdentityProfile(kind = 'character', partial = {}) {
    const list = getProfilesList(kind);
    const chatKey = getCurrentChatKey();
    const item = {
        id: makeId(kind === 'user' ? 'up' : 'cp'),
        name: String(partial.name || '').trim() || (kind === 'user' ? '我的自设' : '新角色'),
        enabled: partial.enabled !== false,
        isGlobal: partial.isGlobal !== undefined ? Boolean(partial.isGlobal) : (kind === 'user'),
        chatKey: partial.chatKey !== undefined ? partial.chatKey : (partial.isGlobal ? '' : chatKey),
        aliases: Array.isArray(partial.aliases) ? partial.aliases.filter(Boolean) : [],
        paletteId: partial.paletteId || '',
        styleId: partial.styleId || '',
        dialogueMotion: partial.dialogueMotion || '',
        thoughtMotion: partial.thoughtMotion || '',
        gender: partial.gender || '',
        alignSide: partial.alignSide || '',
        avatarUrl: partial.avatarUrl || '',
        moodAvatars: partial.moodAvatars ? deepClone(partial.moodAvatars) : {},
        appearance: partial.appearance ? deepClone(partial.appearance) : null,
        rerollSalt: Number(partial.rerollSalt) || 0,
        isPersonaBound: Boolean(partial.isPersonaBound),
    };
    list.push(item);
    saveSettings();
    notifyProfilesChanged('create');
    return item;
}

export function renameIdentityProfile(kind, id, newName) {
    const clean = String(newName || '').trim();
    if (!clean) return false;
    const item = getProfileById(kind, id);
    if (!item) return false;
    item.name = clean;
    saveSettings();
    notifyProfilesChanged('rename');
    return true;
}

export function deleteIdentityProfile(kind, id) {
    const s = getSettings();
    ensureProfilesMigrated();
    if (kind === 'user') s.userProfiles = s.userProfiles.filter((p) => p && p.id !== id);
    else s.characterProfiles = s.characterProfiles.filter((p) => p && p.id !== id);
    saveSettings();
    notifyProfilesChanged('delete');
}

function isProfileInScope(p, chatKey) {
    if (!p || p.enabled === false) return false;
    if (p.isGlobal) return true;
    if (!p.chatKey || !chatKey) return true;
    return p.chatKey === chatKey;
}

function profileMatchesName(p, targetNorm, personaNorm) {
    if (!p) return false;
    if (targetNorm) {
        if (normalizeName(p.name) === targetNorm) return true;
        if (Array.isArray(p.aliases) && p.aliases.some((a) => normalizeName(a) === targetNorm)) return true;
    }
    if (p.isPersonaBound && personaNorm && targetNorm && targetNorm === personaNorm) return true;
    return false;
}

function pickRandomProfile(candidates, pinnedId = '') {
    if (!candidates || candidates.length === 0) return null;
    if (pinnedId) {
        const hit = candidates.find((p) => p.id === pinnedId);
        if (hit) return hit;
    }
    if (candidates.length === 1) return candidates[0];
    return candidates[Math.floor(Math.random() * candidates.length)];
}

/**
 * 解析一条气泡应命中的身份方案与是否为 {{user}}（自己）：
 * - 先匹配已启用的用户映射方案（命中即认定为自己）
 * - 再结合「匹配当前 Persona」与「识别 我/你」判断是否自己
 * - 非用户时匹配已启用的角色方案（允许同名多套同时开启，命中多个时真随机抽取）
 */
export function resolveProfileForBubble({
    rawName = '',
    canonicalNorm = '',
    overrideKey = '',
    isPreview = false,
    chatKey = '',
    pinnedProfileId = '',
} = {}) {
    ensureProfilesMigrated();
    const s = getSettings();
    const matchDemo = (demoObj, demoKey, defName) => {
        if (!demoObj) return null;
        if (demoObj.enabled === false) return { profile: null, kind: 'none', isUser: false, profileId: '' };
        return { profile: demoObj, kind: 'demo', isUser: false, profileId: demoKey };
    };
    if (overrideKey === DEMO_CHAR_KEY) return matchDemo(s.demoProfile, DEMO_CHAR_KEY);
    if (overrideKey === DEMO_CHAR_2_KEY) return matchDemo(s.demoProfile2, DEMO_CHAR_2_KEY);

    const activeChat = chatKey || getCurrentChatKey();
    const ctx = getSTContext();
    const personaNorm = normalizeName(ctx?.name1 || '');
    const rawNorm = normalizeName(rawName);
    const norm = canonicalNorm || rawNorm;

    // 预览模式下，两个示例角色作为正常人物按名称/别称参与匹配（停用即不生效，所见即所得）
    if (isPreview && rawNorm) {
        const checkDemoHit = (demoObj, demoKey) => {
            if (!demoObj) return null;
            const dNorm = normalizeName(demoObj.displayName || '');
            const dAliases = Array.isArray(demoObj.demoAliases) ? demoObj.demoAliases.map((a) => normalizeName(a)) : [];
            if ((dNorm && (rawNorm === dNorm || norm === dNorm)) || dAliases.includes(rawNorm) || dAliases.includes(norm)) {
                return matchDemo(demoObj, demoKey);
            }
            return null;
        };
        const hit1 = checkDemoHit(s.demoProfile, DEMO_CHAR_KEY);
        if (hit1) return hit1;
        const hit2 = checkDemoHit(s.demoProfile2, DEMO_CHAR_2_KEY);
        if (hit2) return hit2;
    }

    // 1) 优先匹配用户映射方案
    const activeUsers = (s.userProfiles || []).filter((p) => isProfileInScope(p, activeChat));
    const directUserHits = activeUsers.filter((p) => profileMatchesName(p, rawNorm, personaNorm) || (norm !== rawNorm && profileMatchesName(p, norm, personaNorm)));
    if (directUserHits.length > 0) {
        const picked = pickRandomProfile(directUserHits, pinnedProfileId);
        return { profile: picked, kind: 'user', isUser: true, profileId: picked.id };
    }

    // 2) 判断是否属于自动识别的自己（当前 Persona / 独立「识别我」/ 独立「识别你」）
    const matchSelf = s.userMatchSelf !== undefined ? Boolean(s.userMatchSelf) : (s.userMatchPronouns !== false);
    const matchYou = s.userMatchYou !== undefined ? Boolean(s.userMatchYou) : (s.userMatchPronouns !== false);
    const isPersonaSelf = Boolean(s.userMatchPersona !== false && personaNorm && (rawNorm === personaNorm || norm === personaNorm));
    const isSelfPronoun = Boolean(matchSelf && (USER_SELF_WORDS.has(rawNorm) || USER_SELF_WORDS.has(norm)));
    const isYouPronoun = Boolean(matchYou && (USER_YOU_WORDS.has(rawNorm) || USER_YOU_WORDS.has(norm)));
    if (isPersonaSelf || isSelfPronoun || isYouPronoun) {
        const personaBoundHits = activeUsers.filter((p) => p.isPersonaBound || (personaNorm && normalizeName(p.name) === personaNorm));
        const picked = pickRandomProfile(personaBoundHits, pinnedProfileId);
        return { profile: picked, kind: 'user', isUser: true, profileId: picked ? picked.id : '' };
    }

    // 3) 匹配角色方案池（允许同名多方案，同时开启则每条气泡真随机抽取）
    const activeChars = (s.characterProfiles || []).filter((p) => isProfileInScope(p, activeChat));
    const charHits = activeChars.filter((p) => profileMatchesName(p, rawNorm, '') || (norm !== rawNorm && profileMatchesName(p, norm, '')));
    if (charHits.length > 0) {
        const picked = pickRandomProfile(charHits, pinnedProfileId);
        return { profile: picked, kind: 'character', isUser: false, profileId: picked.id };
    }

    return { profile: null, kind: 'none', isUser: false, profileId: '' };
}
