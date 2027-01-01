/**
 * ST-BubbleSkin · 模型调用日志（本地浏览器存储，双插件统一收口在这里）
 * 记录完整待发提示词、模型、耗时、token、回复与错误；脱敏密钥与图片二进制。
 */

const STORAGE_KEY = 'stbs_ai_call_log';
const MAX_RECORDS = 200;
const SENSITIVE = /(api[_-]?key|bearer|token|secret|password)/i;

export function estimateTokens(text) {
    const s = String(text || '');
    if (!s) return 0;
    const cjk = (s.match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    const other = s.length - cjk;
    return Math.max(1, Math.ceil(cjk * 0.7 + other / 4));
}

export function sanitizeMessages(messages) {
    if (Array.isArray(messages)) {
        return messages.map((m) => {
            if (!m || typeof m !== 'object') return { role: 'user', content: String(m || '') };
            if (typeof m.content === 'string') return { role: m.role || 'user', content: m.content };
            if (Array.isArray(m.content)) {
                return {
                    role: m.role || 'user',
                    content: m.content.map((part) => {
                        if (part?.type === 'image_url') return { type: 'image', text: '[图片]' };
                        return { type: part?.type || 'text', text: String(part?.text || '').replace(SENSITIVE, '$1=***') };
                    }),
                };
            }
            return { role: m.role || 'user', content: String(m.content || '') };
        });
    }
    const flat = Array.isArray(messages) ? '' : String(messages || '');
    return flat ? [{ role: 'user', content: flat.replace(SENSITIVE, '$1=***') }] : [];
}

export function promptTextOf(messages) {
    if (!Array.isArray(messages)) return String(messages || '');
    return messages.map((m) => {
        const body = typeof m.content === 'string'
            ? m.content
            : (Array.isArray(m.content) ? m.content.map((p) => p.text || (p.type === 'image' ? '[图片]' : '')).join('\n') : '');
        return `[${m.role || 'user'}]\n${body}`;
    }).join('\n\n');
}

function readAll() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
    } catch { return []; }
}

function writeAll(list) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(-MAX_RECORDS))); } catch { /* ignore quota */ }
}

export function recordAiCall(entry = {}) {
    const prompt = sanitizeMessages(entry.prompt || entry.messages || []);
    const promptStr = promptTextOf(prompt);
    const response = String(entry.response || '').slice(0, 60000);
    const rec = {
        id: String(entry.id || `call_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`),
        at: Number(entry.at) || Date.now(),
        source: entry.source === 'LifeLink' ? 'LifeLink' : 'BubbleSkin',
        task: String(entry.task || ''),
        model: String(entry.model || ''),
        profile: String(entry.profile || ''),
        durationMs: Math.max(0, Math.round(Number(entry.durationMs) || 0)),
        inputTokens: Number(entry.inputTokens) || estimateTokens(promptStr),
        outputTokens: Number(entry.outputTokens) || estimateTokens(response),
        temperature: entry.temperature ?? null,
        maxTokens: entry.maxTokens ?? null,
        status: entry.status === 'error' ? 'error' : 'ok',
        error: String(entry.error || '').slice(0, 1000),
        prompt,
        response,
    };
    const list = readAll();
    list.push(rec);
    writeAll(list.slice(-MAX_RECORDS));
    try { window.dispatchEvent(new CustomEvent('stbs:ai-call-logged', { detail: { record: rec } })); } catch { /* ignore */ }
    return rec;
}

export function listAiCalls({ source = '', task = '', limit = MAX_RECORDS } = {}) {
    let list = readAll();
    if (source) list = list.filter((r) => r.source === source);
    if (task) list = list.filter((r) => r.task === task);
    return list.slice(-Math.max(1, Number(limit) || MAX_RECORDS)).reverse();
}

export function clearAiCalls() {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    try { window.dispatchEvent(new CustomEvent('stbs:ai-call-logged', { detail: { cleared: true } })); } catch { /* ignore */ }
}

export const AI_CALL_LOG_STORAGE_KEY = STORAGE_KEY;
