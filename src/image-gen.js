/**
 * ST-BubbleSkin · 多生图引擎执行器（Metheus-Qing / OpenAI 兼容 / 第三方 NovelAI）+ 角色信息读取
 */

import { normalizeName } from './utils.js';
import { getSettings, getSTContext } from './settings.js';
import { requestAiCompletion } from './ai-client.js';
import { renderTaskMessages } from './ai-prompts.js';
import { getImageProfileById } from './image-profiles.js';
import { resolveGender } from './gender.js';
import { getChatCharacterInfo } from './external-memory.js';

function base64ToBlob(b64, mime = 'image/png') {
    const clean = String(b64 || '').replace(/^data:image\/[^;]+;base64,/i, '').trim();
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
}

/**
 * 轻量纯 JS 提取 NovelAI 返回的 ZIP 内首张图片（支持 Stored 与 Deflate）
 */
async function extractFirstImageFromZip(arrayBuf) {
    const bytes = new Uint8Array(arrayBuf);
    const view = new DataView(arrayBuf);
    // 查找 Local File Header (0x04034b50)
    if (bytes.length < 30 || view.getUint32(0, true) !== 0x04034b50) {
        return new Blob([bytes], { type: 'image/png' });
    }
    const method = view.getUint16(8, true);
    const compSize = view.getUint32(18, true);
    const nameLen = view.getUint16(26, true);
    const extraLen = view.getUint16(28, true);
    const start = 30 + nameLen + extraLen;
    const end = compSize > 0 ? Math.min(bytes.length, start + compSize) : bytes.length;
    const slice = bytes.subarray(start, end);
    if (method === 0) return new Blob([slice], { type: 'image/png' });
    if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([slice]).stream().pipeThrough(ds);
        return await new Response(stream).blob();
    }
    throw new Error('当前浏览器不支持解压 NovelAI ZIP 响应');
}

/**
 * 从角色卡（主角色）或当前聊天正文（NPC）自动提取外貌/人设描写
 */
export function extractCharacterContext(canonicalNorm, displayName) {
    const ctx = getSTContext();
    const norm = canonicalNorm || normalizeName(displayName);
    const parts = [];

    // 1. 当前会话角色信息（手填补充 > 数据库/记忆表格同步的外貌衣着与身份）最高优先
    const chatInfo = getChatCharacterInfo(norm || displayName);
    if (chatInfo?.manualNote) parts.push(`手填角色信息：\n${chatInfo.manualNote.slice(0, 900)}`);
    if (chatInfo?.syncedText) parts.push(`表格同步资料（${chatInfo.sourceLabel || '记忆表格'}）：\n${chatInfo.syncedText.slice(0, 1000)}`);

    if (ctx && Array.isArray(ctx.characters)) {
        const ch = ctx.characters[ctx.characterId];
        if (ch && normalizeName(ch.name || ctx.name2 || '') === norm) {
            const desc = String(ch.description || ch.data?.description || '').trim();
            const pers = String(ch.personality || ch.data?.personality || '').trim();
            if (desc) parts.push(`角色设定：${desc.slice(0, 1200)}`);
            if (pers) parts.push(`性格外貌补充：${pers.slice(0, 400)}`);
        }
    }

    // 无论主角色还是 NPC，都从当前聊天提取含该角色名的最近描写片段
    const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const targetWords = Array.from(new Set([displayName, norm].filter((w) => w && w.length >= 1)));
    const matched = [];
    for (let i = chatArr.length - 1; i >= 0 && matched.length < 6; i--) {
        const txt = String(chatArr[i]?.mes || '');
        if (!txt) continue;
        if (targetWords.some((w) => txt.includes(w))) {
            matched.unshift(txt.slice(0, 420));
        }
    }
    if (matched.length > 0) parts.push(`对话描写片段：\n${matched.join('\n---\n')}`);
    return parts.join('\n\n').slice(0, 2000) || `角色名：${displayName}（暂无更多外貌描写，请合理发挥）`;
}

/**
 * 调用语言模型编写适配目标生图引擎风格（自然语言 / Danbooru Tag）的头像提示词
 */
export async function buildAvatarPromptWithAI({
    norm = '',
    displayName = '',
    gender = '',
    moodName = '平静自然',
    profileId = '',
    customInfo = '',
    autoReadContext = null,
}) {
    const profile = getImageProfileById(profileId);
    const s = getSettings();
    const shouldAuto = autoReadContext !== null ? autoReadContext : (s.imageAutoReadContext !== false);
    const gVal = gender || resolveGender(norm || displayName, false).gender;
    const gText = gVal === 'female' ? '女性' : (gVal === 'male' ? '男性' : '未知');

    const ctxPieces = [];
    if (customInfo && customInfo.trim()) ctxPieces.push(customInfo.trim());
    if (shouldAuto) ctxPieces.push(extractCharacterContext(norm, displayName));
    const context = ctxPieces.join('\n\n') || `角色名：${displayName}`;

    const promptTaskId = profile.promptStyle === 'tags' ? 'avatarPromptTags' : 'avatarPromptNatural';
    const messages = renderTaskMessages(promptTaskId, {
        name: displayName || norm || '角色',
        gender: gText,
        mood: moodName || '平静自然',
        context: context.slice(0, 2200),
    });

    const out = await requestAiCompletion({
        task: 'avatarPrompt',
        messages,
        temperature: 0.7,
        maxTokens: 320,
        timeoutMs: 30000,
    });
    return String(out || '').replace(/^["'「『`]+|["'」』`]+$/g, '').trim();
}

async function decodeMetheusImageBase64(b64, w = 512, h = 512) {
    const clean = String(b64 || '').includes(',') ? String(b64).split(',')[1] : String(b64 || '');
    const bin = atob(clean);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);

    const isPng = len > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47;
    const isJpg = len > 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF;
    const isWebp = len > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45;
    if (isPng) return new Blob([bytes], { type: 'image/png' });
    if (isJpg) return new Blob([bytes], { type: 'image/jpeg' });
    if (isWebp) return new Blob([bytes], { type: 'image/webp' });

    // Metheus-Qing 原生返回裸 RGB24 (w*h*3) 或 RGBA32 (w*h*4) 像素数组，需经 Canvas 编码为标准图片
    // 注意：不能只按"请求尺寸"判定，手机端实际返回的宽高常与请求值不同（例如请求 512 实返 768），
    // 否则判定失败会把裸像素字节当成 PNG 包装，表现为整张白图。这里改为从数据长度反推真实宽高。
    if (typeof document !== 'undefined' && len > 0) {
        const dims = inferRawPixelSize(len, Number(w) || 0, Number(h) || 0);
        if (dims) {
            const { width, height, channels } = dims;
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            const imgData = ctx.createImageData(width, height);
            const dst = imgData.data;
            if (channels === 3) {
                for (let s = 0, d = 0; s < len; s += 3, d += 4) {
                    dst[d] = bytes[s];
                    dst[d + 1] = bytes[s + 1];
                    dst[d + 2] = bytes[s + 2];
                    dst[d + 3] = 255;
                }
            } else {
                dst.set(bytes.subarray(0, width * height * 4));
            }
            ctx.putImageData(imgData, 0, 0);
            const encoded = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/webp', 0.92));
            if (encoded) return encoded;
        }
    }
    return new Blob([bytes], { type: 'image/png' });
}

/**
 * 从裸像素字节长度推断真实宽高：依次尝试请求尺寸的正方形/长宽比、常见边长，再按平方根反推正方形。
 * @returns {{width:number,height:number,channels:3|4}|null}
 */
function inferRawPixelSize(len, reqW = 0, reqH = 0) {
    if (!len || len < 27) return null;
    const candidates = [];
    if (reqW > 0 && reqH > 0) candidates.push([reqW, reqH]);
    if (reqW > 0) candidates.push([reqW, reqW]);
    if (reqH > 0) candidates.push([reqH, reqH]);
    for (const side of [512, 576, 640, 704, 768, 832, 896, 1024, 1088, 1152, 1216, 1280]) {
        candidates.push([side, side]);
        candidates.push([side, Math.round(side * 1.5)]);
        candidates.push([Math.round(side * 1.5), side]);
    }
    for (const [cw, ch] of candidates) {
        if (len === cw * ch * 3) return { width: cw, height: ch, channels: 3 };
        if (len === cw * ch * 4) return { width: cw, height: ch, channels: 4 };
    }
    for (const channels of [3, 4]) {
        const px = len / channels;
        const side = Math.round(Math.sqrt(px));
        if (side > 0 && side * side === px) return { width: side, height: side, channels };
    }
    return null;
}

async function runMetheusEngine(profile, fullPrompt, negPrompt, onProgress, signal) {
    const url = String(profile.apiUrl || '/_metheus/img/generate').trim();
    const headers = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
    if ((profile.apiKey || '').trim()) headers['X-Metheus-Token'] = profile.apiKey.trim();

    const reqW = Number(profile.width) || 512;
    const reqH = Number(profile.height) || 512;
    const payload = {
        prompt: fullPrompt,
        negative_prompt: negPrompt,
        negative: negPrompt,
        width: reqW,
        height: reqH,
        size: reqW,
        steps: Number(profile.steps) || 20,
        cfg: Number(profile.cfg) || 5,
    };

    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal });
    if (!res.ok) throw new Error(`Metheus 返回 HTTP ${res.status}`);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('image/')) return await res.blob();
    if (ct.includes('application/json')) {
        const j = await res.json();
        const img = j.image || j.base64 || j.images?.[0] || j.data?.[0]?.b64_json;
        if (!img) throw new Error('Metheus JSON 响应中未找到图片');
        return decodeMetheusImageBase64(img, j.width || reqW, j.height || reqH);
    }

    // SSE 流式读取进度与最终图片
    const reader = res.body.getReader();
    const onAbort = () => { try { reader.cancel(); } catch { /* ignore */ } };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const decoder = new TextDecoder('utf-8');
    let buf = '';
    let finalImg = null;
    let imgW = reqW;
    let imgH = reqH;
    try {
        while (true) {
            if (signal?.aborted) { const ab = new Error('已终止'); ab.name = 'AbortError'; throw ab; }
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop() || '';
            for (const ln of lines) {
                if (!ln.startsWith('data:')) continue;
                const raw = ln.slice(5).trim();
                if (!raw || raw === '[DONE]') continue;
                try {
                    const evt = JSON.parse(raw);
                    if (evt.type === 'progress' && typeof onProgress === 'function') {
                        const pct = evt.percent != null ? evt.percent : (evt.progress != null ? evt.progress : (evt.step && (evt.total_steps || evt.total) ? Math.round((evt.step / (evt.total_steps || evt.total)) * 100) : null));
                        onProgress(pct != null ? `生成中 ${pct}%` : '生成中…', pct != null ? Number(pct) : null);
                    }
                    if (evt.type === 'error' || evt.error) throw new Error(evt.error || evt.message || 'Metheus 生成失败');
                    const cand = evt.image || evt.base64 || evt.data || (evt.type === 'done' ? evt.result : null);
                    if (typeof cand === 'string' && cand.length > 200) {
                        finalImg = cand;
                        if (evt.width) imgW = Number(evt.width);
                        if (evt.height) imgH = Number(evt.height);
                    }
                } catch (e) {
                    if (e.message && !e.message.includes('JSON')) throw e;
                }
            }
        }
    } finally {
        if (signal) signal.removeEventListener('abort', onAbort);
    }
    if (signal?.aborted) { const ab = new Error('已终止'); ab.name = 'AbortError'; throw ab; }
    if (!finalImg) throw new Error('Metheus 流结束但未收到图片数据');
    return decodeMetheusImageBase64(finalImg, imgW, imgH);
}

async function runOpenAiImageEngine(profile, fullPrompt, signal) {
    let base = String(profile.apiUrl || '').trim().replace(/\/+$/, '');
    if (!base) throw new Error('请先填写 OpenAI 兼容生图接口地址');
    const url = /\/images\/generations$/i.test(base)
        ? base
        : (/\/v\d+$/i.test(base) ? `${base}/images/generations` : `${base}/v1/images/generations`);
    const headers = { 'Content-Type': 'application/json' };
    if ((profile.apiKey || '').trim()) headers.Authorization = `Bearer ${profile.apiKey.trim()}`;

    const res = await fetch(url, {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({
            model: profile.model || 'gpt-image-1',
            prompt: fullPrompt,
            n: 1,
            size: `${Number(profile.width) || 1024}x${Number(profile.height) || 1024}`,
            response_format: 'b64_json',
        }),
    });
    if (!res.ok) throw new Error(`生图接口返回 HTTP ${res.status}`);
    const j = await res.json();
    const item = j?.data?.[0];
    if (item?.b64_json) return base64ToBlob(item.b64_json);
    if (item?.url) {
        const imgRes = await fetch(item.url, { signal });
        if (!imgRes.ok) throw new Error(`下载图片失败 HTTP ${imgRes.status}`);
        return await imgRes.blob();
    }
    throw new Error('接口未返回图片数据');
}

async function runNaiEngine(profile, fullPrompt, negPrompt, signal) {
    const url = String(profile.apiUrl || '').trim();
    if (!url) throw new Error('请先填写第三方 NovelAI 接口地址');
    const headers = { 'Content-Type': 'application/json' };
    if ((profile.apiKey || '').trim()) {
        const k = profile.apiKey.trim();
        headers.Authorization = k.startsWith('Bearer ') ? k : `Bearer ${k}`;
    }
    const body = {
        input: fullPrompt,
        model: profile.model || 'nai-diffusion-4-curated-preview',
        action: 'generate',
        parameters: {
            width: Number(profile.width) || 832,
            height: Number(profile.height) || 832,
            scale: Number(profile.cfg) || 5.5,
            steps: Number(profile.steps) || 28,
            n_samples: 1,
            negative_prompt: negPrompt,
            ucPreset: 0,
            qualityToggle: true,
        },
    };
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
    if (!res.ok) throw new Error(`NovelAI 接口返回 HTTP ${res.status}`);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('image/')) return await res.blob();
    if (ct.includes('application/json')) {
        const j = await res.json();
        const img = j.image || j.base64 || j.data?.[0]?.b64_json;
        if (img) return base64ToBlob(img);
        if (j.url) return await (await fetch(j.url, { signal })).blob();
        throw new Error('NovelAI JSON 响应中未找到图片');
    }
    const buf = await res.arrayBuffer();
    return await extractFirstImageFromZip(buf);
}

async function imageSourceToBlob(src, signal) {
    const raw = String(src || '').trim();
    if (!raw) throw new Error('生图结果为空');
    if (raw.startsWith('data:image/')) {
        const mimeMatch = raw.match(/^data:(image\/[^;]+);base64,/i);
        return base64ToBlob(raw, mimeMatch ? mimeMatch[1] : 'image/png');
    }
    if (/^(?:https?:|blob:|\/)/i.test(raw)) {
        const r = await fetch(raw, { signal });
        if (!r.ok) throw new Error(`拉取图片失败 HTTP ${r.status}`);
        return await r.blob();
    }
    return base64ToBlob(raw, 'image/png');
}

/**
 * 探测柏宝绘（原版 ST-BaiBai-Image / 魔改柏宝绘）跨插件公共接口状态
 */
export function detectBaibaiStatus() {
    const api = globalThis.STBaiBaiImage;
    if (!api || typeof api.generate !== 'function') {
        return { installed: false, ready: false, label: '未检测到柏宝绘扩展', detail: '需先在酒馆安装并启用 ST-BaiBai-Image' };
    }
    try {
        const st = typeof api.getBackendStatus === 'function' ? api.getBackendStatus() : null;
        if (!st) return { installed: true, ready: true, label: '已检测到柏宝绘', detail: `v${api.pluginVersion || ''}` };
        const info = [st.backend, st.model].filter(Boolean).join(' · ');
        return {
            installed: true,
            ready: Boolean(st.configured),
            label: st.configured ? `已连接 · ${info || '柏宝绘'}` : '柏宝绘未就绪',
            detail: st.configured ? `复用柏宝绘渠道（v${st.pluginVersion || api.pluginVersion || ''}）` : (st.reason || '请先在柏宝绘中配置后端'),
        };
    } catch (err) {
        return { installed: true, ready: false, label: '状态读取失败', detail: err.message };
    }
}

/**
 * 探测智绘姬（st-chatu8）事件总线桥接状态
 */
export function detectZhihuijiStatus() {
    const ctx = getSTContext();
    const extCfg = ctx?.extensionSettings?.['st-chatu8'] || globalThis.extension_settings?.['st-chatu8'] || null;
    const hasListener = Boolean(
        globalThis.showChatuSettingsPanel
        || globalThis.initializeNovelAIListener
        || globalThis.initializeComfyuiListener
        || globalThis.initializeSDListener
        || globalThis.initializeBananaListener
        || globalThis.initializeRunningHubListener
        || globalThis.chatu8LocalVersion,
    );
    if (!hasListener && !extCfg) {
        return { installed: false, ready: false, label: '未检测到智绘姬扩展', detail: '需先在酒馆安装并启用 st-chatu8' };
    }
    const mode = String(extCfg?.mode || '').trim();
    const hasBus = Boolean(ctx?.eventSource && typeof ctx.eventSource.emit === 'function');
    return {
        installed: true,
        ready: hasListener && hasBus,
        label: hasListener && hasBus ? `已连接 · 智绘姬${mode ? `（${mode}）` : ''}` : '智绘姬未就绪',
        detail: hasListener && hasBus ? '通过酒馆事件总线复用智绘姬渠道' : '请确认智绘姬扩展已启用并完成初始化',
    };
}

function makeAbortError() {
    const err = new Error('已终止');
    err.name = 'AbortError';
    return err;
}

async function runBaibaiEngine(profile, fullPrompt, negPrompt, onProgress, signal) {
    if (signal?.aborted) throw makeAbortError();
    const api = globalThis.STBaiBaiImage;
    if (!api || typeof api.generate !== 'function') {
        throw new Error('未检测到柏宝绘扩展（ST-BaiBai-Image），请先在酒馆安装并启用');
    }
    if (typeof api.getBackendStatus === 'function') {
        const st = api.getBackendStatus();
        if (st && !st.configured) {
            throw new Error(st.reason || '请先在柏宝绘扩展内完成生图后端配置');
        }
    }
    const phaseText = {
        queued: '柏宝绘排队中…',
        generating: '柏宝绘生成中…',
        'queued-remote': '远端队列等待中…',
        retrying: '限流退避重试中…',
        saving: '正在整理图片…',
    };
    const w = Number(profile.width) || 832;
    const h = Number(profile.height) || 832;
    const genPromise = api.generate(
        {
            prompt: fullPrompt,
            nl: profile.promptStyle === 'natural' ? fullPrompt : '',
            negative: negPrompt || '',
            size: w > h ? 'landscape' : 'portrait',
            save: Boolean(profile.saveToHostGallery),
        },
        {
            onProgress: (p) => {
                if (signal?.aborted) return;
                if (typeof onProgress === 'function' && p?.phase) {
                    onProgress(phaseText[p.phase] || '柏宝绘生成中…');
                }
            },
        },
    );
    const res = signal
        ? await new Promise((resolve, reject) => {
            const onAbort = () => reject(makeAbortError());
            signal.addEventListener('abort', onAbort, { once: true });
            genPromise.then(
                (v) => { signal.removeEventListener('abort', onAbort); resolve(v); },
                (e) => { signal.removeEventListener('abort', onAbort); reject(e); },
            );
        })
        : await genPromise;
    if (signal?.aborted) throw makeAbortError();
    return await imageSourceToBlob(res?.dataUrl || res?.path || '', signal);
}

async function runZhihuijiEngine(profile, fullPrompt, onProgress, signal) {
    if (signal?.aborted) throw makeAbortError();
    const st = detectZhihuijiStatus();
    if (!st.ready) {
        throw new Error(st.installed ? st.detail : '未检测到智绘姬扩展（st-chatu8），请先在酒馆安装并启用');
    }
    const bus = getSTContext().eventSource;
    const reqId = `stbs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    if (typeof onProgress === 'function') onProgress('已提交至智绘姬队列…');

    return await new Promise((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
            if (typeof bus.removeListener === 'function') bus.removeListener('generate-image-response', onResp);
            else if (typeof bus.off === 'function') bus.off('generate-image-response', onResp);
        };
        const onAbort = () => { cleanup(); reject(makeAbortError()); };
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
        const onResp = async (data) => {
            if (!data || data.id !== reqId) return;
            cleanup();
            if (!data.success) {
                reject(new Error(data.error || '智绘姬生图失败'));
                return;
            }
            try {
                resolve(await imageSourceToBlob(data.imageData || data.image || data.url || '', signal));
            } catch (err) {
                reject(err);
            }
        };
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error('等待智绘姬返回图片超时（180s）'));
        }, 180000);

        bus.on('generate-image-response', onResp);
        bus.emit('generate-image-request', {
            id: reqId,
            prompt: fullPrompt,
            width: Number(profile.width) || 832,
            height: Number(profile.height) || 832,
        });
    });
}

export function composeAvatarImagePrompts({ profileId = '', prompt = '', negativePrompt = '', skipHead = false }) {
    const profile = getImageProfileById(profileId);
    const sep = profile.promptStyle === 'tags' ? ', ' : ' ';
    const fullPrompt = [skipHead ? '' : profile.headPrompt, prompt].map((s) => String(s || '').trim()).filter(Boolean).join(sep);
    const fullNeg = [skipHead ? '' : profile.negativePrompt, negativePrompt].map((s) => String(s || '').trim()).filter(Boolean).join(sep);
    return { profile, fullPrompt, fullNeg };
}

/**
 * 统一调用指定生图引擎生成头像 Blob（自动拼接固定正向头部词 + 固定反向提示词，支持 AbortSignal 真中断）
 */
export async function generateAvatarImage({ profileId = '', prompt = '', negativePrompt = '', skipHead = false, onProgress = null, signal = null }) {
    const { profile, fullPrompt, fullNeg } = composeAvatarImagePrompts({ profileId, prompt, negativePrompt, skipHead });
    if (!fullPrompt) throw new Error('生图提示词不能为空');
    if (signal?.aborted) throw makeAbortError();

    if (typeof onProgress === 'function') onProgress('正在请求生图…');
    if (profile.engine === 'baibai') return await runBaibaiEngine(profile, fullPrompt, fullNeg, onProgress, signal);
    if (profile.engine === 'zhihuiji') return await runZhihuijiEngine(profile, fullPrompt, onProgress, signal);
    if (profile.engine === 'openai') return await runOpenAiImageEngine(profile, fullPrompt, signal);
    if (profile.engine === 'nai') return await runNaiEngine(profile, fullPrompt, fullNeg, signal);
    return await runMetheusEngine(profile, fullPrompt, fullNeg, onProgress, signal);
}
