/**
 * ST-BubbleSkin · 外部记忆（数据库 / 柚月表格）会话级同步与存储引擎
 * - 角色信息严格按当前 chatId 隔离存储：退出会话自动清空视图，切换会话自动换内容，切回原会话自动恢复
 * - 自动维护最近 60 个会话的 LRU 上限防配置膨胀
 * - 自动同步绝不覆盖用户手填补充，绝不触发后台自动重画头像
 */

import { normalizeName } from './utils.js';
import { getSettings, saveSettings, getSTContext, DEMO_CHAR_KEY, DEMO_CHAR_2_KEY } from './settings.js';
import { getCurrentChatKey, setSessionGender } from './gender.js';
import { getProfilesList, createIdentityProfile } from './profiles.js';
import {
    detectExternalMemorySources,
    readExternalTables,
    computeTablesFingerprint,
    extractCharactersFromTables,
} from './external-memory-adapters.js';

const MAX_STORED_CHATS = 60;
let lastFingerprintByChat = new Map();
let debounceTimer = null;
let shujukuHooked = false;

export function getActiveChatIdStrict() {
    const ctx = getSTContext();
    const raw = ctx?.chatId || ctx?.getCurrentChatId?.() || '';
    return String(raw || '').trim();
}

function getEffectiveChatBucketKey() {
    const strict = getActiveChatIdStrict();
    if (strict) return strict;
    const fallback = getCurrentChatKey();
    return (fallback && fallback !== 'default' && fallback !== '__default_chat__') ? fallback : '';
}

function pruneOldChatInfoBuckets(map) {
    const keys = Object.keys(map || {});
    if (keys.length <= MAX_STORED_CHATS) return;
    const ranked = keys.map((k) => {
        const entries = Object.values(map[k] || {});
        const latest = entries.reduce((m, it) => Math.max(m, Number(it?.updatedAt) || 0), 0);
        return { k, latest };
    }).sort((a, b) => a.latest - b.latest);
    const removeCount = keys.length - MAX_STORED_CHATS;
    for (let i = 0; i < removeCount; i++) delete map[ranked[i].k];
}

/**
 * 读取当前会话中指定角色的同步信息与手填补充（退回首页无会话时返回 null，不泄露上场残留）
 */
export function getChatCharacterInfo(normName) {
    const norm = normalizeName(normName);
    if (!norm || norm === DEMO_CHAR_KEY || norm === DEMO_CHAR_2_KEY) return null;
    const chatKey = getEffectiveChatBucketKey();
    if (!chatKey) return null;
    const map = getSettings().chatCharacterInfo?.[chatKey];
    return (map && map[norm]) ? map[norm] : null;
}

export function saveManualCharacterNote(normName, manualNote) {
    const norm = normalizeName(normName);
    const chatKey = getEffectiveChatBucketKey();
    if (!norm || !chatKey) return false;
    const s = getSettings();
    if (!s.chatCharacterInfo) s.chatCharacterInfo = {};
    if (!s.chatCharacterInfo[chatKey]) s.chatCharacterInfo[chatKey] = {};
    const cur = s.chatCharacterInfo[chatKey][norm] || {};
    cur.manualNote = String(manualNote || '').trim();
    cur.updatedAt = Date.now();
    s.chatCharacterInfo[chatKey][norm] = cur;
    pruneOldChatInfoBuckets(s.chatCharacterInfo);
    saveSettings();
    return true;
}

function collectKnownTargetsForSync(chatKey) {
    const s = getSettings();
    const targetByNorm = new Map(); // aliasOrNameNorm -> canonicalNorm
    const register = (mainName, aliases = []) => {
        const mn = normalizeName(mainName);
        if (!mn) return;
        targetByNorm.set(mn, mn);
        for (const a of (aliases || [])) {
            const an = normalizeName(a);
            if (an && !targetByNorm.has(an)) targetByNorm.set(an, mn);
        }
    };
    for (const p of getProfilesList('user')) register(p.name, p.aliases);
    for (const p of getProfilesList('character')) register(p.name, p.aliases);
    const personaName = String(getSTContext()?.name1 || '').trim();
    if (personaName) register(personaName);
    try {
        document.querySelectorAll('#chat .stbs-bubble[data-stbs-norm]').forEach((el) => {
            const nm = el.dataset.stbsName || '';
            const norm = el.dataset.stbsNorm || '';
            if (norm) targetByNorm.set(norm, norm);
            if (nm && normalizeName(nm)) targetByNorm.set(normalizeName(nm), norm || normalizeName(nm));
        });
    } catch { /* ignore */ }
    for (const k of Object.keys(s.chatCharacterInfo?.[chatKey] || {})) {
        if (!targetByNorm.has(k)) targetByNorm.set(k, k);
    }
    return targetByNorm;
}

/**
 * 执行一次外部表格同步（支持一键全部含 User，或指定 singleNorm 单人同步）
 */
export function syncExternalCharacterInfo({ force = false, singleNorm = '', rawShujukuOverride = null } = {}) {
    const chatKey = getEffectiveChatBucketKey();
    if (!chatKey) return { ok: false, skipped: true, reason: '当前未进入任何会话', updated: 0, created: 0, sourceLabel: '' };
    const s = getSettings();
    const cfg = s.memorySync || {};
    const { source, sourceLabel, tables } = readExternalTables(cfg.source || 'auto', rawShujukuOverride);
    if (source === 'none' || tables.length === 0) {
        return { ok: false, skipped: false, reason: '未检测到可用数据库或记忆表格', updated: 0, created: 0, sourceLabel };
    }

    const fp = computeTablesFingerprint(tables);
    if (!force && !singleNorm && lastFingerprintByChat.get(chatKey) === fp) {
        return { ok: true, skipped: true, updated: 0, created: 0, sourceLabel };
    }
    lastFingerprintByChat.set(chatKey, fp);

    const extracted = extractCharactersFromTables(tables, cfg);
    const targetMap = collectKnownTargetsForSync(chatKey);
    const singleTarget = singleNorm ? normalizeName(singleNorm) : '';
    if (!s.chatCharacterInfo) s.chatCharacterInfo = {};
    if (!s.chatCharacterInfo[chatKey]) s.chatCharacterInfo[chatKey] = {};
    const bucket = s.chatCharacterInfo[chatKey];

    let updated = 0;
    let created = 0;
    let genderChanged = false;
    const now = Date.now();

    for (const rec of extracted) {
        const recNorm = normalizeName(rec.name);
        if (!recNorm) continue;
        let canonical = targetMap.get(recNorm) || '';
        if (singleTarget && canonical !== singleTarget && recNorm !== singleTarget) continue;
        if (!canonical) {
            if (singleTarget) canonical = singleTarget;
            else if (cfg.autoCreateChars) {
                createIdentityProfile('character', { name: rec.name, isGlobal: false, chatKey, gender: rec.gender || '' });
                canonical = recNorm;
                targetMap.set(recNorm, recNorm);
                created += 1;
            } else {
                continue;
            }
        }
        const prev = bucket[canonical] || {};
        bucket[canonical] = {
            syncedText: rec.syncedText,
            syncedFields: rec.syncedFields,
            syncedTables: rec.syncedTables,
            manualNote: prev.manualNote || '',
            source,
            sourceLabel,
            updatedAt: now,
        };
        updated += 1;
        if (rec.gender && s.gender?.autoRecord !== false) {
            setSessionGender(canonical, rec.gender);
            genderChanged = true;
        }
    }

    if (updated > 0 || created > 0) {
        pruneOldChatInfoBuckets(s.chatCharacterInfo);
        saveSettings();
    }
    return { ok: true, skipped: false, updated, created, genderChanged, sourceLabel, totalParsed: extracted.length };
}

export function scheduleAutoMemorySync({ onSynced = null, delayMs = 800 } = {}) {
    const cfg = getSettings().memorySync;
    if (!cfg || cfg.autoSync === false) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        debounceTimer = null;
        const res = syncExternalCharacterInfo({ force: false });
        if (res.ok && !res.skipped && (res.updated > 0 || res.created > 0) && typeof onSynced === 'function') {
            onSynced(res);
        }
    }, delayMs);
}

/**
 * 挂载龙血数据库事件推回调（零轮询，仅在数据库真正更新表时触发）
 */
export function initExternalMemoryBridge({ onSynced = null } = {}) {
    const tryBind = () => {
        if (shujukuHooked) return true;
        const det = detectExternalMemorySources();
        if (det.shujuku && typeof det.shujukuApi.registerTableUpdateCallback === 'function') {
            det.shujukuApi.registerTableUpdateCallback((tableData) => {
                const cfg = getSettings().memorySync;
                if (!cfg || cfg.autoSync === false) return;
                const res = syncExternalCharacterInfo({ force: false, rawShujukuOverride: tableData });
                if (res.ok && !res.skipped && (res.updated > 0 || res.created > 0) && typeof onSynced === 'function') {
                    onSynced(res);
                }
            });
            shujukuHooked = true;
            return true;
        }
        return false;
    };
    if (!tryBind()) setTimeout(tryBind, 3000);
}
