/**
 * ST-BubbleSkin · SillyTavern / Luker UI Extension 主入口
 *
 * 特性：
 * - 零构建原生 ES Module，直接通过 GitHub URL 安装到 SillyTavern / Luker
 * - 不劫持原生 Markdown 渲染，不修改原始消息文本，与生图脚本 100% 共存
 * - 流式渲染节流 + 整楼定稿 + 主题自适应实时更新
 */

import { detectHostThemeMode, isUnknownName, normalizeName } from './src/utils.js';
import { getSettings, getSTContext } from './src/settings.js';
import { loadDefaultPalettePack, resolveCharacterVisual, resolveMoodBucket, getEffectiveMoodShape } from './src/palettes.js';
import { resolveGender } from './src/gender.js';
import { resolveCanonicalName, resolveAvatarImageUrl } from './src/aliases.js';
import { resolveProfileForBubble } from './src/profiles.js';
import { initExternalMemoryBridge, scheduleAutoMemorySync } from './src/external-memory.js';
import { autoSyncSessionCharacters } from './src/session-char-sync.js';
import { isIdbRef, resolveIdbAvatarUrl } from './src/avatar-store.js';
import { resolveMoodIcon, createMoodIconElement } from './src/mood-icons.js';
import { injectCustomStylesCss } from './src/styles.js';
import { syncMotionRootClasses, resolveBubbleMotion } from './src/motion.js';
import { createAlignTracker, resetSessionSpeakerSides } from './src/layout.js';
import { renderMessageElement } from './src/parser.js';
import { initUI, syncUITheme } from './src/ui.js';
import { setHostStreaming } from './src/ui-wallpaper-preview.js';
import { installBubbleSkinBridge, emitBridgeEvent } from './src/bridge.js';
import { getTtsConfig, speakNow, enqueueSpeak, stopSpeak } from './src/tts.js';
import { mountCommandPalette } from './src/ui-command-palette.js';

const MODULE_TAG = '[ST-BubbleSkin]';
const ASSET_VERSION = '2.33.16';
let hostThemeObserver = null;
let hostMediaQuery = null;
let hostMediaListener = null;
let ttsClickHandler = null;

function syncDisplayRootClasses() {
    const s = getSettings();
    const html = document.documentElement;
    html.classList.remove(
        'stbs-dens-compact', 'stbs-dens-relaxed',
        'stbs-narr-line', 'stbs-narr-paper',
        'stbs-mdisp-badge', 'stbs-mdisp-icon',
    );
    if (s.density === 'compact') html.classList.add('stbs-dens-compact');
    else if (s.density === 'relaxed') html.classList.add('stbs-dens-relaxed');
    html.classList.toggle('stbs-hide-avatar', s.showAvatar === false);
    html.classList.toggle('stbs-hide-heart', s.showGenderBadge === false);
    html.classList.toggle('stbs-hide-mood', s.showMoodBadge === false);
    if (s.moodDisplayMode === 'badge') html.classList.add('stbs-mdisp-badge');
    else if (s.moodDisplayMode === 'icon') html.classList.add('stbs-mdisp-icon');
    if (s.narrationStyle === 'line') html.classList.add('stbs-narr-line');
    else if (s.narrationStyle === 'paper') html.classList.add('stbs-narr-paper');

    // 正文字号（跟随酒馆 / 自定义 px）与气泡横向最大宽度（40%–100%）
    if (s.customFontSizeEnabled) {
        const fs = Math.max(11, Math.min(24, Number(s.customFontSize) || 15));
        html.style.setProperty('--stbs-font-size', `${fs}px`);
    } else {
        html.style.removeProperty('--stbs-font-size');
    }
    const mw = Math.max(40, Math.min(100, Math.round(Number(s.bubbleMaxWidth) || 100)));
    if (mw < 100) html.style.setProperty('--stbs-max-width', `${mw}%`);
    else html.style.removeProperty('--stbs-max-width');
}

function syncSingleFloorAlignments(mesEl) {
    if (!mesEl) return;
    const bubbles = mesEl.querySelectorAll('.stbs-bubble');
    if (bubbles.length === 0) return;
    let initialSpeaker = '';
    let initialSide = 'left';
    let prevMes = mesEl.previousElementSibling;
    while (prevMes) {
        const prevBbls = prevMes.querySelectorAll?.('.stbs-bubble');
        if (prevBbls && prevBbls.length > 0) {
            const tail = prevBbls[prevBbls.length - 1];
            initialSpeaker = tail.dataset.stbsNorm || normalizeName(tail.dataset.stbsName || '');
            initialSide = tail.classList.contains('stbs-align-right') ? 'right' : 'left';
            break;
        }
        prevMes = prevMes.previousElementSibling;
    }
    const tracker = createAlignTracker({ isPreview: false, initialSpeaker, initialSide });
    let unknownCounter = 0;
    bubbles.forEach((bbl) => {
        const displayName = bbl.dataset.stbsName || '';
        const unknown = isUnknownName(displayName);
        const uIdx = unknown ? unknownCounter++ : 0;
        const canonical = bbl.dataset.stbsNorm || (unknown ? '' : (resolveCanonicalName(displayName) || normalizeName(displayName)));
        const profRes = resolveProfileForBubble({ rawName: displayName, canonicalNorm: canonical, pinnedProfileId: bbl.dataset.stbsProfileId || '' });
        const right = tracker.next({
            canonicalNorm: canonical,
            rawName: displayName,
            unknown,
            unknownIndex: uIdx,
            profileOverride: profRes.profile,
            isUser: profRes.isUser,
        });
        bbl.classList.toggle('stbs-align-right', right);
    });
}

/**
 * 统一校准当前聊天全部楼层的气泡左右站位（支持全部居左 / 交替左右 / 按人定边 + 自己永远靠右 + 单人锁边）
 */
function syncChatBubbleAlignments() {
    resetSessionSpeakerSides();
    const tracker = createAlignTracker({ isPreview: false });
    let unknownCounter = 0;
    document.querySelectorAll('#chat .mes .stbs-bubble').forEach((bbl) => {
        const displayName = bbl.dataset.stbsName || '';
        const unknown = isUnknownName(displayName);
        const uIdx = unknown ? unknownCounter++ : 0;
        const canonical = bbl.dataset.stbsNorm || (unknown ? '' : (resolveCanonicalName(displayName) || normalizeName(displayName)));
        const profRes = resolveProfileForBubble({ rawName: displayName, canonicalNorm: canonical, pinnedProfileId: bbl.dataset.stbsProfileId || '' });
        const right = tracker.next({
            canonicalNorm: canonical,
            rawName: displayName,
            unknown,
            unknownIndex: uIdx,
            profileOverride: profRes.profile,
            isUser: profRes.isUser,
        });
        bbl.classList.toggle('stbs-align-right', right);
    });
}

/**
 * 强制加载带版本号的 style.css，彻底绕过 Safari / 浏览器对无 query 样式表的陈旧缓存
 */
function ensureFreshStylesheet() {
    try {
        const versionedHref = new URL(`./style.css?v=${ASSET_VERSION}`, import.meta.url).href;
        const links = Array.from(document.querySelectorAll('link[rel="stylesheet"]'));
        let matched = false;
        for (const link of links) {
            const href = link.getAttribute('href') || '';
            if (/ST-BubbleSkin\/style\.css(?:\?|$)/i.test(href)) {
                if (!href.includes(`v=${ASSET_VERSION}`)) {
                    link.href = versionedHref;
                }
                matched = true;
            }
        }
        if (!matched && !document.getElementById('stbs-versioned-css')) {
            const link = document.createElement('link');
            link.id = 'stbs-versioned-css';
            link.rel = 'stylesheet';
            link.href = versionedHref;
            document.head.appendChild(link);
        }
    } catch { /* ignore */ }
}

let streamTimer = null;
let isInitialized = false;
let viewportObserver = null;
const pendingMesRenderTimers = new Map();
const mesRenderRateState = new Map(); // mesKey -> { winStart, count, cooldownUntil }

function canRenderMessageNow(mesKey) {
    const now = Date.now();
    let st = mesRenderRateState.get(mesKey);
    if (!st) { st = { winStart: now, count: 0, cooldownUntil: 0 }; mesRenderRateState.set(mesKey, st); }
    if (now < st.cooldownUntil) return false;
    if (now - st.winStart > 1000) { st.winStart = now; st.count = 0; }
    st.count += 1;
    // 防第三方扩展/MVU 事件风暴死循环熔断：1 秒内超过 8 次强制进入 900ms 冷却
    if (st.count > 8) {
        st.cooldownUntil = now + 900;
        return false;
    }
    return true;
}

/**
 * 离屏楼层动效自动挂起观察器（离开可视区暂停 GPU 动画，滚回立即恢复）
 */
function ensureViewportObserver() {
    if (viewportObserver || typeof IntersectionObserver === 'undefined') return viewportObserver;
    viewportObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            entry.target.classList.toggle('stbs-offscreen', !entry.isIntersecting);
        }
    }, { rootMargin: '140px 0px' });
    return viewportObserver;
}

function observeMessageFloor(mesEl) {
    if (!mesEl || mesEl.dataset.stbsObserved === '1') return;
    const obs = ensureViewportObserver();
    if (!obs) return;
    mesEl.dataset.stbsObserved = '1';
    obs.observe(mesEl);
}

/**
 * 计算单楼层渲染级别：full（完整） | lite（轻渲染） | skip（不渲染）
 */
function getFloorRenderTier(indexFromEnd, settings) {
    const limit = Number(settings.renderLimit);
    if (!Number.isFinite(limit) || limit <= 0) return 'full';
    if (indexFromEnd < limit) return 'full';
    return settings.olderFloorMode === 'none' ? 'skip' : 'lite';
}

function applyFloorTierClasses(mesText, tier) {
    if (!mesText) return;
    mesText.classList.toggle('stbs-floor-lite', tier === 'lite');
    mesText.classList.toggle('stbs-floor-disabled', tier === 'skip');
}

/**
 * 解析当前生效的明暗模式
 */
function getEffectiveThemeMode() {
    const mode = getSettings().themeMode || 'auto';
    if (mode === 'dark' || mode === 'light') return mode;
    return detectHostThemeMode();
}

/**
 * 更新当前页面已渲染气泡中某角色的性别角标（异步补全回写后零闪动更新）
 */
function applyGenderUpdateToDom(normName, gender) {
    const nodes = document.querySelectorAll(`.stbs-bubble[data-stbs-norm="${CSS.escape(normName)}"]`);
    nodes.forEach((bbl) => {
        bbl.dataset.stbsGender = gender;
        const heart = bbl.querySelector('.stbs-heart');
        if (heart) {
            heart.className = `stbs-heart stbs-heart-${gender}`;
        }
        const av = bbl.querySelector('.stbs-avatar');
        if (av) {
            const dn = bbl.dataset.stbsName || normName;
            av.title = `${dn}${gender === 'female' ? ' · 女' : gender === 'male' ? ' · 男' : ' · 未知'}`;
        }
    });
}

/**
 * 提取某楼层 DOM 的默认发言角色名（用于纯双引号 /「」老聊天无姓名时自动归属）
 */
function getMessageSpeakerName(mesEl) {
    if (!mesEl) return '';
    const attr = mesEl.getAttribute('ch_name');
    if (attr && attr.trim()) return attr.trim();
    const nameNode = mesEl.querySelector('.name_text');
    if (nameNode && nameNode.textContent) return nameNode.textContent.trim();
    return '';
}

/**
 * 渲染指定楼层 ID 的消息
 */
function renderMessageById(mesId, { streaming = false } = {}) {
    if (mesId === undefined || mesId === null) return;
    const settings = getSettings();
    if (!settings.enabled) return;
    const messages = Array.from(document.querySelectorAll('#chat .mes'));
    const idx = messages.findIndex((el) => el.getAttribute('mesid') === String(mesId));
    const mesEl = idx >= 0 ? messages[idx] : document.querySelector(`#chat .mes[mesid="${mesId}"]`);
    if (!mesEl) return;
    const mesText = mesEl.querySelector('.mes_text');
    if (!mesText) return;
    observeMessageFloor(mesEl);
    const indexFromEnd = idx >= 0 ? (messages.length - 1 - idx) : 0;
    const tier = streaming ? 'full' : getFloorRenderTier(indexFromEnd, settings);
    applyFloorTierClasses(mesText, tier);
    if (tier === 'skip') return;
    const count = renderMessageElement(mesText, {
        streaming,
        themeMode: getEffectiveThemeMode(),
        messageSeed: `mes-${mesId}`,
        fallbackSpeaker: getMessageSpeakerName(mesEl),
        onGenderUpdated: applyGenderUpdateToDom,
    });
    if (count > 0) syncChatBubbleAlignments();
    // 新楼层落盘后顺带将超出最近 N 层的旧楼降级为轻渲染/跳过
    if (!streaming && Number(settings.renderLimit) > 0 && messages.length > Number(settings.renderLimit)) {
        syncAllFloorTiers(messages, settings);
    }
}

function syncAllFloorTiers(messages, settings) {
    const len = messages.length;
    for (let i = 0; i < len; i++) {
        const el = messages[i];
        const mt = el.querySelector('.mes_text');
        if (!mt) continue;
        observeMessageFloor(el);
        const tier = getFloorRenderTier(len - 1 - i, settings);
        applyFloorTierClasses(mt, tier);
    }
}

/**
 * 渲染当前聊天中最后一条消息（供流式输出调用）
 */
function renderLastMessageStreaming() {
    const messages = document.querySelectorAll('#chat .mes');
    if (messages.length === 0) return;
    const last = messages[messages.length - 1];
    const mesId = last.getAttribute('mesid') || String(messages.length - 1);
    const mesText = last.querySelector('.mes_text');
    if (!mesText) return;
    const count = renderMessageElement(mesText, {
        streaming: true,
        themeMode: getEffectiveThemeMode(),
        messageSeed: `mes-${mesId}`,
        fallbackSpeaker: getMessageSpeakerName(last),
        onGenderUpdated: applyGenderUpdateToDom,
    });
    if (count > 0) syncSingleFloorAlignments(last);
}

/**
 * 全量扫描并渲染当前聊天可见楼层
 */
function renderAllVisibleMessages() {
    const settings = getSettings();
    const themeMode = getEffectiveThemeMode();
    syncUITheme();
    syncMotionRootClasses();
    syncDisplayRootClasses();
    document.documentElement.classList.toggle('stbs-paused', !settings.enabled);
    if (!settings.enabled) return;

    // 按楼层位置决定完整渲染 / 轻渲染 / 跳过，原地切换不跳滚动条
    const messages = Array.from(document.querySelectorAll('#chat .mes'));
    const total = messages.length;
    messages.forEach((mesEl, idx) => {
        const mesId = mesEl.getAttribute('mesid') || String(idx);
        const mesText = mesEl.querySelector('.mes_text');
        if (!mesText) return;

        observeMessageFloor(mesEl);
        const tier = getFloorRenderTier(total - 1 - idx, settings);
        applyFloorTierClasses(mesText, tier);
        if (tier === 'skip') return;

        const existingBubbles = mesText.querySelectorAll('.stbs-bubble');
        if (existingBubbles.length > 0) {
            refreshExistingBubbles(existingBubbles, themeMode, `mes-${mesId}`);
        } else {
            renderMessageElement(mesText, {
                streaming: false,
                themeMode,
                messageSeed: `mes-${mesId}`,
                fallbackSpeaker: getMessageSpeakerName(mesEl),
                onGenderUpdated: applyGenderUpdateToDom,
            });
        }
    });
    syncChatBubbleAlignments();
}

/**
 * 当用户调整色卡、重摇、切换日夜模式或切换对齐方式时，原地热更新所有现有气泡的视觉样式
 * （绝不破坏气泡内部的原生 Markdown 节点或生图插件 <img>！）
 */
function refreshExistingBubbles(bubbles, themeMode, messageSeed) {
    const settings = getSettings();
    const ctx = getSTContext();
    const userName = ctx?.name1 || '';
    let unknownCounter = 0;

    bubbles.forEach((bbl) => {
        const displayName = bbl.dataset.stbsName || '';
        const type = bbl.dataset.stbsType || 'dialogue';
        const rawMood = bbl.dataset.stbsMood || '';
        const unknown = isUnknownName(displayName);
        const uIdx = unknown ? unknownCounter++ : 0;
        const canonical = unknown ? '' : (resolveCanonicalName(displayName) || normalizeName(displayName));
        const profRes = resolveProfileForBubble({
            rawName: displayName,
            canonicalNorm: canonical,
            pinnedProfileId: bbl.dataset.stbsProfileId || '',
        });
        const activeProfile = profRes.profile || null;
        const visualKey = canonical || displayName;

        const { palette, style } = resolveCharacterVisual({
            rawName: visualKey,
            isUnknown: unknown,
            unknownIndex: uIdx,
            messageSeed,
            profileOverride: activeProfile,
        });
        const moodResult = rawMood ? resolveMoodBucket(rawMood) : null;
        const genderInfo = resolveGender(visualKey, unknown, activeProfile);

        const isUserBubble = Boolean(
            settings.alignUserRight &&
            !unknown &&
            (profRes.isUser || (userName && canonical === normalizeName(userName))),
        );

        const isStreaming = bbl.classList.contains('stbs-streaming');
        const thoughtStyle = settings.thoughtAvatarStyle || 'quiet';
        const motionInfo = resolveBubbleMotion({
            type,
            rawName: visualKey,
            isUnknown: unknown,
            unknownIndex: uIdx,
            styleId: style?.id || 'pill',
            preferredMotion: style?.preferredMotion || '',
            messageSeed,
            profileOverride: activeProfile,
        });
        bbl.dataset.stbsNorm = canonical;
        if (profRes.profileId) bbl.dataset.stbsProfileId = profRes.profileId;
        else delete bbl.dataset.stbsProfileId;
        if (profRes.isUser) bbl.dataset.stbsIsUser = '1';
        else delete bbl.dataset.stbsIsUser;
        bbl.className = [
            'stbs-bubble',
            type === 'thought' ? 'stbs-thought' : 'stbs-dialogue',
            type === 'thought' ? `stbs-tstyle-${thoughtStyle}` : '',
            `stbs-style-${style?.id || 'pill'}`,
            `stbs-theme-${themeMode}`,
            `stbs-m-${motionInfo.id}`,
            motionInfo.feel !== 'default' ? `stbs-mfeel-${motionInfo.feel}` : '',
            isStreaming ? 'stbs-streaming' : '',
            bbl.classList.contains('stbs-no-anim') ? 'stbs-no-anim' : '',
            isUserBubble ? 'stbs-align-right' : '',
        ].filter(Boolean).join(' ');

        bbl.style.setProperty('--stbs-m-dur', `${motionInfo.durationSec}s`);
        bbl.style.setProperty('--stbs-m-delay', `${motionInfo.delaySec}s`);
        bbl.dataset.stbsStyle = style?.id || 'pill';
        bbl.dataset.stbsPalette = palette?.id || '';
        bbl.dataset.stbsGender = genderInfo.gender;
        bbl.dataset.stbsMotion = motionInfo.id;

        const pColors = palette ? (palette[themeMode] || palette.dark || palette.light) : null;
        if (pColors) {
            bbl.style.setProperty('--stbs-bg', pColors.bg);
            bbl.style.setProperty('--stbs-bg2', pColors.bg2 || pColors.bg);
            bbl.style.setProperty('--stbs-text', pColors.text);
            bbl.style.setProperty('--stbs-border', pColors.border);
            bbl.style.setProperty('--stbs-accent', pColors.accent);
            bbl.style.setProperty('--stbs-av-bg', pColors.avatarBg);
            bbl.style.setProperty('--stbs-av-text', pColors.avatarText || '#1e1e2e');
        }

        if (moodResult?.bucket) {
            const mColors = moodResult.bucket[themeMode] || moodResult.bucket.dark;
            if (mColors) {
                bbl.style.setProperty('--stbs-mood-bg', mColors.bg);
                bbl.style.setProperty('--stbs-mood-border', mColors.border);
                bbl.style.setProperty('--stbs-mood-text', mColors.text);
            }
            const moodEl = bbl.querySelector('.stbs-mood');
            if (moodEl) {
                moodEl.className = `stbs-mood stbs-ms-${getEffectiveMoodShape(moodResult.bucket)}`;
                moodEl.title = `情绪色系：${moodResult.bucket.name}`;
            }
            const nextIcoVal = resolveMoodIcon(rawMood, moodResult.bucket.id);
            const oldIco = bbl.querySelector('.stbs-mood-ico');
            const metaEl = bbl.querySelector('.stbs-meta');
            const icoTitle = `${rawMood} · ${moodResult.bucket.name}`;
            if (oldIco) {
                if (oldIco.dataset.stbsIconVal !== nextIcoVal) {
                    const freshIco = createMoodIconElement(nextIcoVal, icoTitle);
                    freshIco.dataset.stbsIconVal = nextIcoVal;
                    oldIco.replaceWith(freshIco);
                } else {
                    oldIco.title = icoTitle;
                }
            } else if (metaEl && rawMood) {
                const freshIco = createMoodIconElement(nextIcoVal, icoTitle);
                freshIco.dataset.stbsIconVal = nextIcoVal;
                metaEl.appendChild(freshIco);
            }
        }

        const heart = bbl.querySelector('.stbs-heart');
        if (heart) heart.className = `stbs-heart stbs-heart-${genderInfo.gender}`;

        const avEl = bbl.querySelector('.stbs-avatar');
        if (avEl) {
            const oldImg = avEl.querySelector('.stbs-avatar-img');
            const moodBucketId = moodResult?.bucket?.id || bbl.dataset.stbsMoodBucket || '';
            const imgRef = !unknown ? resolveAvatarImageUrl(canonical, displayName, moodBucketId, { profileOverride: activeProfile, isUser: profRes.isUser }) : '';
            const applyAvSrc = (srcUrl) => {
                const curImg = avEl.querySelector('.stbs-avatar-img');
                if (curImg) {
                    if (curImg.getAttribute('src') !== srcUrl) curImg.src = srcUrl;
                } else {
                    const img = document.createElement('img');
                    img.className = 'stbs-avatar-img';
                    img.src = srcUrl;
                    img.alt = displayName;
                    img.loading = 'lazy';
                    img.onerror = () => img.remove();
                    avEl.appendChild(img);
                }
            };
            if (imgRef) {
                if (isIdbRef(imgRef)) {
                    const cached = resolveIdbAvatarUrl(imgRef, (u) => applyAvSrc(u));
                    if (cached) applyAvSrc(cached);
                    else if (oldImg) oldImg.remove();
                } else {
                    applyAvSrc(imgRef);
                }
            } else if (oldImg) {
                oldImg.remove();
            }
        }
    });
}

/**
 * 如果用户开关了插件或修改了规则分组，即时切换停用态或全量重绘
 */
function triggerFullRefresh() {
    const ctx = getSTContext();
    const settings = getSettings();
    document.documentElement.classList.toggle('stbs-paused', !settings.enabled);
    if (!settings.enabled) {
        // 有酒馆重载能力时直接还原原生消息，同时 .stbs-paused 兜底确保零延迟变回纯文本
        if (ctx && typeof ctx.reloadCurrentChat === 'function') {
            ctx.reloadCurrentChat();
        }
        return;
    }
    renderAllVisibleMessages();
}

/**
 * 流式节流调度（约 140ms，防止高频 token 与 MVU 刷新引起闪烁掉帧）
 */
function scheduleStreamRender() {
    if (streamTimer) return;
    streamTimer = setTimeout(() => {
        streamTimer = null;
        requestAnimationFrame(() => renderLastMessageStreaming());
    }, 140);
}

/**
 * 绑定 SillyTavern / Luker 事件总线
 */
function bindHostEvents() {
    const ctx = getSTContext();
    const eventSource = ctx?.eventSource || globalThis.eventSource;
    const eventTypes = ctx?.eventTypes || ctx?.event_types || globalThis.event_types;

    if (!eventSource || !eventTypes) {
        console.warn(MODULE_TAG, '未检测到 SillyTavern eventSource，启用兜底观察器');
        return;
    }

    // 按楼层防抖合批 + 防风暴熔断：兼容 MVU 与第三方前端脚本高频更新 DOM，杜绝死循环与闪烁
    const onRendered = (mesId, delayMs = 90) => {
        const key = String(mesId ?? '');
        if (!key) return;
        const old = pendingMesRenderTimers.get(key);
        if (old) clearTimeout(old);
        pendingMesRenderTimers.set(key, setTimeout(() => {
            pendingMesRenderTimers.delete(key);
            if (!canRenderMessageNow(key)) return;
            requestAnimationFrame(() => renderMessageById(mesId, { streaming: false }));
        }, delayMs));
    };

    if (eventTypes.CHARACTER_MESSAGE_RENDERED) {
        eventSource.on(eventTypes.CHARACTER_MESSAGE_RENDERED, (id) => onRendered(id, 80));
    }
    if (eventTypes.USER_MESSAGE_RENDERED) {
        eventSource.on(eventTypes.USER_MESSAGE_RENDERED, (id) => onRendered(id, 60));
    }
    if (eventTypes.MESSAGE_UPDATED) {
        eventSource.on(eventTypes.MESSAGE_UPDATED, (id) => onRendered(id, 180));
    }
    if (eventTypes.MESSAGE_SWIPED) {
        eventSource.on(eventTypes.MESSAGE_SWIPED, (mesId) => {
            onRendered(mesId);
            scheduleAutoMemorySync({ onSynced: (r) => { if (r.genderChanged) renderAllVisibleMessages(); } });
        });
    }
    if (eventTypes.STREAM_TOKEN_RECEIVED) {
        eventSource.on(eventTypes.STREAM_TOKEN_RECEIVED, (...args) => {
            setHostStreaming(true);
            scheduleStreamRender(...args);
        });
    }
    if (eventTypes.GENERATION_ENDED) {
        eventSource.on(eventTypes.GENERATION_ENDED, () => {
            setHostStreaming(false);
            if (streamTimer) {
                clearTimeout(streamTimer);
                streamTimer = null;
            }
            setTimeout(() => {
                renderAllVisibleMessages();
                autoPlayLatestFloorTts();
            }, 120);
            scheduleAutoMemorySync({ onSynced: (r) => { if (r.genderChanged) renderAllVisibleMessages(); } });
        });
    }
    if (eventTypes.CHAT_CHANGED) {
        eventSource.on(eventTypes.CHAT_CHANGED, () => {
            setTimeout(() => {
                autoSyncSessionCharacters();
                renderAllVisibleMessages();
            }, 180);
            scheduleAutoMemorySync({ onSynced: (r) => { if (r.genderChanged) renderAllVisibleMessages(); }, delayMs: 450 });
        });
    }
    if (eventTypes.MORE_MESSAGES_LOADED) {
        eventSource.on(eventTypes.MORE_MESSAGES_LOADED, () => {
            setTimeout(() => renderAllVisibleMessages(), 120);
        });
    }
    if (eventTypes.APP_READY) {
        eventSource.on(eventTypes.APP_READY, () => {
            setTimeout(() => renderAllVisibleMessages(), 200);
        });
    }

    // 监听系统深浅色与酒馆主题变化（防抖 + 仅在明暗真变时重绘，消灭无效风暴）
    let lastDetectedTheme = detectHostThemeMode();
    let themeDebounce = null;
    const checkHostThemeChange = () => {
        if (document.hidden || getSettings().themeMode !== 'auto') return;
        if (themeDebounce) clearTimeout(themeDebounce);
        themeDebounce = setTimeout(() => {
            themeDebounce = null;
            if (document.hidden) return;
            const cur = detectHostThemeMode();
            if (cur !== lastDetectedTheme) {
                lastDetectedTheme = cur;
                renderAllVisibleMessages();
                emitBridgeEvent('theme_changed', { effMode: cur });
            }
        }, 260);
    };
    if (window.matchMedia) {
        hostMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
        hostMediaListener = checkHostThemeChange;
        hostMediaQuery.addEventListener('change', hostMediaListener);
    }
    hostThemeObserver = new MutationObserver(checkHostThemeChange);
    // 只观察根节点主题属性，避免酒馆聊天气泡与动画的高频 class/style 变更触发观察器
    hostThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    hostThemeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme'] });
}

let activeTtsBtn = null;

function extractBubblePayloadForTts(bubbleEl) {
    if (!bubbleEl) return null;
    const text = String(bubbleEl.querySelector('.stbs-body')?.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    const name = bubbleEl.dataset.stbsName || '';
    const gender = bubbleEl.dataset.stbsGender || 'unknown';
    const isThought = bubbleEl.dataset.stbsType === 'thought';
    const moodBucket = bubbleEl.dataset.stbsMoodBucket || '';
    return { name, gender, isThought, moodBucket, text };
}

function bindBubbleTtsClicks() {
    if (ttsClickHandler) document.removeEventListener('click', ttsClickHandler);
    ttsClickHandler = (e) => {
        const btn = e.target.closest?.('.stbs-tts-btn');
        if (!btn) return;
        e.stopPropagation();
        if (btn.classList.contains('is-playing')) {
            stopSpeak();
            btn.classList.remove('is-playing');
            if (activeTtsBtn === btn) activeTtsBtn = null;
            return;
        }
        const bubble = btn.closest('.stbs-bubble');
        const payload = extractBubblePayloadForTts(bubble);
        if (!payload) return;
        if (activeTtsBtn && activeTtsBtn !== btn) activeTtsBtn.classList.remove('is-playing');
        activeTtsBtn = btn;
        speakNow({
            ...payload,
            onStart: () => btn.classList.add('is-playing'),
            onEnd: () => { btn.classList.remove('is-playing'); if (activeTtsBtn === btn) activeTtsBtn = null; },
        });
    };
    document.addEventListener('click', ttsClickHandler);
}

function autoPlayLatestFloorTts() {
    const t = getTtsConfig();
    if (!t.enabled || !t.autoPlayNewFloor) return;
    const messages = document.querySelectorAll('#chat .mes');
    if (messages.length === 0) return;
    const last = messages[messages.length - 1];
    if (last.getAttribute('is_user') === 'true') return;
    const bubbles = Array.from(last.querySelectorAll('.stbs-bubble'));
    stopSpeak();
    for (const bbl of bubbles) {
        const payload = extractBubblePayloadForTts(bbl);
        if (!payload) continue;
        if (payload.isThought && !t.readThoughts) continue;
        const btn = bbl.querySelector('.stbs-tts-btn');
        enqueueSpeak({
            ...payload,
            onStart: () => btn?.classList.add('is-playing'),
            onEnd: () => btn?.classList.remove('is-playing'),
        }, { maxQueue: 12 });
    }
}

async function bootstrap() {
    if (typeof window !== 'undefined' && typeof window.__stbsCleanup === 'function') {
        try { window.__stbsCleanup(); } catch { /* ignore */ }
    }
    if (isInitialized) return;
    isInitialized = true;
    try {
        ensureFreshStylesheet();
        await loadDefaultPalettePack();
        getSettings();
        initExternalMemoryBridge({ onSynced: (r) => { if (r.genderChanged) renderAllVisibleMessages(); } });
        injectCustomStylesCss();
        syncMotionRootClasses();
        syncDisplayRootClasses();
        initUI({ rerenderAll: triggerFullRefresh });
        installBubbleSkinBridge();
        mountCommandPalette();
        bindBubbleTtsClicks();
        bindHostEvents();
        if (typeof window !== 'undefined') {
            window.__stbsCleanup = () => {
                try { hostThemeObserver?.disconnect(); } catch {}
                try { hostMediaQuery?.removeEventListener('change', hostMediaListener); } catch {}
                if (ttsClickHandler) document.removeEventListener('click', ttsClickHandler);
                isInitialized = false;
            };
        }
        setTimeout(() => {
            autoSyncSessionCharacters();
            renderAllVisibleMessages();
        }, 350);
        console.log(MODULE_TAG, `已就绪 (v${ASSET_VERSION})`);
    } catch (err) {
        console.error(MODULE_TAG, '初始化失败:', err);
        try { globalThis.toastr?.error?.(`初始化失败：${err?.message || err}`, 'BubbleSkin'); } catch {}
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
} else {
    bootstrap();
}
