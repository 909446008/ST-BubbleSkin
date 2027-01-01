/**
 * ST-BubbleSkin · 统一多模型 AI 客户端中心（多方案管理 + 按功能路由）
 */

import { getSettings, saveSettings, getSTContext } from './settings.js';
import { recordAiCall } from './ai-call-log.js';

export const DEFAULT_MAX_TOKENS = 35000;
const MODEL_MAX_TOKENS_CAP = new Map();
let lastCallModel = '';
const MAX_TOKENS_LADDER = [32768, 16384, 8192, 4096];

export function parseMaxTokensCapFromError(errText, currentBudget) {
    const t = String(errText || '');
    if (!/(max_tokens|max_completion_tokens|output[\s_-]*tokens?|token[\s_-]*limit|maximum.*token|valid range|range\s*\[)/i.test(t)) {
        return 0;
    }
    const patterns = [
        /\[\s*\d+\s*,\s*(\d{3,6})\s*\]/i,
        /(?:<=|=<|at most|maximum(?:\s+(?:allowed|value|output|completion|tokens?|limit))*(?:\s+(?:is|of))?|max(?:imum)?\s*(?:output|completion)?\s*tokens?(?:\s*(?:is|allowed))?|cannot exceed|exceeds?(?:\s+the)?(?:\s+maximum)?|limit(?:\s+of|\s+is)?)\s*[:=]?\s*(\d{3,6})/i,
    ];
    for (const re of patterns) {
        const m = t.match(re);
        if (m) {
            const n = Number(m[1]);
            if (Number.isFinite(n) && n >= 256 && n < currentBudget) return n;
        }
    }
    return MAX_TOKENS_LADDER.find((n) => n < currentBudget) || 0;
}

export const AI_TASK_META = [
    { id: 'style', label: '生成样式' },
    { id: 'palette', label: '生成配色' },
    { id: 'format', label: '生成格式规则' },
    { id: 'promptStitch', label: '提示词缝合' },
    { id: 'previewSample', label: '生成预览样例' },
    { id: 'mood', label: '心情批量分桶' },
    { id: 'moodDesign', label: '情绪样式设计' },
    { id: 'avatarPrompt', label: '头像提示词编写' },
    { id: 'gender', label: '性别辅助识别' },
    { id: 'alias', label: '称呼别名识别' },
];

export function normalizeApiBaseUrl(rawUrl) {
    let u = String(rawUrl || '').trim().replace(/\/+$/, '');
    u = u.replace(/\/chat\/completions$/i, '').replace(/\/models$/i, '').replace(/\/+$/, '');
    return u;
}

export function resolveEndpoints(rawUrl) {
    const base = normalizeApiBaseUrl(rawUrl);
    if (!base) return { base: '', chatUrl: '', modelsUrl: '' };
    const hasVer = /\/v\d+(?:beta\d*)?$/i.test(base);
    const root = hasVer ? base : `${base}/v1`;
    return { base, chatUrl: `${root}/chat/completions`, modelsUrl: `${root}/models` };
}

/**
 * 确保至少有一套模型方案（首次自动从旧版 gender.customApi* 无痛迁移）
 */
export function ensureAiProfiles() {
    const s = getSettings();
    if (!Array.isArray(s.aiProfiles)) s.aiProfiles = [];
    if (s.aiProfiles.length === 0) {
        const g = s.gender || {};
        s.aiProfiles.push({
            id: 'default-main',
            name: g.aiProvider === 'custom_openai' ? '默认自定义模型' : '当前聊天接口',
            provider: g.aiProvider === 'custom_openai' ? 'custom_openai' : 'st_quiet',
            apiUrl: g.customApiUrl || '',
            apiKey: g.customApiKey || '',
            model: g.customModel || '',
            fetchedModels: Array.isArray(g.fetchedModels) ? [...g.fetchedModels] : [],
        });
        s.aiDefaultProfileId = 'default-main';
    }
    if (!s.aiDefaultProfileId || !s.aiProfiles.some((p) => p.id === s.aiDefaultProfileId)) {
        s.aiDefaultProfileId = s.aiProfiles[0].id;
    }
    return s.aiProfiles;
}

export function getAiProfiles() {
    return ensureAiProfiles();
}

export function getProfileById(profileId) {
    const list = ensureAiProfiles();
    return list.find((p) => p.id === profileId) || list.find((p) => p.id === getSettings().aiDefaultProfileId) || list[0];
}

export function getActiveProfileForTask(task = '') {
    const s = getSettings();
    ensureAiProfiles();
    const routedId = task && s.aiRoutes ? s.aiRoutes[task] : '';
    return getProfileById(routedId || s.aiDefaultProfileId);
}

export function createAiProfile(partial = {}) {
    const list = ensureAiProfiles();
    const item = {
        id: `llm-${Date.now().toString(36)}`,
        name: String(partial.name || `模型方案 ${list.length + 1}`).trim(),
        provider: partial.provider === 'st_quiet' ? 'st_quiet' : 'custom_openai',
        apiUrl: String(partial.apiUrl || '').trim(),
        apiKey: String(partial.apiKey || '').trim(),
        model: String(partial.model || '').trim(),
        fetchedModels: [],
    };
    list.push(item);
    saveSettings();
    return item;
}

export function deleteAiProfile(profileId) {
    const s = getSettings();
    const list = ensureAiProfiles();
    if (list.length <= 1) throw new Error('至少保留一套模型方案');
    s.aiProfiles = list.filter((p) => p.id !== profileId);
    if (s.aiDefaultProfileId === profileId) s.aiDefaultProfileId = s.aiProfiles[0].id;
    if (s.aiRoutes) {
        for (const k of Object.keys(s.aiRoutes)) {
            if (s.aiRoutes[k] === profileId) s.aiRoutes[k] = '';
        }
    }
    saveSettings();
}

export function getAiConfigSummary(task = '') {
    const p = getActiveProfileForTask(task);
    if (p.provider === 'custom_openai') {
        const model = (p.model || '').trim() || '未选择模型';
        const url = normalizeApiBaseUrl(p.apiUrl) || '未配置接口地址';
        return {
            provider: 'custom_openai',
            profileName: p.name,
            label: `${p.name} · ${model}`,
            detail: url,
            ready: Boolean(p.apiUrl && p.model),
        };
    }
    const ctx = getSTContext();
    const hasQuiet = Boolean(ctx && typeof ctx.generateQuietPrompt === 'function');
    return {
        provider: 'st_quiet',
        profileName: p.name,
        label: `${p.name}（当前聊天接口）`,
        detail: hasQuiet ? '可用' : '不可用，请切换为自定义接口',
        ready: hasQuiet,
    };
}

export async function fetchAvailableModels(overrideUrl = null, overrideKey = null, profileId = null) {
    const p = profileId ? getProfileById(profileId) : getActiveProfileForTask();
    const apiUrl = overrideUrl !== null ? overrideUrl : (p.apiUrl || '');
    const apiKey = overrideKey !== null ? overrideKey : (p.apiKey || '');
    const { base, modelsUrl } = resolveEndpoints(apiUrl);
    if (!base) throw new Error('请先填写接口地址');

    const headers = {};
    if (apiKey.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;
    const tryUrls = Array.from(new Set([modelsUrl, `${base}/models`]));
    let lastErr = null;
    let payload = null;

    for (const u of tryUrls) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
            const res = await fetch(u, { method: 'GET', headers, signal: controller.signal });
            if (!res.ok) {
                const errText = await res.text().catch(() => '');
                throw new Error(`HTTP ${res.status}${errText ? `: ${errText.slice(0, 80)}` : ''}`);
            }
            payload = await res.json();
            break;
        } catch (err) {
            lastErr = err;
        } finally {
            clearTimeout(timer);
        }
    }
    if (!payload) throw new Error(`获取模型列表失败：${lastErr?.message || '网络异常'}`);

    const rawList = Array.isArray(payload.data)
        ? payload.data
        : (Array.isArray(payload.models) ? payload.models : (Array.isArray(payload) ? payload : []));
    const ids = Array.from(new Set(
        rawList.map((it) => (typeof it === 'string' ? it : (it?.id || it?.name || ''))).map((s) => String(s).trim()).filter(Boolean),
    )).sort((a, b) => a.localeCompare(b));
    if (ids.length === 0) throw new Error('接口返回成功，但模型列表为空');

    p.fetchedModels = ids;
    if (!p.model) {
        const prefer = ids.find((m) => /mini|flash|haiku|turbo|lite|deepseek-chat/i.test(m));
        p.model = prefer || ids[0];
    }
    saveSettings();
    return ids;
}

async function requestAiCompletionImpl({
    systemPrompt = '',
    userPrompt = '',
    messages: customMessages = null,
    temperature = 0.7,
    maxTokens = DEFAULT_MAX_TOKENS,
    timeoutMs = 120000,
    task = '',
    profileId = null,
}) {
    const reqMaxTokens = Number(maxTokens) > 0 ? Number(maxTokens) : DEFAULT_MAX_TOKENS;
    const effTimeoutMs = task === 'ping' ? Math.max(10000, Number(timeoutMs) || 20000) : Math.max(120000, Number(timeoutMs) || 120000);
    const p = profileId ? getProfileById(profileId) : getActiveProfileForTask(task);
    if (p.provider === 'custom_openai') {
        const { chatUrl } = resolveEndpoints(p.apiUrl || '');
        const model = (p.model || '').trim();
        lastCallModel = model;
        if (!chatUrl || !model) {
            throw new Error(`请先完善模型方案「${p.name}」的接口地址与模型`);
        }
        const headers = { 'Content-Type': 'application/json' };
        if ((p.apiKey || '').trim()) headers.Authorization = `Bearer ${p.apiKey.trim()}`;
        const msgs = Array.isArray(customMessages) && customMessages.length > 0
            ? customMessages
            : [
                ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
                { role: 'user', content: userPrompt },
            ];

        const cacheKey = `${chatUrl}::${model}`;
        const doFetch = async (budget) => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), effTimeoutMs);
            try {
                const res = await fetch(chatUrl, {
                    method: 'POST',
                    headers,
                    signal: controller.signal,
                    body: JSON.stringify({ model, temperature, max_tokens: budget, messages: msgs }),
                });
                if (!res.ok) {
                    const errText = await res.text().catch(() => '');
                    const err = new Error(`HTTP ${res.status}${errText ? ` (${errText.slice(0, 120)})` : ''}`);
                    err.httpStatus = res.status;
                    err.errText = errText;
                    throw err;
                }
                const data = await res.json();
                const ch = data?.choices?.[0];
                const rawC = ch?.message?.content;
                const text = Array.isArray(rawC) ? rawC.map((x) => (typeof x === 'string' ? x : (x?.text || ''))).join('') : String(rawC || '');
                return { text, finish: ch?.finish_reason || '', hasReasoning: Boolean(ch?.message?.reasoning_content) };
            } catch (err) {
                if (err?.name === 'AbortError' || /aborted/i.test(String(err?.message || ''))) {
                    throw new Error(`请求超时（超过 ${Math.round(effTimeoutMs / 1000)} 秒），模型响应较慢，可重试或切换更快的模型`);
                }
                throw err;
            } finally {
                clearTimeout(timer);
            }
        };

        const cachedCap = MODEL_MAX_TOKENS_CAP.get(cacheKey) || 0;
        let budget = cachedCap > 0 ? Math.min(reqMaxTokens, cachedCap) : reqMaxTokens;
        let first = null;
        for (let attempt = 0; attempt < 4; attempt++) {
            try {
                first = await doFetch(budget);
                break;
            } catch (err) {
                if (err?.httpStatus === 400) {
                    const nextCap = parseMaxTokensCapFromError(err.errText || err.message, budget);
                    if (nextCap > 0 && nextCap < budget) {
                        MODEL_MAX_TOKENS_CAP.set(cacheKey, nextCap);
                        budget = nextCap;
                        continue;
                    }
                }
                throw err;
            }
        }
        if (!first.text.trim() && first.finish === 'length' && budget < DEFAULT_MAX_TOKENS) {
            const nextBudget = cachedCap > 0 ? Math.min(cachedCap, DEFAULT_MAX_TOKENS) : DEFAULT_MAX_TOKENS;
            if (nextBudget > budget) {
                const retry = await doFetch(nextBudget);
                return retry.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
            }
        }
        return first.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    }

    const ctx = getSTContext();
    if (!ctx || typeof ctx.generateQuietPrompt !== 'function') {
        throw new Error('当前环境不支持聊天接口静默调用，请切换为自定义接口');
    }
    const combined = Array.isArray(customMessages) && customMessages.length > 0
        ? customMessages.map((m) => m.content).join('\n\n')
        : (systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt);
    const out = await ctx.generateQuietPrompt({
        quietPrompt: combined,
        quietToLoud: false,
        skipWIAN: true,
        responseLength: reqMaxTokens,
    });
    return String(out || '');
}

export async function testAiConnection(profileId = null) {
    const p = profileId ? getProfileById(profileId) : getActiveProfileForTask();
    const t0 = Date.now();
    const reply = await requestAiCompletion({
        systemPrompt: 'Reply with OK only.',
        userPrompt: 'Ping',
        temperature: 0,
        maxTokens: 1024,
        timeoutMs: 20000,
        task: 'ping',
        profileId: p.id,
    });
    return {
        ok: true,
        latencyMs: Date.now() - t0,
        modelLabel: p.provider === 'custom_openai' ? `${p.name} · ${p.model}` : p.name,
        reply: reply.trim().slice(0, 40) || 'OK',
    };
}

export async function requestAiCompletion(args = {}) {
    const t0 = Date.now();
    try {
        const out = await requestAiCompletionImpl(args);
        if (args.task !== 'ping') {
            try {
                const msgs = Array.isArray(args.messages) && args.messages.length
                    ? args.messages
                    : [...(args.systemPrompt ? [{ role: 'system', content: args.systemPrompt }] : []), { role: 'user', content: args.userPrompt || '' }];
                recordAiCall({
                    source: 'BubbleSkin', task: args.task || '', model: lastCallModel, profile: args.profileId || '',
                    durationMs: Date.now() - t0, temperature: args.temperature, maxTokens: args.maxTokens,
                    prompt: msgs, response: out, status: 'ok',
                });
            } catch { /* ignore logging failure */ }
        }
        return out;
    } catch (err) {
        if (args.task !== 'ping') {
            try {
                const msgs = Array.isArray(args.messages) && args.messages.length
                    ? args.messages
                    : [...(args.systemPrompt ? [{ role: 'system', content: args.systemPrompt }] : []), { role: 'user', content: args.userPrompt || '' }];
                recordAiCall({
                    source: 'BubbleSkin', task: args.task || '', model: lastCallModel, profile: args.profileId || '',
                    durationMs: Date.now() - t0, temperature: args.temperature, maxTokens: args.maxTokens,
                    prompt: msgs, response: '', status: 'error', error: String(err?.message || err),
                });
            } catch { /* ignore */ }
        }
        throw err;
    }
}
