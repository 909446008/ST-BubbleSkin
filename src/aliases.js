/**
 * ST-BubbleSkin · 角色别名归并引擎（手动 / 本地关键字启发式 / 可选 AI 会话级）+ 真实头像解析
 */

import { normalizeName, isUnknownName } from './utils.js';
import { getSettings, saveSettings, getSTContext } from './settings.js';
import { getCurrentChatKey } from './gender.js';
import { requestAiCompletion } from './ai-client.js';
import { renderTaskMessages } from './ai-prompts.js';

const HONORIFIC_SUFFIX_RE = /(小姐|姑娘|女士|夫人|太太|先生|公子|少爷|大人|殿下|师兄|师姐|师弟|师妹|老师|教授|医生|队长|警官|老板|前辈|君|酱|桑)$/;
const PREFIX_NICK_RE = /^(小|阿|老)([\u4e00-\u9fff])$/;
const REDUPLICATED_RE = /^([\u4e00-\u9fff])\1$/;

const pendingAliasQueries = new Set();

function getSessionAliasMap() {
    const s = getSettings();
    const chatKey = getCurrentChatKey();
    return (s.aliasSessionCache && s.aliasSessionCache[chatKey]) || {};
}

/**
 * 收集当前主名候选列表（角色卡主角色 + 已有手动覆盖 + 本楼已出现长名）
 */
export function collectKnownCanonicalNames(extraNames = []) {
    const out = new Set();
    const ctx = getSTContext();
    if (ctx?.name2) { const n = normalizeName(ctx.name2); if (n) out.add(n); }
    if (ctx?.name1) { const n = normalizeName(ctx.name1); if (n) out.add(n); }
    const s = getSettings();
    Object.keys(s.characterOverrides || {}).forEach((k) => { if (k) out.add(k); });
    Object.values(s.aliases || {}).forEach((v) => { if (v) out.add(v); });
    for (const raw of extraNames) {
        const n = normalizeName(raw);
        if (n && n.length >= 2) out.add(n);
    }
    return Array.from(out);
}

/**
 * 本地零成本启发式别名匹配（宁缺毋滥：若命中多个候选则不误绑）
 */
function heuristicMatchAlias(norm, knownList) {
    if (!norm || knownList.includes(norm)) return null;
    const candidates = knownList.filter((k) => k && k !== norm && k.length >= 2);
    if (candidates.length === 0) return null;

    // 1) 叠字昵称：晚晚 -> 林晚
    const red = norm.match(REDUPLICATED_RE);
    if (red) {
        const ch = red[1];
        const hits = candidates.filter((k) => k.endsWith(ch) || k.includes(ch));
        if (hits.length === 1) return hits[0];
    }

    // 2) 亲昵前缀：小晚 / 阿晚 -> 林晚；老陈 -> 陈xx
    const pref = norm.match(PREFIX_NICK_RE);
    if (pref) {
        const [, p, ch] = pref;
        const hits = p === '老'
            ? candidates.filter((k) => k.startsWith(ch))
            : candidates.filter((k) => k.endsWith(ch) || k.startsWith(ch));
        if (hits.length === 1) return hits[0];
    }

    // 3) 敬称后缀：林小姐 -> 林晚；沈先生 -> 沈砚
    const suf = norm.match(HONORIFIC_SUFFIX_RE);
    if (suf) {
        const stem = norm.slice(0, -suf[1].length).trim();
        if (stem.length >= 1) {
            const hits = candidates.filter((k) => k.startsWith(stem));
            if (hits.length === 1) return hits[0];
        }
    }

    // 4) 英文名首词：Alice -> alice smith
    if (/^[a-z]{3,}$/i.test(norm)) {
        const hits = candidates.filter((k) => k.startsWith(`${norm} `));
        if (hits.length === 1) return hits[0];
    }
    return null;
}

/**
 * 解析角色的标准归并名（视觉/色组/样式/性别全部按标准名对齐，显示仍保留原文称呼）
 */
export function resolveCanonicalName(rawName, extraKnown = []) {
    const norm = normalizeName(rawName);
    if (!norm || isUnknownName(rawName)) return '';
    const s = getSettings();

    // 1) 手动固定别名最高优先
    if (s.aliases && s.aliases[norm]) return s.aliases[norm];

    // 黑名单（用户显式拆开的，不再自动归并）
    if (Array.isArray(s.aliasBlocklist) && s.aliasBlocklist.includes(norm)) return norm;

    // 2) 会话级缓存（AI 或自动已确认）
    const sesMap = getSessionAliasMap();
    if (sesMap[norm]) return sesMap[norm];

    // 3) 本地关键字启发式归并
    if (s.aliasAutoMatch !== false) {
        const known = collectKnownCanonicalNames(extraKnown);
        const hit = heuristicMatchAlias(norm, known);
        if (hit) return hit;
    }
    return norm;
}

/**
 * 可选异步 AI 别名推断：每个新称呼每会话只查一次，仅发送当前消息片段 + 已知角色名单（不扫全历史）
 */
export function scheduleAliasInference(rawName, knownNames, contextText, onMapped) {
    const s = getSettings();
    if (!s.aliasAiInfer) return;
    const norm = normalizeName(rawName);
    if (!norm || isUnknownName(rawName)) return;
    if (s.aliases?.[norm]) return;
    if (Array.isArray(s.aliasBlocklist) && s.aliasBlocklist.includes(norm)) return;

    const chatKey = getCurrentChatKey();
    if (s.aliasSessionCache?.[chatKey]?.[norm] !== undefined) return;

    const known = collectKnownCanonicalNames(knownNames).filter((k) => k !== norm).slice(0, 12);
    if (known.length === 0) return;

    const key = `${chatKey}::${norm}`;
    if (pendingAliasQueries.has(key)) return;
    pendingAliasQueries.add(key);

    const prompt = [
        `已知角色名单：${known.join('、')}`,
        `新出现的称呼：「${rawName}」`,
        '判断这个称呼是否明确指代名单里的某一位角色。若是，只输出名单中对应的那个原名；若不是或不确定，只输出 NONE。',
        '',
        '当前片段：',
        String(contextText || '').slice(-1200),
    ].join('\n');

    requestAiCompletion({
        task: 'alias',
        messages: renderTaskMessages('alias', {
            name: rawName,
            known: known.join('、'),
            context: String(contextText || '').slice(-1200),
        }),
        temperature: 0,
        maxTokens: 24,
        timeoutMs: 15000,
    }).then((out) => {
        const ans = normalizeName(String(out || '').trim());
        const cur = getSettings();
        if (!cur.aliasSessionCache) cur.aliasSessionCache = {};
        if (!cur.aliasSessionCache[chatKey]) cur.aliasSessionCache[chatKey] = {};
        if (ans && ans !== 'none' && known.includes(ans)) {
            cur.aliasSessionCache[chatKey][norm] = ans;
            saveSettings();
            if (typeof onMapped === 'function') onMapped(norm, ans);
        } else {
            cur.aliasSessionCache[chatKey][norm] = '';
            saveSettings();
        }
    }).catch(() => { /* 静默 */ }).finally(() => {
        pendingAliasQueries.delete(key);
    });
}

/**
 * 调用 AI 根据角色姓名和性别推测 3 个高频自然别称
 */
export async function suggestAliasesWithAI(displayName, gender = 'unknown') {
    const clean = String(displayName || '').trim();
    if (!clean) throw new Error('角色名称为空');
    const gText = gender === 'female' ? '女性' : (gender === 'male' ? '男性' : '未知');
    const raw = await requestAiCompletion({
        task: 'alias',
        messages: renderTaskMessages('aliasSuggest', { name: clean, gender: gText }),
        temperature: 0.4,
        maxTokens: 64,
        timeoutMs: 20000,
    });
    const list = Array.from(new Set(
        String(raw || '')
            .replace(/^["'「『`]+|["'」』`]+$/g, '')
            .split(/[,，、;；|\r\n]+/)
            .map((x) => x.replace(/^\d+[.)、\s]+/, '').trim())
            .filter((x) => x && normalizeName(x) !== normalizeName(clean)),
    )).slice(0, 5);
    if (list.length === 0) throw new Error('模型未返回有效别称');
    return list;
}

export function resolveAssetOrAvatarUrl(rawUrl) {
    const u = String(rawUrl || '').trim();
    if (!u) return '';
    if (u.startsWith('assets/')) {
        try {
            return new URL(`../${u}`, import.meta.url).href;
        } catch {
            return u;
        }
    }
    return u;
}

/**
 * 解析角色头像（4 级回退链）：
 * 1. 当前心情所属情绪桶专属头像 (moodAvatars[moodBucketId])
 * 2. 角色整体主头像 (avatarUrl)
 * 3. 酒馆当前角色卡 / {{user}} 头像（avatarMode === 'auto_card'）
 * 4. 空串（自动回退文字首字圆圈）
 */
export function resolveAvatarImageUrl(canonicalNorm, rawName = '', moodBucketId = '', { profileOverride = null, isUser = false } = {}) {
    const s = getSettings();
    const norm = canonicalNorm || normalizeName(rawName);
    if (!norm && !profileOverride && !isUser) return '';

    const ov = profileOverride || (norm === '__stbs_demo__'
        ? (s.demoProfile?.enabled === false ? null : s.demoProfile)
        : (norm === '__stbs_demo_2__'
            ? (s.demoProfile2?.enabled === false ? null : s.demoProfile2)
            : s.characterOverrides?.[norm]));
    if (ov) {
        if (moodBucketId && ov.moodAvatars && typeof ov.moodAvatars[moodBucketId] === 'string' && ov.moodAvatars[moodBucketId].trim()) {
            return resolveAssetOrAvatarUrl(ov.moodAvatars[moodBucketId]);
        }
        if (typeof ov.avatarUrl === 'string' && ov.avatarUrl.trim()) {
            return resolveAssetOrAvatarUrl(ov.avatarUrl);
        }
    }
    if (norm === '__stbs_demo__' || norm === '__stbs_demo_2__') return '';

    if (s.avatarMode !== 'auto_card') return '';
    const ctx = getSTContext();
    if (!ctx) return '';

    const ch = Array.isArray(ctx.characters) ? ctx.characters[ctx.characterId] : null;
    if (ch) {
        const cardNorm = normalizeName(ch.name || ctx.name2 || '');
        if (cardNorm && cardNorm === norm && ch.avatar) {
            return `/characters/${encodeURIComponent(ch.avatar)}`;
        }
    }

    const userNorm = normalizeName(ctx.name1 || '');
    if (isUser || (userNorm && userNorm === norm)) {
        const ua = globalThis.user_avatar || ctx.user_avatar;
        if (ua && typeof ua === 'string') {
            return ua.startsWith('/') || ua.startsWith('http') ? ua : `/User Avatars/${encodeURIComponent(ua)}`;
        }
    }
    return '';
}
