/**
 * ST-BubbleSkin · 跨插件标准联动桥接层（window.STBubbleSkinBridge）
 * 供 ST-LifeLink 等生态扩展只读/协作调用：
 * - 共享角色/用户档案、10 套情绪头像与 IndexedDB 头像解码（表情包与头像无缝复用）
 * - 共享角色气泡色卡与样式 Token（微信/QQ 聊天一键套用美化气泡）
 * - 共享 AI 多模型池与多引擎生图通道（零重复配置 API Key）
 * - 支持外部扩展将正文提炼的角色外貌/性格/身份反向回写至当前会话角色信息（绝不覆盖手填内容）
 */

import { getAvatarGlyph, normalizeName, detectHostThemeMode, sampleHostChatSurface } from './utils.js';
import { getSettings, saveSettings, getSTContext } from './settings.js';
import { getProfilesList, resolveProfileForBubble } from './profiles.js';
import { getMoodBuckets, resolveMoodBucket, resolveCharacterVisual } from './palettes.js';
import { resolveStyleShape } from './style-shapes.js';
import { getAiProfiles, requestAiCompletion } from './ai-client.js';
import { recordAiCall, listAiCalls, clearAiCalls } from './ai-call-log.js';
import { getImageProfiles } from './image-profiles.js';
import { generateAvatarImage } from './image-gen.js';
import { isIdbRef, resolveIdbAvatarUrl, listAllStoredAvatars } from './avatar-store.js';
import { getChatCharacterInfo, getActiveChatIdStrict } from './external-memory.js';
import { resolveGender, setSessionGender, getCurrentChatKey } from './gender.js';
import { resolveAvatarImageUrl } from './aliases.js';
import { getTtsConfig, isSelfTtsReady, getEffectiveTtsChannel, ALL_TTS_VOICES, resolveVoiceForSpeaker, speakNow, enqueueSpeak, stopSpeak, stopLocalTtsOnly } from './tts.js';
import { compileEcologyStyleCss } from './styles.js';

const BRIDGE_VERSION = '2.31.1';
const BRIDGE_CAPABILITIES = Object.freeze(['profiles', 'avatars', 'moods', 'ai', 'image', 'tts', 'theme', 'events']);
const listeners = new Set();

export function emitBridgeEvent(type, payload = {}) {
    for (const fn of Array.from(listeners)) {
        try { fn({ type, payload, at: Date.now() }); } catch { /* ignore */ }
    }
}

function getEffectiveChatKey() {
    const strict = getActiveChatIdStrict();
    if (strict) return strict;
    const fb = getCurrentChatKey();
    return (fb && fb !== 'default' && fb !== '__default_chat__') ? fb : '';
}

function serializeProfile(p, kind = 'character') {
    if (!p) return null;
    const norm = normalizeName(p.name);
    const info = getChatCharacterInfo(norm);
    const resolvedAv = resolveAvatarImageUrl(norm, p.name, '', { profileOverride: p, isUser: kind === 'user' }) || p.avatarUrl || '';
    const s = getSettings();
    const effMode = (s.themeMode === 'light' || s.themeMode === 'dark') ? s.themeMode : detectHostThemeMode();
    const { palette } = resolveCharacterVisual({ rawName: norm || p.name, isUnknown: !norm, profileOverride: p });
    const palCols = palette ? (effMode === 'light' ? palette.light : palette.dark) : null;
    return {
        id: p.id,
        kind,
        name: p.name,
        norm,
        enabled: p.enabled !== false,
        isGlobal: Boolean(p.isGlobal),
        aliases: Array.isArray(p.aliases) ? [...p.aliases] : [],
        gender: p.gender || resolveGender(p.name, false, p).gender || 'unknown',
        avatarUrl: resolvedAv,
        avatarGlyph: getAvatarGlyph(p.name),
        avatarBg: palCols?.avatarBg || '',
        avatarText: palCols?.avatarText || '',
        moodAvatars: p.moodAvatars && typeof p.moodAvatars === 'object' ? { ...p.moodAvatars } : {},
        paletteId: p.paletteId || '',
        styleId: p.styleId || '',
        ttsVoice: p.ttsVoice || '',
        ttsSpeed: Number.isFinite(Number(p.ttsSpeed)) ? Number(p.ttsSpeed) : null,
        ttsPitch: Number.isFinite(Number(p.ttsPitch)) ? Number(p.ttsPitch) : null,
        manualNote: info?.manualNote || '',
        syncedText: info?.syncedText || '',
        sourceLabel: info?.sourceLabel || '',
    };
}

function listAllKnownCharacters() {
    const out = [];
    const seen = new Set();
    const chatKey = getEffectiveChatKey();
    for (const p of getProfilesList('character')) {
        if (!p) continue;
        // 严格按会话隔离：仅同步全局角色、无归属旧角色、或当前会话角色，不把别的会话私有角色串过来
        if (chatKey && !p.isGlobal && p.chatKey && p.chatKey !== chatKey) continue;
        const ser = serializeProfile(p, 'character');
        if (ser && !seen.has(ser.norm)) { seen.add(ser.norm); out.push(ser); }
    }
    const s = getSettings();
    const chatMap = (chatKey && s.chatCharacterInfo?.[chatKey]) ? s.chatCharacterInfo[chatKey] : {};
    for (const [norm, info] of Object.entries(chatMap)) {
        if (!norm || seen.has(norm)) continue;
        const name = String(info?.displayName || norm).trim();
        const ser = serializeProfile({ id: `chat_${norm}`, name, enabled: true }, 'character');
        if (ser) { seen.add(norm); out.push(ser); }
    }
    if (typeof document !== 'undefined') {
        document.querySelectorAll('#chat .stbs-bubble:not(.stbs-user) .stbs-name').forEach((el) => {
            const name = String(el.textContent || '').trim();
            const n = normalizeName(name);
            if (!n || seen.has(n)) return;
            const ser = serializeProfile({ id: `dom_${n}`, name, enabled: true }, 'character');
            if (ser) { seen.add(n); out.push(ser); }
        });
    }
    const ctx = getSTContext();
    const activeChar = ctx?.characters?.[ctx?.characterId];
    if (activeChar?.name) {
        const n = normalizeName(activeChar.name);
        if (n && !seen.has(n)) {
            const ser = serializeProfile({ id: `st_${n}`, name: activeChar.name, enabled: true }, 'character');
            if (ser) { seen.add(n); out.push(ser); }
        }
    }
    return out;
}

function findProfile(nameOrId, kind = 'character') {
    const list = getProfilesList(kind);
    const raw = String(nameOrId || '').trim();
    if (!raw) return null;
    const byId = list.find((p) => p && p.id === raw);
    if (byId) return byId;
    const norm = normalizeName(raw);
    return list.find((p) => p && (normalizeName(p.name) === norm || (p.aliases || []).some((a) => normalizeName(a) === norm))) || null;
}

/**
 * 反向回写当前会话角色信息（来自 ST-LifeLink 等扩展的增量人物档案），不覆盖手填 manualNote
 */
function upsertChatCharacterInfo(name, patch = {}, { source = 'ST-LifeLink' } = {}) {
    const norm = normalizeName(name);
    const chatKey = getEffectiveChatKey();
    if (!norm || !chatKey || !patch || typeof patch !== 'object') return false;
    const s = getSettings();
    if (!s.chatCharacterInfo) s.chatCharacterInfo = {};
    if (!s.chatCharacterInfo[chatKey]) s.chatCharacterInfo[chatKey] = {};
    const cur = s.chatCharacterInfo[chatKey][norm] || {};
    const lines = [];
    if (patch.identity) lines.push(`身份：${patch.identity}`);
    if (patch.appearance) lines.push(`外貌：${patch.appearance}`);
    if (patch.outfit) lines.push(`衣着：${patch.outfit}`);
    if (patch.personality) lines.push(`性格：${patch.personality}`);
    if (patch.relationship) lines.push(`关系：${patch.relationship}`);
    if (patch.extra) lines.push(`备注：${patch.extra}`);
    const incomingText = String(patch.summaryText || lines.join('\n')).trim();
    if (incomingText) {
        cur.syncedText = incomingText.slice(0, 35000);
        cur.sourceLabel = String(source || 'ST-LifeLink');
    }
    if (patch.gender === 'male' || patch.gender === 'female') {
        setSessionGender(norm, patch.gender, false);
    }
    cur.updatedAt = Date.now();
    s.chatCharacterInfo[chatKey][norm] = cur;
    saveSettings();
    emitBridgeEvent('character_info_updated', { norm, name, source });
    return true;
}

function getCharacterAvatars(nameOrId, kind = 'character') {
    const p = findProfile(nameOrId, kind) || (kind === 'character' ? findProfile(nameOrId, 'user') : null);
    const buckets = getMoodBuckets();
    const byId = new Map(buckets.map((b) => [b.id, b]));
    const moodItems = [];
    if (p?.moodAvatars && typeof p.moodAvatars === 'object') {
        for (const [bid, ref] of Object.entries(p.moodAvatars)) {
            if (!ref) continue;
            const b = byId.get(bid);
            moodItems.push({ bucketId: bid, moodName: b?.name || bid, ref });
        }
    }
    const resolvedMain = resolveAvatarImageUrl(normalizeName(p?.name || nameOrId), p?.name || nameOrId, '', { profileOverride: p, isUser: kind === 'user' }) || p?.avatarUrl || '';
    return {
        profileId: p?.id || '',
        name: p?.name || String(nameOrId || ''),
        mainRef: resolvedMain,
        avatarGlyph: getAvatarGlyph(p?.name || nameOrId),
        moodAvatars: moodItems,
    };
}

function resolveBubbleStyleTokens(name, { isUser = false, themeMode = '' } = {}) {
    const s = getSettings();
    const effMode = (themeMode === 'light' || themeMode === 'dark')
        ? themeMode
        : ((s.themeMode === 'light' || s.themeMode === 'dark') ? s.themeMode : detectHostThemeMode());
    const norm = normalizeName(name);
    const prof = isUser ? findProfile(name, 'user') : (resolveProfileForBubble({ rawName: name, canonicalNorm: norm })?.profile || findProfile(name, 'character'));
    const { palette, style } = resolveCharacterVisual({ rawName: norm || name, isUnknown: !norm, profileOverride: prof });
    const modeColors = palette ? (effMode === 'light' ? palette.light : palette.dark) : null;
    // 自定义样式（AI 生成 / 导入）：无结构化形状参数，不下发 shape 伪装内置预设，
    // 改走作用域化 CSS（compileEcologyStyleCss）让扩展端按 class 完整呈现
    const isCustomStyle = Boolean(style?.isCustom);
    return {
        themeMode: effMode,
        styleId: style?.id || 'pill',
        styleName: style?.name || '圆润泡泡',
        paletteId: palette?.id || '',
        paletteName: palette?.name || '',
        colors: modeColors ? { ...modeColors } : null,
        shape: isCustomStyle ? null : resolveStyleShape(style?.id || 'pill', false),
        customCss: isCustomStyle ? { styleId: style?.id, css: compileEcologyStyleCss(style?.id) } : null,
        avatarRef: resolveAvatarImageUrl(norm || name, name, '', { profileOverride: prof }) || prof?.avatarUrl || '',
    };
}

export function createBubbleSkinBridge() {
    return Object.freeze({
        version: BRIDGE_VERSION,
        capabilities: BRIDGE_CAPABILITIES,
        ready: true,
        listCharacters: () => listAllKnownCharacters(),
        listUsers: () => getProfilesList('user').map((p) => serializeProfile(p, 'user')).filter(Boolean),
        getProfile: (nameOrId, kind = 'character') => serializeProfile(findProfile(nameOrId, kind), kind),
        getCharacterAvatars,
        resolveAvatarUrl: (ref, onLoaded) => {
            if (!ref) return '';
            if (isIdbRef(ref)) return resolveIdbAvatarUrl(ref, onLoaded);
            return ref;
        },
        /** 只读列举图库条目（仅传 ref，不复制 blob），供朋友圈 / QQ 空间选图复用 */
        listGalleryItems: async () => {
            try {
                const all = await listAllStoredAvatars();
                return all.slice(0, 80).map((x) => ({
                    id: x.key, ref: x.ref, label: x.key, size: x.size || 0, type: x.type || 'image/webp', cloudOnly: Boolean(x.cloudOnly),
                }));
            } catch { return []; }
        },
        openWorkbench: (appId) => { import('./ui-workbench-shell.js').then((m) => m.openWorkbench(appId ? { appId } : {})).catch(() => {}); },
        recordLinkAiCall: (entry) => recordAiCall({ ...(entry || {}), source: 'LifeLink' }),
        listAiCalls: (opts) => listAiCalls(opts || {}),
        clearAiCalls: () => clearAiCalls(),
        isIdbRef,
        getMoodBuckets: () => getMoodBuckets().map((b) => ({ id: b.id, name: b.name, accentHex: b.accentHex, keywords: [...(b.keywords || [])] })),
        resolveMoodBucket: (word) => resolveMoodBucket(word),
        resolveBubbleStyleTokens,
        getCharacterInfo: (name) => getChatCharacterInfo(name),
        upsertChatCharacterInfo,
        listAiProfiles: () => getAiProfiles().map((p) => ({ id: p.id, name: p.name, provider: p.provider, model: p.model || '' })),
        callAi: (opts) => requestAiCompletion(opts || {}),
        listImageProfiles: () => getImageProfiles().map((p) => ({ id: p.id, name: p.name, engine: p.engine, promptStyle: p.promptStyle })),
        generateImage: (opts) => generateAvatarImage(opts || {}),
        tts: Object.freeze({
            isEnabled: () => Boolean(getTtsConfig().enabled),
            isReady: () => isSelfTtsReady(),
            getChannelSummary: () => getEffectiveTtsChannel(),
            listVoices: () => ALL_TTS_VOICES.map((v) => ({ ...v })),
            resolveVoice: (opts) => resolveVoiceForSpeaker(opts || {}),
            speak: (item) => speakNow(item || {}),
            enqueue: (item, opts) => enqueueSpeak(item || {}, opts || {}),
            stop: () => stopSpeak(),
            stopLocalOnly: () => stopLocalTtsOnly(),
        }),
        getThemeState: () => {
            const s = getSettings();
            const themeMode = s.themeMode || 'auto';
            const effMode = (themeMode === 'light' || themeMode === 'dark') ? themeMode : detectHostThemeMode();
            return { themeMode, effMode, panelSkinMode: s.panelSkinMode || 'host', hostSurface: sampleHostChatSurface() };
        },
        subscribe: (fn) => {
            if (typeof fn !== 'function') return () => {};
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
    });
}

export function getLifeLinkBridge() {
    if (typeof window === 'undefined') return null;
    const b = window.STLifeLinkBridge;
    return b && b.ready && b.capabilities?.includes?.('linkConfig') ? b : null;
}

export function installBubbleSkinBridge() {
    if (typeof window === 'undefined') return null;
    const bridge = createBubbleSkinBridge();
    window.STBubbleSkinBridge = bridge;
    if (!window.__stbsInternalBridgeBound && typeof window.addEventListener === 'function') {
        window.__stbsInternalBridgeBound = true;
        window.addEventListener('stbs:internal-bridge', (ev) => {
            const d = ev?.detail || {};
            if (d.type) emitBridgeEvent(d.type, d.payload || {});
        });
    }
    try { window.dispatchEvent(new CustomEvent('stbs:bridge-ready', { detail: { version: BRIDGE_VERSION } })); } catch { /* ignore */ }
    return bridge;
}
