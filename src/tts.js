/**
 * ST-BubbleSkin · 三引擎语音播报与防叠音队列（Edge-TTS / OpenAI 兼容 / 活写免费站模板 / 浏览器内置兜底）
 * - 支持一男一女最简模式、按角色名稳定哈希分声池、未知性别保底或按名定音
 * - 支持心声轻语/心情微调、同句 LRU 音频缓存、串行播报队列（预留直播弹幕限长排队）
 */

import { hashString, normalizeName } from './utils.js';
import { getSettings } from './settings.js';
import { getProfilesList } from './profiles.js';

function findSpeakerProfile(name) {
    const norm = normalizeName(name);
    if (!norm) return null;
    for (const kind of ['character', 'user']) {
        const list = getProfilesList(kind) || [];
        const hit = list.find((p) => p && p.enabled !== false && (
            normalizeName(p.name) === norm || (p.aliases || []).some((a) => normalizeName(a) === norm)
        ));
        if (hit) return hit;
    }
    return null;
}

export const FEMALE_VOICES = [
    { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓（温润自然）', gender: 'female' },
    { id: 'zh-CN-XiaoyiNeural', label: '晓伊（灵动少女）', gender: 'female' },
    { id: 'zh-CN-XiaohanNeural', label: '晓涵（知性御姐）', gender: 'female' },
    { id: 'zh-CN-XiaoshuangNeural', label: '晓双（清甜柔和）', gender: 'female' },
    { id: 'zh-CN-XiaomoNeural', label: '晓墨（沉静叙事）', gender: 'female' },
];

export const MALE_VOICES = [
    { id: 'zh-CN-YunxiNeural', label: '云希（清爽青年）', gender: 'male' },
    { id: 'zh-CN-YunyangNeural', label: '云扬（磁性稳重）', gender: 'male' },
    { id: 'zh-CN-YunjianNeural', label: '云健（硬朗低沉）', gender: 'male' },
    { id: 'zh-CN-YunxiaNeural', label: '云夏（清朗少年）', gender: 'male' },
];

export const ALL_TTS_VOICES = [...FEMALE_VOICES, ...MALE_VOICES];

const audioCache = new Map(); // cacheKey -> objectUrl
const inflightFetches = new Map(); // cacheKey -> Promise<objectUrl>
const MAX_CACHE = 40;
let httpPoolCursor = 0;
let queue = [];
let playing = false;
let currentAudio = null;
let currentReqId = 0;

export function getTtsConfig() {
    const s = getSettings();
    if (!s.tts || typeof s.tts !== 'object') {
        s.tts = {};
    }
    const t = s.tts;
    if (typeof t.enabled !== 'boolean') t.enabled = true;
    if (typeof t.engine !== 'string') t.engine = 'openai_edge'; // openai_edge | http_template | browser
    if (typeof t.apiUrl !== 'string') t.apiUrl = '/_edgetts/v1/audio/speech';
    if (typeof t.apiKey !== 'string') t.apiKey = '';
    if (typeof t.httpMethod !== 'string') t.httpMethod = 'GET';
    if (typeof t.httpTemplateUrl !== 'string') t.httpTemplateUrl = '';
    if (typeof t.httpTemplateBody !== 'string') t.httpTemplateBody = '{"text":"{{text}}","voice":"{{voice}}","rate":"{{rate}}"}';
    if (typeof t.fallbackToBrowser !== 'boolean') t.fallbackToBrowser = true;
    if (typeof t.voiceMode !== 'string') t.voiceMode = 'simple'; // simple | pool
    if (typeof t.femaleVoice !== 'string') t.femaleVoice = 'zh-CN-XiaoxiaoNeural';
    if (typeof t.maleVoice !== 'string') t.maleVoice = 'zh-CN-YunxiNeural';
    if (typeof t.unknownMode !== 'string') t.unknownMode = 'fallback'; // fallback | hash
    if (typeof t.unknownVoice !== 'string') t.unknownVoice = 'zh-CN-XiaoxiaoNeural';
    if (typeof t.speed !== 'number') t.speed = 1.0;
    if (typeof t.pitch !== 'number') t.pitch = 0;
    if (typeof t.moodModulation !== 'boolean') t.moodModulation = true;
    if (typeof t.autoPlayNewFloor !== 'boolean') t.autoPlayNewFloor = false;
    if (typeof t.readThoughts !== 'boolean') t.readThoughts = false;
    return t;
}

export function resolveVoiceForSpeaker({ name = '', gender = 'unknown', voiceOverride = '' } = {}) {
    if (voiceOverride) return voiceOverride;
    const prof = findSpeakerProfile(name);
    if (prof?.ttsVoice) return prof.ttsVoice;
    const t = getTtsConfig();
    const effGender = (prof?.gender === 'female' || prof?.gender === 'male') ? prof.gender : gender;
    const norm = normalizeName(name) || 'anon';
    if (effGender === 'female') {
        if (t.voiceMode === 'pool') return FEMALE_VOICES[hashString(`tts:f:${norm}`) % FEMALE_VOICES.length].id;
        return t.femaleVoice || FEMALE_VOICES[0].id;
    }
    if (effGender === 'male') {
        if (t.voiceMode === 'pool') return MALE_VOICES[hashString(`tts:m:${norm}`) % MALE_VOICES.length].id;
        return t.maleVoice || MALE_VOICES[0].id;
    }
    if (t.unknownMode === 'hash') {
        return ALL_TTS_VOICES[hashString(`tts:u:${norm}`) % ALL_TTS_VOICES.length].id;
    }
    return t.unknownVoice || t.femaleVoice || FEMALE_VOICES[0].id;
}

function calcProsody({ name = '', isThought = false, moodBucket = '', speedOverride = null, pitchOverride = null } = {}) {
    const t = getTtsConfig();
    const prof = findSpeakerProfile(name);
    const baseSpd = Number.isFinite(Number(speedOverride)) && Number(speedOverride) > 0
        ? Number(speedOverride)
        : (Number.isFinite(Number(prof?.ttsSpeed)) && Number(prof.ttsSpeed) > 0 ? Number(prof.ttsSpeed) : (Number(t.speed) || 1.0));
    const basePitch = Number.isFinite(Number(pitchOverride))
        ? Number(pitchOverride)
        : (Number.isFinite(Number(prof?.ttsPitch)) ? Number(prof.ttsPitch) : (Number(t.pitch) || 0));
    let speed = Math.max(0.6, Math.min(1.6, baseSpd));
    let pitchHz = Math.max(-12, Math.min(12, Math.round(basePitch)));
    let volume = 1.0;
    if (t.moodModulation) {
        if (isThought) { speed *= 0.92; volume = 0.80; }
        if (moodBucket === 'anger-fierce') { speed *= 1.07; pitchHz += 3; }
        else if (moodBucket === 'bright-joy') { speed *= 1.04; pitchHz += 2; }
        else if (moodBucket === 'melancholy-grief' || moodBucket === 'dread-despair') { speed *= 0.90; pitchHz -= 3; }
    }
    pitchHz = Math.max(-15, Math.min(15, pitchHz));
    const pct = Math.max(-40, Math.min(60, Math.round((speed - 1.0) * 100)));
    return { speed: Number(speed.toFixed(2)), rateStr: `${pct >= 0 ? '+' : ''}${pct}%`, pitchStr: `${pitchHz >= 0 ? '+' : ''}${pitchHz}Hz`, volume };
}

function putCache(key, url) {
    if (audioCache.has(key)) audioCache.delete(key);
    audioCache.set(key, url);
    if (audioCache.size > MAX_CACHE) {
        const first = audioCache.keys().next().value;
        const oldUrl = audioCache.get(first);
        audioCache.delete(first);
        if (oldUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
            try { URL.revokeObjectURL(oldUrl); } catch { /* ignore */ }
        }
    }
}

async function fetchOpenAiEdgeAudio(text, voice, prosody) {
    const t = getTtsConfig();
    const url = String(t.apiUrl || '').trim();
    if (!url) throw new Error('未配置 TTS 接口地址');
    const headers = { 'Content-Type': 'application/json' };
    if ((t.apiKey || '').trim()) headers.Authorization = `Bearer ${t.apiKey.trim()}`;
    const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: 'tts-1', input: text, voice, speed: prosody.speed, rate: prosody.rateStr, pitch: prosody.pitchStr }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (!blob || blob.size < 200) throw new Error('音频数据为空');
    return URL.createObjectURL(blob);
}

async function fetchHttpTemplateAudio(text, voice, prosody) {
    const t = getTtsConfig();
    const urls = String(t.httpTemplateUrl || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (urls.length === 0) throw new Error('未配置自定义免费站地址');
    const fill = (tpl, encode = false) => String(tpl || '')
        .replace(/\{\{text\}\}/g, encode ? encodeURIComponent(text) : text)
        .replace(/\{\{voice\}\}/g, encode ? encodeURIComponent(voice) : voice)
        .replace(/\{\{rate\}\}/g, encode ? encodeURIComponent(prosody.rateStr) : prosody.rateStr)
        .replace(/\{\{pitch\}\}/g, encode ? encodeURIComponent(prosody.pitchStr) : prosody.pitchStr);
    const method = (t.httpMethod || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
    const startIdx = httpPoolCursor % urls.length;
    httpPoolCursor = (httpPoolCursor + 1) % urls.length;
    let lastErr = new Error('无可用节点');
    for (let i = 0; i < urls.length; i++) {
        const tplUrl = urls[(startIdx + i) % urls.length];
        try {
            const url = fill(tplUrl, true);
            const opts = { method };
            if (method === 'POST') {
                opts.headers = { 'Content-Type': 'application/json' };
                opts.body = fill(t.httpTemplateBody, false);
            }
            const res = await fetch(url, opts);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            if (!blob || blob.size < 200) throw new Error('音频数据为空');
            return URL.createObjectURL(blob);
        } catch (err) {
            lastErr = err;
        }
    }
    throw lastErr;
}

function getOrFetchAudio(item) {
    const cleanText = String(item.text || '').replace(/\s+/g, ' ').trim().slice(0, 800);
    if (!cleanText) return Promise.resolve('');
    const t = getTtsConfig();
    if (t.engine === 'browser') return Promise.resolve('');
    const voice = resolveVoiceForSpeaker(item);
    const prosody = calcProsody(item);
    const cacheKey = `${t.engine}|${t.apiUrl}|${t.httpTemplateUrl}|${voice}|${prosody.rateStr}|${prosody.pitchStr}|${cleanText}`;
    if (audioCache.has(cacheKey)) return Promise.resolve(audioCache.get(cacheKey));
    if (inflightFetches.has(cacheKey)) return inflightFetches.get(cacheKey);
    const task = (t.engine === 'http_template'
        ? fetchHttpTemplateAudio(cleanText, voice, prosody)
        : fetchOpenAiEdgeAudio(cleanText, voice, prosody)
    ).then((url) => {
        putCache(cacheKey, url);
        inflightFetches.delete(cacheKey);
        return url;
    }).catch((err) => {
        inflightFetches.delete(cacheKey);
        throw err;
    });
    inflightFetches.set(cacheKey, task);
    return task;
}

function playBrowserSpeech(text, voiceId, gender, prosody) {
    return new Promise((resolve, reject) => {
        if (typeof window === 'undefined' || !window.speechSynthesis) {
            reject(new Error('当前浏览器不支持内置语音'));
            return;
        }
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'zh-CN';
        u.rate = prosody.speed;
        u.volume = prosody.volume;
        const voices = window.speechSynthesis.getVoices?.() || [];
        const zh = voices.filter((v) => /zh/i.test(v.lang));
        const hintName = (voiceId.match(/zh-CN-([A-Za-z]+)Neural/)?.[1] || '').toLowerCase();
        const picked = zh.find((v) => hintName && v.name.toLowerCase().includes(hintName))
            || zh.find((v) => /online.*natural/i.test(v.name) && (gender === 'male' ? /yun/i.test(v.name) : /xiao/i.test(v.name)))
            || zh.find((v) => gender === 'male' ? /(yun|male|kangkang|男)/i.test(v.name) : /(xiao|female|yaoyao|huihui|女)/i.test(v.name))
            || zh[0];
        if (picked) u.voice = picked;
        u.onend = () => resolve();
        u.onerror = (ev) => reject(new Error(`浏览器语音失败(${ev?.error || '无语音包'})`));
        window.speechSynthesis.speak(u);
    });
}

async function playAudioUrl(url, volume, reqId) {
    return new Promise((resolve, reject) => {
        const audio = new Audio(url);
        audio.volume = volume;
        currentAudio = audio;
        audio.onended = () => { if (currentAudio === audio) currentAudio = null; resolve(); };
        audio.onerror = () => { if (currentAudio === audio) currentAudio = null; reject(new Error('音频解码失败')); };
        audio.play().catch((err) => {
            if (currentAudio === audio) currentAudio = null;
            if (reqId !== currentReqId) resolve(); else reject(err);
        });
    });
}

export function getLifeLinkTtsBridge() {
    if (typeof window !== 'undefined' && window.STLifeLinkBridge?.ready && window.STLifeLinkBridge?.tts) {
        return window.STLifeLinkBridge.tts;
    }
    if (typeof globalThis !== 'undefined' && globalThis.STLifeLinkBridge?.ready && globalThis.STLifeLinkBridge?.tts) {
        return globalThis.STLifeLinkBridge.tts;
    }
    return null;
}

export function isSelfTtsReady() {
    const t = getTtsConfig();
    if (!t.enabled) return false;
    if (t.engine === 'browser') return true;
    if (t.engine === 'http_template') return Boolean(String(t.httpTemplateUrl || '').trim());
    return Boolean(String(t.apiUrl || '').trim());
}

export function getEffectiveTtsChannel() {
    const t = getTtsConfig();
    const ll = getLifeLinkTtsBridge();
    const llReady = Boolean(ll && typeof ll.isConfigured === 'function' && ll.isConfigured());
    if (isSelfTtsReady()) {
        const engName = t.engine === 'browser' ? '浏览器语音' : (t.engine === 'http_template' ? '自定义站点' : 'Edge / OpenAI');
        return { source: 'self', label: `BubbleSkin · ${engName}${llReady ? '（失败自动借道 LifeLink）' : ''}` };
    }
    if (llReady) return { source: 'lifelink', label: '自动借用 LifeLink 语音' };
    return { source: 'none', label: t.fallbackToBrowser ? '浏览器语音兜底' : '未配置语音通道' };
}

function speakViaLifeLinkFallback(item, cleanText, reqId) {
    return new Promise((resolve, reject) => {
        if (reqId !== currentReqId) { resolve(); return; }
        const ll = getLifeLinkTtsBridge();
        if (!ll || typeof ll.speak !== 'function' || !ll.isConfigured?.()) {
            reject(new Error('LifeLink 语音未配置'));
            return;
        }
        ll.speak({
            name: item.name || '',
            gender: item.gender || 'unknown',
            text: cleanText,
            skipStartHook: true,
            onEnd: () => resolve(),
            onError: (err) => {
                if (reqId !== currentReqId) { resolve(); return; }
                reject(err || new Error('LifeLink 语音播报失败'));
            },
        });
    });
}

async function executeOne(item, reqId) {
    const cleanText = String(item.text || '').replace(/\s+/g, ' ').trim().slice(0, 800);
    if (!cleanText) return;
    const t = getTtsConfig();
    const voice = resolveVoiceForSpeaker(item);
    const prosody = calcProsody(item);
    const ll = getLifeLinkTtsBridge();
    const llReady = Boolean(ll && ll.isConfigured?.());

    // 互斥防叠音：开播前先停掉 LifeLink 本地正在播的语音
    try { ll?.stop?.(); } catch { /* ignore */ }

    if (typeof item.onStart === 'function') item.onStart();
    try {
        // 若 BubbleSkin 自身未配好远程地址，但 LifeLink 已配好，则直接借道 LifeLink 播放
        if (!isSelfTtsReady() && llReady) {
            await speakViaLifeLinkFallback(item, cleanText, reqId);
            return;
        }
        if (t.engine === 'browser') {
            await playBrowserSpeech(cleanText, voice, item.gender, prosody);
            return;
        }
        const url = await getOrFetchAudio(item);
        if (reqId !== currentReqId || !url) return;
        // 播本句时后台并发预取下一句，实现连播 0 间隔无缝衔接
        if (queue.length > 0) getOrFetchAudio(queue[0]).catch(() => {});
        await playAudioUrl(url, prosody.volume, reqId);
    } catch (err) {
        if (reqId !== currentReqId) return;
        // BubbleSkin 通道失败时优先无缝借道 LifeLink 独立语音，其次才降级浏览器语音
        if (llReady) {
            try {
                await speakViaLifeLinkFallback(item, cleanText, reqId);
                return;
            } catch { /* fall through */ }
        }
        if (t.fallbackToBrowser) {
            try {
                await playBrowserSpeech(cleanText, voice, item.gender, prosody);
            } catch {
                if (typeof item.onError === 'function') item.onError(err);
            }
        } else if (typeof item.onError === 'function') {
            item.onError(err);
        }
    } finally {
        if (typeof item.onEnd === 'function') item.onEnd();
    }
}

async function drainQueue() {
    if (playing) return;
    playing = true;
    const reqId = currentReqId;
    try {
        while (queue.length > 0 && reqId === currentReqId) {
            const next = queue.shift();
            await executeOne(next, reqId);
        }
    } finally {
        if (reqId === currentReqId) playing = false;
    }
}

export function stopLocalTtsOnly() {
    currentReqId++;
    queue = [];
    playing = false;
    if (currentAudio) {
        try { currentAudio.pause(); currentAudio.src = ''; } catch { /* ignore */ }
        currentAudio = null;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
        try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
}

export function stopSpeak() {
    stopLocalTtsOnly();
    try { getLifeLinkTtsBridge()?.stop?.(); } catch { /* ignore */ }
}

export function speakNow(item) {
    stopSpeak();
    queue.push(item);
    drainQueue();
}

export function enqueueSpeak(item, { maxQueue = 6 } = {}) {
    if (queue.length >= maxQueue) queue.shift();
    queue.push(item);
    drainQueue();
}
