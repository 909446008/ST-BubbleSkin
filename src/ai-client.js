/**
 * ST-BubbleSkin · 统一 AI 模型客户端中心
 * - 全插件唯一模型配置与调用入口（样式工坊 / 色卡工坊 / 格式工坊 / 性别补全 全部共享）
 * - 支持：
 *     1. 酒馆当前 API (generateQuietPrompt)
 *     2. 自定义轻量 OpenAI 兼容小模型（支持 GET /v1/models 一键拉取模型列表 + ⚡ 测试连接实测延迟）
 */

import { getSettings, saveSettings, getSTContext } from './settings.js';

/**
 * 规范化 OpenAI 兼容接口的 Base URL（去掉末尾 / 或 /chat/completions 或 /models）
 */
export function normalizeApiBaseUrl(rawUrl) {
    let u = String(rawUrl || '').trim().replace(/\/+$/, '');
    u = u.replace(/\/chat\/completions$/i, '').replace(/\/models$/i, '').replace(/\/+$/, '');
    return u;
}

/**
 * 构造 chat/completions 与 models 端点
 */
export function resolveEndpoints(rawUrl) {
    const base = normalizeApiBaseUrl(rawUrl);
    if (!base) return { base: '', chatUrl: '', modelsUrl: '' };
    const hasVer = /\/v\d+(?:beta\d*)?$/i.test(base);
    const root = hasVer ? base : `${base}/v1`;
    return {
        base,
        chatUrl: `${root}/chat/completions`,
        modelsUrl: `${root}/models`,
    };
}

/**
 * 获取当前 AI 配置摘要（供各工坊顶部状态条展示）
 */
export function getAiConfigSummary() {
    const g = getSettings().gender || {};
    if (g.aiProvider === 'custom_openai') {
        const model = (g.customModel || '').trim() || '未选模型';
        const url = normalizeApiBaseUrl(g.customApiUrl) || '未填地址';
        return {
            provider: 'custom_openai',
            label: `轻量小模型 · ${model}`,
            detail: url,
            ready: Boolean(g.customApiUrl && g.customModel),
        };
    }
    const ctx = getSTContext();
    const hasQuiet = Boolean(ctx && typeof ctx.generateQuietPrompt === 'function');
    return {
        provider: 'st_quiet',
        label: '酒馆当前 API',
        detail: hasQuiet ? 'generateQuietPrompt 就绪' : '未检测到酒馆 API（请切到自定义轻量模型）',
        ready: hasQuiet,
    };
}

/**
 * 一键从 OpenAI 兼容接口拉取可用模型列表（GET /v1/models）
 * 自动尝试主路径与无 /v1 回退，排序后存入 settings.gender.fetchedModels
 */
export async function fetchAvailableModels(overrideUrl = null, overrideKey = null) {
    const g = getSettings().gender || {};
    const apiUrl = overrideUrl !== null ? overrideUrl : (g.customApiUrl || '');
    const apiKey = overrideKey !== null ? overrideKey : (g.customApiKey || '');
    const { base, modelsUrl } = resolveEndpoints(apiUrl);
    if (!base) {
        throw new Error('请先填写 API Base URL（例如 https://newapi.apizy.icu/v1）');
    }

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

    if (!payload) {
        throw new Error(`拉取模型列表失败：${lastErr?.message || '网络异常或跨域限制'}`);
    }

    const rawList = Array.isArray(payload.data)
        ? payload.data
        : (Array.isArray(payload.models) ? payload.models : (Array.isArray(payload) ? payload : []));

    const ids = Array.from(new Set(
        rawList
            .map((item) => (typeof item === 'string' ? item : (item?.id || item?.name || '')))
            .map((s) => String(s).trim())
            .filter(Boolean),
    )).sort((a, b) => a.localeCompare(b));

    if (ids.length === 0) {
        throw new Error('接口返回成功，但模型列表为空');
    }

    g.fetchedModels = ids;
    if (!g.customModel || !ids.includes(g.customModel)) {
        // 优先挑一个常见的轻量快速模型作为默认建议
        const prefer = ids.find((m) => /mini|flash|haiku|turbo|lite|deepseek-chat/i.test(m));
        if (!g.customModel) g.customModel = prefer || ids[0];
    }
    saveSettings();
    return ids;
}

/**
 * 统一发送对话补全请求
 */
export async function requestAiCompletion({
    systemPrompt = '',
    userPrompt = '',
    temperature = 0.7,
    maxTokens = 800,
    timeoutMs = 35000,
    provider = null,
}) {
    const g = getSettings().gender || {};
    const useProvider = provider || g.aiProvider || 'st_quiet';

    if (useProvider === 'custom_openai') {
        const { chatUrl } = resolveEndpoints(g.customApiUrl || '');
        const model = (g.customModel || '').trim();
        if (!chatUrl || !model) {
            throw new Error('请先在「🤖 AI工坊 → 🔌 模型」里填写 API 地址并选择模型');
        }
        const headers = { 'Content-Type': 'application/json' };
        if ((g.customApiKey || '').trim()) {
            headers.Authorization = `Bearer ${g.customApiKey.trim()}`;
        }
        const messages = [];
        if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
        messages.push({ role: 'user', content: userPrompt });

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(chatUrl, {
                method: 'POST',
                headers,
                signal: controller.signal,
                body: JSON.stringify({
                    model,
                    temperature,
                    max_tokens: maxTokens,
                    messages,
                }),
            });
            if (!res.ok) {
                const errText = await res.text().catch(() => '');
                throw new Error(`模型接口返回 HTTP ${res.status}${errText ? ` (${errText.slice(0, 100)})` : ''}`);
            }
            const data = await res.json();
            return String(data?.choices?.[0]?.message?.content || '');
        } finally {
            clearTimeout(timer);
        }
    }

    const ctx = getSTContext();
    if (!ctx || typeof ctx.generateQuietPrompt !== 'function') {
        throw new Error('当前环境未检测到酒馆 generateQuietPrompt，请切到「自定义轻量小模型」模式');
    }
    const combined = systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt;
    const out = await ctx.generateQuietPrompt({
        quietPrompt: combined,
        quietToLoud: false,
        skipWIAN: true,
        responseLength: maxTokens,
    });
    return String(out || '');
}

/**
 * 一键测试当前 AI 模型连接，返回真实延迟 (ms) 与回复片段
 */
export async function testAiConnection() {
    const g = getSettings().gender || {};
    const t0 = Date.now();
    const reply = await requestAiCompletion({
        systemPrompt: 'Reply with OK only.',
        userPrompt: 'Ping',
        temperature: 0,
        maxTokens: 12,
        timeoutMs: 15000,
        provider: g.aiProvider || 'st_quiet',
    });
    const latencyMs = Date.now() - t0;
    const modelLabel = g.aiProvider === 'custom_openai' ? (g.customModel || '自定义模型') : '酒馆当前 API';
    return {
        ok: true,
        latencyMs,
        modelLabel,
        reply: reply.trim().slice(0, 40) || 'OK',
    };
}
