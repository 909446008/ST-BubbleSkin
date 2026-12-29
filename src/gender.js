/**
 * ST-BubbleSkin · 三层性别系统 + 可选异步去重模型补全
 *
 * 优先级：
 *   1. 手动全局映射 (settings.characterOverrides[norm].gender)
 *   2. 角色卡元数据只读推断 (characters[characterId] 简介/描述/标签中明确线索)
 *   3. 会话级记录 (settings.gender.sessionCache[chatId][norm])
 *   4. 可选异步模型补全（不阻塞渲染、失败静默、默认写会话级、支持用户提升为全局）
 *   5. 未知 -> 'unknown'（灰色爱心）
 */

import { normalizeName, isUnknownName } from './utils.js';
import { getSettings, saveSettings, getSTContext } from './settings.js';

/** 防止同一会话内对同一姓名并发重复请求模型补全 */
const pendingInferences = new Set();
const inferenceQueue = [];
let isQueueRunning = false;

/**
 * 获取当前会话 ID（用于隔离会话级性别缓存，换会话绝不串）
 */
export function getCurrentChatKey() {
    const ctx = getSTContext();
    if (ctx) {
        if (typeof ctx.getCurrentChatId === 'function') {
            const id = ctx.getCurrentChatId();
            if (id) return String(id);
        }
        if (ctx.chatId) return String(ctx.chatId);
    }
    return '__default_chat__';
}

/**
 * 从当前角色卡只读提取明确性别线索（只读，不修改角色卡）
 * 仅针对当前主角色（name2）匹配，避免误伤同卡里的其他 NPC
 */
function readCharacterCardGender(normName) {
    const ctx = getSTContext();
    if (!ctx || !Array.isArray(ctx.characters)) return null;
    const ch = ctx.characters[ctx.characterId];
    if (!ch) return null;

    const cardNameNorm = normalizeName(ch.name || ctx.name2 || '');
    if (!cardNameNorm || cardNameNorm !== normName) return null;

    const meta = [
        ch.data?.extensions?.gender,
        ch.data?.gender,
        ch.gender,
    ].filter(Boolean).join(' ').toLowerCase();

    if (/\b(female|woman|girl|she\/her)\b|女|女性|少女|姑娘/.test(meta)) return 'female';
    if (/\b(male|man|boy|he\/him)\b|男|男性|少年|男子/.test(meta)) return 'male';

    // 检查角色描述中结构化字段（如 "性别：女" / "Gender: Female"）
    const desc = String(ch.description || ch.data?.description || ch.personality || '');
    const fieldMatch = desc.match(/(?:性别|gender|sex)\s*[:：=]\s*([^\n\r,，;；。]{1,12})/i);
    if (fieldMatch) {
        const val = fieldMatch[1].trim().toLowerCase();
        if (/^(女|女性|少女|淑女|female|woman|girl|f)\b/.test(val)) return 'female';
        if (/^(男|男性|少年|男子|male|man|boy|m)\b/.test(val)) return 'male';
    }
    return null;
}

/**
 * 同步解析角色性别与来源层级
 * @param {string} rawName
 * @param {boolean} [isUnknown=false]
 * @returns {{ gender: 'female' | 'male' | 'unknown', source: 'manual' | 'card' | 'session' | 'unknown' }}
 */
export function resolveGender(rawName, isUnknown = false) {
    if (isUnknown || isUnknownName(rawName)) {
        return { gender: 'unknown', source: 'unknown' };
    }
    const settings = getSettings();
    const norm = normalizeName(rawName);
    if (!norm) return { gender: 'unknown', source: 'unknown' };

    // 1. 手动全局映射
    const manual = settings.characterOverrides?.[norm]?.gender;
    if (manual === 'female' || manual === 'male' || manual === 'unknown') {
        return { gender: manual, source: 'manual' };
    }

    // 2. 角色卡元数据只读
    const cardGender = readCharacterCardGender(norm);
    if (cardGender) {
        return { gender: cardGender, source: 'card' };
    }

    // 3. 会话级记录（按 chatId 隔离）
    const chatKey = getCurrentChatKey();
    const sessionGender = settings.gender?.sessionCache?.[chatKey]?.[norm];
    if (sessionGender === 'female' || sessionGender === 'male' || sessionGender === 'unknown') {
        return { gender: sessionGender, source: 'session' };
    }

    return { gender: 'unknown', source: 'unknown' };
}

/**
 * 写入会话级性别缓存（受 autoRecord 开关控制）
 */
export function setSessionGender(rawName, gender) {
    const settings = getSettings();
    if (!settings.gender?.autoRecord) return;
    const norm = normalizeName(rawName);
    if (!norm || isUnknownName(norm)) return;
    const chatKey = getCurrentChatKey();
    if (!settings.gender.sessionCache) settings.gender.sessionCache = {};
    if (!settings.gender.sessionCache[chatKey]) settings.gender.sessionCache[chatKey] = {};
    settings.gender.sessionCache[chatKey][norm] = gender;
    saveSettings();
}

/**
 * 将某个会话级性别提升为全局手动映射
 */
export function promoteGenderToGlobal(rawName, gender) {
    const settings = getSettings();
    const norm = normalizeName(rawName);
    if (!norm) return;
    if (!settings.characterOverrides) settings.characterOverrides = {};
    settings.characterOverrides[norm] = {
        ...(settings.characterOverrides[norm] || {}),
        gender,
    };
    saveSettings();
}

/**
 * 解析模型返回的严格三选一结果
 */
function parseInferredGender(text) {
    const s = String(text ?? '').trim().toLowerCase();
    if (/\bfemale\b/.test(s) && !/\bmale\b/.test(s.replace(/female/g, ''))) return 'female';
    if (/\bmale\b/.test(s) && !/\bfemale\b/.test(s)) return 'male';
    if (/^女/.test(s)) return 'female';
    if (/^男/.test(s)) return 'male';
    return 'unknown';
}

/**
 * 调用模型推断单名角色性别（失败静默返回 null）
 */
async function callModelForGender(displayName, contextText) {
    const settings = getSettings();
    const gCfg = settings.gender || {};
    const prompt = [
        `请根据下方对话上下文，判断角色「${displayName}」的性别。`,
        '严格规则：',
        '1. 只输出一个英文单词：female 或 male 或 unknown。',
        '2. 不要解释、不要标点、不要思考过程。',
        '3. 如果上下文没有明确性别线索，必须输出 unknown，严禁猜测。',
        '',
        '上下文：',
        String(contextText || '').slice(-1500),
    ].join('\n');

    try {
        if (gCfg.aiProvider === 'custom_openai' && gCfg.customApiUrl && gCfg.customModel) {
            const url = gCfg.customApiUrl.trim().replace(/\/+$/, '');
            const endpoint = /\/chat\/completions$/i.test(url) ? url : `${url}/chat/completions`;
            const headers = { 'Content-Type': 'application/json' };
            if (gCfg.customApiKey) headers.Authorization = `Bearer ${gCfg.customApiKey.trim()}`;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 15000);
            try {
                const res = await fetch(endpoint, {
                    method: 'POST',
                    headers,
                    signal: controller.signal,
                    body: JSON.stringify({
                        model: gCfg.customModel.trim(),
                        temperature: 0,
                        max_tokens: 16,
                        messages: [
                            { role: 'system', content: 'You classify character gender from context. Output only one word: female, male, or unknown.' },
                            { role: 'user', content: prompt },
                        ],
                    }),
                });
                if (!res.ok) return null;
                const data = await res.json();
                const content = data?.choices?.[0]?.message?.content || '';
                return parseInferredGender(content);
            } finally {
                clearTimeout(timer);
            }
        }

        // 默认使用 SillyTavern 的 generateQuietPrompt
        const ctx = getSTContext();
        if (ctx && typeof ctx.generateQuietPrompt === 'function') {
            const result = await ctx.generateQuietPrompt({
                quietPrompt: prompt,
                quietToLoud: false,
                skipWIAN: true,
                responseLength: 16,
            });
            return parseInferredGender(result);
        }
    } catch {
        // 严格静默失败，绝不干扰主流程
    }
    return null;
}

async function processInferenceQueue(onUpdated) {
    if (isQueueRunning) return;
    isQueueRunning = true;
    try {
        while (inferenceQueue.length > 0) {
            const item = inferenceQueue.shift();
            try {
                const inferred = await callModelForGender(item.displayName, item.contextText);
                if (inferred) {
                    setSessionGender(item.displayName, inferred);
                    if (typeof onUpdated === 'function') {
                        onUpdated(item.norm, inferred);
                    }
                }
            } catch {
                // 静默
            }
        }
    } finally {
        isQueueRunning = false;
    }
}

/**
 * 异步入队触发性别补全（仅当开启 aiInferEnabled + autoRecord 且尚未有任何确定来源时触发）
 * 同一会话内同一角色去重，绝不重复刷 API
 */
export function scheduleGenderInference(displayName, contextText, onUpdated) {
    const settings = getSettings();
    const gCfg = settings.gender || {};
    if (!gCfg.aiInferEnabled || !gCfg.autoRecord) return;
    if (isUnknownName(displayName)) return;

    const { source } = resolveGender(displayName, false);
    if (source !== 'unknown') return;

    const norm = normalizeName(displayName);
    const chatKey = getCurrentChatKey();
    const dedupeKey = `${chatKey}::${norm}`;
    if (pendingInferences.has(dedupeKey)) return;

    pendingInferences.add(dedupeKey);
    inferenceQueue.push({ norm, displayName, contextText });

    // 轻微延迟执行，避开酒馆刚生成完的锁冲突
    setTimeout(() => {
        processInferenceQueue(onUpdated);
    }, 600);
}
