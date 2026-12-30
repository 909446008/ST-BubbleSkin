/**
 * ST-BubbleSkin 路 SillyTavern / Luker UI Extension 涓诲叆鍙?
 *
 * 鐗规€э細
 * - 闆舵瀯寤哄師鐢?ES Module锛岀洿鎺ラ€氳繃 GitHub URL 瀹夎鍒?SillyTavern / Luker
 * - 涓嶅姭鎸佸師鐢?Markdown 娓叉煋锛屼笉淇敼鍘熷娑堟伅鏂囨湰锛屼笌鐢熷浘鑴氭湰 100% 鍏卞瓨
 * - 娴佸紡娓叉煋鑺傛祦 + 鏁存ゼ瀹氱 + 涓婚鑷€傚簲瀹炴椂鏇存柊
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
import { installBubbleSkinBridge, emitBridgeEvent } from './src/bridge.js';
import { getTtsConfig, speakNow, enqueueSpeak, stopSpeak } from './src/tts.js';

const MODULE_TAG = '[ST-BubbleSkin]';
const ASSET_VERSION = '2.33.1';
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

    // 姝ｆ枃瀛楀彿锛堣窡闅忛厭棣?/ 鑷畾涔?px锛変笌姘旀场妯悜鏈€澶у搴︼紙40%鈥?00%锛?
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
 * 缁熶竴鏍″噯褰撳墠鑱婂ぉ鍏ㄩ儴妤煎眰鐨勬皵娉″乏鍙崇珯浣嶏紙鏀寔鍏ㄩ儴灞呭乏 / 浜ゆ浛宸﹀彸 / 鎸変汉瀹氳竟 + 鑷繁姘歌繙闈犲彸 + 鍗曚汉閿佽竟锛?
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
 * 寮哄埗鍔犺浇甯︾増鏈彿鐨?style.css锛屽交搴曠粫杩?Safari / 娴忚鍣ㄥ鏃?query 鏍峰紡琛ㄧ殑闄堟棫缂撳瓨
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
    // 闃茬涓夋柟鎵╁睍/MVU 浜嬩欢椋庢毚姝诲惊鐜啍鏂細1 绉掑唴瓒呰繃 8 娆″己鍒惰繘鍏?900ms 鍐峰嵈
    if (st.count > 8) {
        st.cooldownUntil = now + 900;
        return false;
    }
    return true;
}

/**
 * 绂诲睆妤煎眰鍔ㄦ晥鑷姩鎸傝捣瑙傚療鍣紙绂诲紑鍙鍖烘殏鍋?GPU 鍔ㄧ敾锛屾粴鍥炵珛鍗虫仮澶嶏級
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
 * 璁＄畻鍗曟ゼ灞傛覆鏌撶骇鍒細full锛堝畬鏁达級 | lite锛堣交娓叉煋锛?| skip锛堜笉娓叉煋锛?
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
 * 瑙ｆ瀽褰撳墠鐢熸晥鐨勬槑鏆楁ā寮?
 */
function getEffectiveThemeMode() {
    const mode = getSettings().themeMode || 'auto';
    if (mode === 'dark' || mode === 'light') return mode;
    return detectHostThemeMode();
}

/**
 * 鏇存柊褰撳墠椤甸潰宸叉覆鏌撴皵娉′腑鏌愯鑹茬殑鎬у埆瑙掓爣锛堝紓姝ヨˉ鍏ㄥ洖鍐欏悗闆堕棯鍔ㄦ洿鏂帮級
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
            av.title = `${dn}${gender === 'female' ? ' 路 濂? : gender === 'male' ? ' 路 鐢? : ' 路 鏈煡'}`;
        }
    });
}

/**
 * 鎻愬彇鏌愭ゼ灞?DOM 鐨勯粯璁ゅ彂瑷€瑙掕壊鍚嶏紙鐢ㄤ簬绾弻寮曞彿 /銆屻€嶈€佽亰澶╂棤濮撳悕鏃惰嚜鍔ㄥ綊灞烇級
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
 * 娓叉煋鎸囧畾妤煎眰 ID 鐨勬秷鎭?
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
    // 鏂版ゼ灞傝惤鐩樺悗椤哄甫灏嗚秴鍑烘渶杩?N 灞傜殑鏃фゼ闄嶇骇涓鸿交娓叉煋/璺宠繃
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
 * 娓叉煋褰撳墠鑱婂ぉ涓渶鍚庝竴鏉℃秷鎭紙渚涙祦寮忚緭鍑鸿皟鐢級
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
 * 鍏ㄩ噺鎵弿骞舵覆鏌撳綋鍓嶈亰澶╁彲瑙佹ゼ灞?
 */
function renderAllVisibleMessages() {
    const settings = getSettings();
    const themeMode = getEffectiveThemeMode();
    syncUITheme();
    syncMotionRootClasses();
    syncDisplayRootClasses();
    document.documentElement.classList.toggle('stbs-paused', !settings.enabled);
    if (!settings.enabled) return;

    // 鎸夋ゼ灞備綅缃喅瀹氬畬鏁存覆鏌?/ 杞绘覆鏌?/ 璺宠繃锛屽師鍦板垏鎹笉璺虫粴鍔ㄦ潯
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
 * 褰撶敤鎴疯皟鏁磋壊鍗°€侀噸鎽囥€佸垏鎹㈡棩澶滄ā寮忔垨鍒囨崲瀵归綈鏂瑰紡鏃讹紝鍘熷湴鐑洿鏂版墍鏈夌幇鏈夋皵娉＄殑瑙嗚鏍峰紡
 * 锛堢粷涓嶇牬鍧忔皵娉″唴閮ㄧ殑鍘熺敓 Markdown 鑺傜偣鎴栫敓鍥炬彃浠?<img>锛侊級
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
                moodEl.title = `鎯呯华鑹茬郴锛?{moodResult.bucket.name}`;
            }
            const nextIcoVal = resolveMoodIcon(rawMood, moodResult.bucket.id);
            const oldIco = bbl.querySelector('.stbs-mood-ico');
            const metaEl = bbl.querySelector('.stbs-meta');
            const icoTitle = `${rawMood} 路 ${moodResult.bucket.name}`;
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
 * 濡傛灉鐢ㄦ埛寮€鍏充簡鎻掍欢鎴栦慨鏀逛簡瑙勫垯鍒嗙粍锛屽嵆鏃跺垏鎹㈠仠鐢ㄦ€佹垨鍏ㄩ噺閲嶇粯
 */
function triggerFullRefresh() {
    const ctx = getSTContext();
    const settings = getSettings();
    document.documentElement.classList.toggle('stbs-paused', !settings.enabled);
    if (!settings.enabled) {
        // 鏈夐厭棣嗛噸杞借兘鍔涙椂鐩存帴杩樺師鍘熺敓娑堟伅锛屽悓鏃?.stbs-paused 鍏滃簳纭繚闆跺欢杩熷彉鍥炵函鏂囨湰
        if (ctx && typeof ctx.reloadCurrentChat === 'function') {
            ctx.reloadCurrentChat();
        }
        return;
    }
    renderAllVisibleMessages();
}

/**
 * 娴佸紡鑺傛祦璋冨害锛堢害 140ms锛岄槻姝㈤珮棰?token 涓?MVU 鍒锋柊寮曡捣闂儊鎺夊抚锛?
 */
function scheduleStreamRender() {
    if (streamTimer) return;
    streamTimer = setTimeout(() => {
        streamTimer = null;
        requestAnimationFrame(() => renderLastMessageStreaming());
    }, 140);
}

/**
 * 缁戝畾 SillyTavern / Luker 浜嬩欢鎬荤嚎
 */
function bindHostEvents() {
    const ctx = getSTContext();
    const eventSource = ctx?.eventSource || globalThis.eventSource;
    const eventTypes = ctx?.eventTypes || ctx?.event_types || globalThis.event_types;

    if (!eventSource || !eventTypes) {
        console.warn(MODULE_TAG, '鏈娴嬪埌 SillyTavern eventSource锛屽惎鐢ㄥ厹搴曡瀵熷櫒');
        return;
    }

    // 鎸夋ゼ灞傞槻鎶栧悎鎵?+ 闃查鏆寸啍鏂細鍏煎 MVU 涓庣涓夋柟鍓嶇鑴氭湰楂橀鏇存柊 DOM锛屾潨缁濇寰幆涓庨棯鐑?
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
        eventSource.on(eventTypes.STREAM_TOKEN_RECEIVED, scheduleStreamRender);
    }
    if (eventTypes.GENERATION_ENDED) {
        eventSource.on(eventTypes.GENERATION_ENDED, () => {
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

    // 鐩戝惉绯荤粺娣辨祬鑹蹭笌閰掗涓婚鍙樺寲锛堥槻鎶?+ 浠呭湪鏄庢殫鐪熷彉鏃堕噸缁橈紝娑堢伃鏃犳晥椋庢毚锛?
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
    hostThemeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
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
        console.log(MODULE_TAG, `宸插氨缁?(v${ASSET_VERSION})`);
    } catch (err) {
        console.error(MODULE_TAG, '鍒濆鍖栧け璐?', err);
        try { globalThis.toastr?.error?.(`鍒濆鍖栧け璐ワ細${err?.message || err}`, 'BubbleSkin'); } catch {}
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
} else {
    bootstrap();
}
