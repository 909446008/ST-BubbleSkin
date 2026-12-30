/**
 * ST-BubbleSkin · 首次进对话自动人物同步引擎（零模型消耗）
 * 自动扫描：1) 当前角色卡与群成员  2) 关联世界书明确的人物档案条目  3) 最近楼层发言人与气泡说话人
 * 严格按会话 chatKey 隔离入库，绝不污染全局角色池，并精准过滤地点/设定/规则等非人物词条。
 */

import { normalizeName, toHalfWidth } from './utils.js';
import { getSettings, saveSettings, getSTContext, DEMO_CHAR_KEY, DEMO_CHAR_2_KEY } from './settings.js';
import { getCurrentChatKey } from './gender.js';
import { getProfilesList, createIdentityProfile } from './profiles.js';
import { compileActiveRules } from './parser.js';
import { emitBridgeEvent } from './bridge.js';

const syncedSessions = new Map(); // chatKey -> 'empty' | 'has'

const NON_CHAR_RE = /^(我|你|您|他|她|它|系统|旁白|叙述|画外音|解说|提示|规则|设定|世界观|背景|地点|场景|时间|日期|状态栏|变量|模板|格式|说明|指南|摘要|货币|道具|物品|组织|势力|阵营|通用|默认|me|you|i|user|player|system|narrator|assistant|rule|world|setting|lore|note|prompt|format)$/i;
const CHAR_TITLE_PREFIX_RE = /^(?:【?(?:人物|角色|NPC|角色档案|人物档案|人物卡|角色卡|档案|登场人物|主要角色|Character|NPC|Char)[】\]：:\s\-·]+)(.+)$/i;
const CHAR_FIELD_WORDS = ['性别', '年龄', '身高', '外貌', '性格', '身份', '职业', '关系', '发色', '瞳色', '衣着', '穿着', '人设'];

function cleanCandidateName(raw) {
    let s = String(raw || '').trim();
    s = s.replace(/^[\s「」『』【】\[\]《》()（）"'*]+|[\s「」『』【】\[\]《》()（）"'*]+$/g, '').trim();
    if (!s || s.length > 24) return '';
    if (/^[\d\s\p{P}\p{S}_]+$/u.test(s)) return '';
    if (/[{}\\/<>|：:;；，,。！？!?\r\n]/.test(s)) return '';
    if (NON_CHAR_RE.test(s)) return '';
    return s;
}

function collectWorldbookEntries(ctx) {
    const out = [];
    const pushList = (raw) => {
        if (!raw) return;
        const arr = Array.isArray(raw) ? raw : (typeof raw === 'object' ? Object.values(raw) : []);
        for (const it of arr) {
            if (it && typeof it === 'object' && it.disable !== true && it.enabled !== false) out.push(it);
        }
    };
    const ch = Array.isArray(ctx?.characters) ? ctx.characters[ctx.characterId] : null;
    pushList(ch?.data?.character_book?.entries);
    pushList(ch?.character_book?.entries);
    pushList(ctx?.worldInfo?.entries || ctx?.worldInfo);
    pushList(ctx?.world_info?.entries || ctx?.world_info);
    return out;
}

function extractNamesFromWorldbook(ctx) {
    const results = new Map(); // norm -> { name, summary }
    const entries = collectWorldbookEntries(ctx);
    for (const e of entries) {
        const comment = String(e.comment || e.title || e.name || '').trim();
        const content = String(e.content || e.entry || '').trim();
        const keys = Array.isArray(e.keys) ? e.keys : (Array.isArray(e.key) ? e.key : []);
        let pickedName = '';

        const pm = comment.match(CHAR_TITLE_PREFIX_RE);
        if (pm) {
            pickedName = cleanCandidateName(pm[1].split(/[（(\-—|/]/)[0]);
        } else {
            let fieldHits = 0;
            for (const fw of CHAR_FIELD_WORDS) if (content.includes(fw)) fieldHits++;
            if (fieldHits >= 2) {
                const rawCand = keys[0] || comment.split(/[（(\-—|/]/)[0];
                const cand = cleanCandidateName(rawCand);
                // 无明确人物前缀时，仅接受简短自然人名（中文 2-5 字或 1-2 词英文名）
                if (cand && (/^[\u4e00-\u9fa5]{2,5}$/.test(cand) || /^[A-Za-z][A-Za-z.'-]{1,14}(?:\s[A-Za-z][A-Za-z.'-]{1,14})?$/.test(cand))) {
                    pickedName = cand;
                }
            }
        }
        if (!pickedName) continue;
        const norm = normalizeName(pickedName);
        if (!norm || results.has(norm)) continue;
        results.set(norm, { name: pickedName, summary: content.slice(0, 1200) });
    }
    return results;
}

function extractNamesFromRecentChat(ctx, ruleGroups, maxFloors = 30) {
    const found = new Map(); // norm -> displayName
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const slice = chat.slice(-Math.max(1, maxFloors));
    const compiled = compileActiveRules(ruleGroups);
    const reBlock = /(?:\[\[|<<)BUBBLE\|([^\]>\r\n]+)(?:\]\]|>>)/gi;
    const reNameAttr = /(?:^|[|｜])\s*(?:name|speaker|char|n)\s*[=＝]\s*([^|｜\]>＞\r\n]+)/i;

    const add = (raw) => {
        const clean = cleanCandidateName(raw);
        const norm = normalizeName(toHalfWidth(clean));
        if (clean && norm && !found.has(norm)) found.set(norm, clean);
    };

    for (const msg of slice) {
        if (!msg) continue;
        if (!msg.is_user && !msg.is_system && msg.name) add(msg.name);
        const text = String(msg.mes || '');
        if (!text) continue;
        let m;
        reBlock.lastIndex = 0;
        while ((m = reBlock.exec(text)) !== null) {
            const nm = m[1].match(reNameAttr);
            if (nm) add(nm[1]);
        }
        for (const line of text.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.length > 400) continue;
            for (const r of compiled.singles) {
                if (!r.nameGroup) continue;
                r.re.lastIndex = 0;
                const sm = r.re.exec(trimmed);
                if (sm && sm[r.nameGroup]) { add(sm[r.nameGroup]); break; }
            }
        }
    }
    return found;
}

function upsertSyncedCharNote(chatKey, norm, text, sourceLabel) {
    if (!chatKey || !norm || !text) return;
    const s = getSettings();
    if (!s.chatCharacterInfo) s.chatCharacterInfo = {};
    if (!s.chatCharacterInfo[chatKey]) s.chatCharacterInfo[chatKey] = {};
    const cur = s.chatCharacterInfo[chatKey][norm] || {};
    if (!cur.syncedText) {
        cur.syncedText = text.slice(0, 12000);
        cur.sourceLabel = sourceLabel;
        cur.updatedAt = Date.now();
        s.chatCharacterInfo[chatKey][norm] = cur;
    }
}

export function resetSessionSyncCache() {
    syncedSessions.clear();
}

/**
 * 自动同步当前会话人物（角色卡 + 关联世界书 + 最近楼层），同一会话默认仅自动执行一次
 */
export function autoSyncSessionCharacters({ force = false, maxFloors = 30 } = {}) {
    const ctx = getSTContext();
    if (!ctx) return { added: 0, totalFound: 0, skipped: true };
    const chatKey = getCurrentChatKey();
    if (!chatKey) return { added: 0, totalFound: 0, skipped: true };

    const chatArr = Array.isArray(ctx.chat) ? ctx.chat : [];
    const stage = chatArr.length > 0 ? 'has' : 'empty';
    if (!force && syncedSessions.get(chatKey) === stage) {
        return { added: 0, totalFound: 0, skipped: true };
    }
    syncedSessions.set(chatKey, stage);

    const s = getSettings();
    const skipNorms = new Set([DEMO_CHAR_KEY, DEMO_CHAR_2_KEY]);
    const userName = normalizeName(ctx.name1 || '');
    if (userName) skipNorms.add(userName);
    for (const up of getProfilesList('user')) {
        if (!up) continue;
        const un = normalizeName(up.name);
        if (un) skipNorms.add(un);
        (up.aliases || []).forEach((a) => { const an = normalizeName(a); if (an) skipNorms.add(an); });
    }

    const existingInSession = new Set();
    for (const cp of getProfilesList('character')) {
        if (!cp) continue;
        if (!cp.isGlobal && cp.chatKey && cp.chatKey !== chatKey) continue;
        const cn = normalizeName(cp.name);
        if (cn) existingInSession.add(cn);
        (cp.aliases || []).forEach((a) => { const an = normalizeName(a); if (an) existingInSession.add(an); });
    }

    const candidates = new Map(); // norm -> { name, summary, source }
    const addCand = (rawName, summary = '', source = '') => {
        const clean = cleanCandidateName(rawName);
        const norm = normalizeName(toHalfWidth(clean));
        if (!clean || !norm || skipNorms.has(norm)) return;
        const prev = candidates.get(norm);
        if (!prev) candidates.set(norm, { name: clean, summary, source });
        else if (!prev.summary && summary) { prev.summary = summary; prev.source = source; }
    };

    // 1. 当前主角色卡 & 群成员
    const ch = Array.isArray(ctx.characters) ? ctx.characters[ctx.characterId] : null;
    if (ch?.name) {
        const desc = [ch.description || ch.data?.description, ch.personality || ch.data?.personality].filter(Boolean).join('\n');
        addCand(ch.name, desc, '角色卡');
    } else if (ctx.name2) {
        addCand(ctx.name2, '', '角色卡');
    }
    if (ctx.groupId && Array.isArray(ctx.groups) && Array.isArray(ctx.characters)) {
        const grp = ctx.groups.find((g) => String(g.id) === String(ctx.groupId));
        for (const av of (grp?.members || [])) {
            const member = ctx.characters.find((c) => c && (c.avatar === av || c.name === av));
            if (member?.name) addCand(member.name, String(member.description || ''), '群聊角色卡');
        }
    }

    // 2. 关联世界书人物条目
    for (const [, info] of extractNamesFromWorldbook(ctx)) {
        addCand(info.name, info.summary, '世界书');
    }

    // 3. 最近楼层发言人与气泡说话人
    for (const [, displayName] of extractNamesFromRecentChat(ctx, s.ruleGroups, maxFloors)) {
        addCand(displayName, '', '近期楼层');
    }

    let added = 0;
    for (const [norm, info] of candidates) {
        if (info.summary) upsertSyncedCharNote(chatKey, norm, info.summary, info.source || '自动同步');
        if (existingInSession.has(norm)) continue;
        createIdentityProfile('character', { name: info.name, isGlobal: false, chatKey });
        existingInSession.add(norm);
        added++;
    }

    if (added > 0) {
        saveSettings();
        try { emitBridgeEvent('profiles_updated', { chatKey, added }); } catch { /* ignore */ }
    }
    return { added, totalFound: candidates.size, skipped: false };
}
