/**
 * ST-BubbleSkin · 工作台壁纸预览层
 * - 复用现有单源真实样例（buildDynamicDefaultSample）与真实解析渲染（testParseText / buildBubbleElement），不重写解析器
 * - P1a：默认静态样例（多角色对白 / 心声 / 旁白）；焦点场景与点气泡反查归 P1b
 * - D21 暂停条件（三选一即暂停）：页面不可见 document.hidden / 酒馆流式输出中 / 窗口拖动缩放进行中
 *   暂停期间的重绘请求只记脏标记，恢复后补一次重绘；200ms 节流合并连续请求
 */

import { getSettings, DEMO_CHAR_NAME, DEMO_CHAR_2_NAME } from './settings.js';
import { buildDynamicDefaultSample } from './preview-sample.js';
import { testParseText, buildBubbleElement } from './parser.js';
import { createAlignTracker } from './layout.js';
import { syncPreviewCanvasHostTheme } from './host-skin.js';
import { injectCustomStylesCss } from './styles.js';

export const WALLPAPER_REDRAW_THROTTLE_MS = 200;

let hostStreaming = false;
const streamEndWatchers = new Set();

/**
 * 酒馆流式输出状态信号（由 index.js 的 STREAM_TOKEN_RECEIVED / GENERATION_ENDED 转发）。
 */
export function setHostStreaming(active) {
    const next = Boolean(active);
    if (hostStreaming === next) return hostStreaming;
    hostStreaming = next;
    if (!next) {
        for (const fn of Array.from(streamEndWatchers)) {
            try { fn(); } catch { /* ignore */ }
        }
    }
    return hostStreaming;
}

export function isHostStreaming() {
    return hostStreaming;
}

/**
 * 创建工作台壁纸预览控制器。
 * options.host：壁纸层容器元素；options.getEffMode：返回当前生效明暗模式（'dark' | 'light'）。
 */
export function createWallpaperPreview({ host = null, getEffMode = () => 'dark', getScenario = null, getDrafts = null, onBubbleClick = null } = {}) {
    let rootEl = host || null;
    let bodyEl = null;
    let destroyed = false;
    let interacting = false;
    let localStreaming = false;
    let dirty = false;
    let pendingReason = '';
    let timer = null;
    let lastRedrawAt = 0;

    const stats = { redraws: 0, throttled: 0, skipped: 0, resumes: 0, lastReason: '' };

    const isHidden = () => typeof document !== 'undefined' && document.hidden === true;
    const isStreaming = () => hostStreaming || localStreaming;
    const isPaused = () => destroyed || isHidden() || isStreaming() || interacting;

    function ensureDom() {
        if (bodyEl && bodyEl.isConnected !== false) return bodyEl;
        if (!rootEl) return null;
        bodyEl = document.createElement('div');
        bodyEl.className = 'stbs-wb-wallpaper-body';
        bodyEl.id = 'stbs-wb-wallpaper-body';
        rootEl.appendChild(bodyEl);
        bodyEl.addEventListener('click', (ev) => {
            const bbl = ev.target?.closest?.('.stbs-bubble');
            if (!bbl || typeof onBubbleClick !== 'function') return;
            try {
                onBubbleClick({
                    name: bbl.dataset.stbsName || '',
                    norm: bbl.dataset.stbsNorm || '',
                    rawName: bbl.dataset.stbsRawName || '',
                    type: bbl.dataset.stbsType || '',
                    mood: bbl.dataset.stbsMood || '',
                });
            } catch { /* ignore */ }
        });
        return bodyEl;
    }

    /**
     * 立即按当前配置重绘壁纸（不检查暂停条件，调用方需自行保证时机）。
     */
    function renderNow(reason = 'render') {
        if (destroyed) return false;
        const el = ensureDom();
        if (!el) return false;
        stats.redraws++;
        stats.lastReason = reason;
        lastRedrawAt = Date.now();
        dirty = false;

        const s = getSettings();
        const effMode = typeof getEffMode === 'function' ? getEffMode() : 'dark';
        const hostInfo = syncPreviewCanvasHostTheme(el, {
            followHost: s.previewFollowHostTheme !== false,
            effMode,
        });
        const canvasMode = hostInfo.applied ? hostInfo.mode : effMode;
        let scenario = {};
        try { scenario = (typeof getScenario === 'function' ? getScenario() : null) || {}; } catch { scenario = {}; }
        const scenarioMode = scenario.mode || 'default';
        let drafts = {};
        try { drafts = (typeof getDrafts === 'function' ? getDrafts() : null) || {}; } catch { drafts = {}; }
        const styleDraft = drafts.style || null;
        const paletteDrafts = Array.isArray(drafts.palettes) ? drafts.palettes : [];
        const formatDraft = drafts.format || null;
        const draftPalette = paletteDrafts[0] || null;

        // 自定义样式：有草稿时把草稿编译为 __preview__ 注入，关闭/清除后恢复已保存样式
        try { injectCustomStylesCss(styleDraft || null); } catch { /* ignore */ }

        const demo1 = s.demoProfile?.displayName || DEMO_CHAR_NAME;
        const demo2 = s.demoProfile2?.displayName || DEMO_CHAR_2_NAME;
        const hasCustomSample = Boolean(s.previewSampleText && s.previewSampleText.trim());
        const rules = s.ruleGroups;
        let rawSample = '';
        let parseRules = rules;
        let singleChar = false;
        if (formatDraft && formatDraft.sampleOutput) {
            rawSample = formatDraft.sampleOutput;
            parseRules = {
                blockRules: formatDraft.blockRules || [],
                dialogueRules: formatDraft.dialogueRules || [],
                thoughtRules: formatDraft.thoughtRules || [],
            };
        } else if ((scenarioMode === 'chars' || scenarioMode === 'mood') && scenario.name) {
            singleChar = true;
            rawSample = buildDynamicDefaultSample(rules, scenario.name, scenario.name);
        } else {
            rawSample = hasCustomSample ? s.previewSampleText : buildDynamicDefaultSample(rules, demo1, demo2);
        }
        let parsed = [];
        try { parsed = testParseText(rawSample, parseRules) || []; } catch { parsed = []; }
        const alignTracker = createAlignTracker({ isPreview: true });
        const frag = document.createDocumentFragment();
        if (scenarioMode === 'rules') {
            const raw = document.createElement('pre');
            raw.className = 'stbs-wb-wp-raw';
            raw.textContent = rawSample;
            frag.appendChild(raw);
        }
        const parsedWrap = document.createElement('div');
        parsedWrap.className = 'stbs-wb-wp-parsed';
        parsed.forEach((item) => {
            if (item.kind === 'narration') {
                const p = document.createElement('div');
                p.className = 'stbs-canvas-narr stbs-narration';
                p.textContent = item.body;
                parsedWrap.appendChild(p);
                return;
            }
            const bubble = buildBubbleElement({
                type: item.type,
                rawName: item.name || '',
                rawMood: item.mood,
                bodyText: item.body,
                themeMode: canvasMode,
                alignTracker,
                isPreview: true,
            });
            if (!singleChar && scenarioMode === 'chars' && scenario.name) {
                // 多角色场景也把焦点角色置前高亮（保持原解析结果，不重排）
            }
            // 预览重绘一律静态切换，不重播入场动画（否则桌面会闪一下）
            bubble.classList.add('stbs-no-anim');
            if (styleDraft) {
                bubble.className = bubble.className.replace(/stbs-style-[^\s]+/, 'stbs-style-__preview__');
            }
            if (draftPalette) {
                const c = draftPalette[canvasMode] || draftPalette.dark;
                if (c) {
                    bubble.style.setProperty('--stbs-bg', c.bg);
                    bubble.style.setProperty('--stbs-bg2', c.bg2 || c.bg);
                    bubble.style.setProperty('--stbs-text', c.text);
                    bubble.style.setProperty('--stbs-border', c.border);
                    bubble.style.setProperty('--stbs-accent', c.accent);
                    bubble.style.setProperty('--stbs-av-bg', c.avatarBg);
                    bubble.style.setProperty('--stbs-av-text', c.avatarText || '#1e1e2e');
                }
            }
            parsedWrap.appendChild(bubble);
        });
        frag.appendChild(parsedWrap);
        el.dataset.scenario = scenarioMode;
        el.classList.toggle('is-dim', scenarioMode === 'gallery');
        el.classList.toggle('is-rules', scenarioMode === 'rules');
        el.classList.toggle('is-draft', Boolean(styleDraft || draftPalette || formatDraft));
        el.textContent = '';
        el.appendChild(frag);
        return true;
    }

    function schedule(reason) {
        if (timer) {
            stats.throttled++;
            pendingReason = reason || pendingReason;
            return false;
        }
        const wait = Math.max(0, WALLPAPER_REDRAW_THROTTLE_MS - (Date.now() - lastRedrawAt));
        pendingReason = reason || pendingReason;
        timer = setTimeout(() => {
            timer = null;
            if (destroyed || isPaused()) return;
            if (!dirty) return;
            renderNow(`${pendingReason || 'request'}:throttle`);
        }, wait);
        return true;
    }

    /**
     * 请求重绘：200ms 节流；处于暂停条件时不排程只记脏，恢复后补一次。
     */
    function requestRedraw(reason = 'request') {
        if (destroyed) return false;
        dirty = true;
        pendingReason = reason;
        if (isPaused()) {
            stats.skipped++;
            return false;
        }
        return schedule(reason);
    }

    /**
     * 恢复后补一次重绘（仅在暂停期间有未处理的请求 / 节流任务时才重绘一次）。
     */
    function flushPending() {
        if (destroyed || isPaused() || !dirty) return false;
        if (timer) return false;
        stats.resumes++;
        return renderNow(`${pendingReason || 'request'}:resume`);
    }

    function setInteracting(active) {
        const next = Boolean(active);
        if (interacting === next) return;
        interacting = next;
        if (!interacting) flushPending();
    }

    function setStreaming(active) {
        localStreaming = Boolean(active);
        if (!localStreaming) flushPending();
    }

    function onVisibilityChange() {
        if (!isHidden()) flushPending();
    }

    function onHostStreamEnd() {
        flushPending();
    }

    function mount(el) {
        if (destroyed) return api;
        if (el) rootEl = el;
        if (bodyEl) { bodyEl.remove(); bodyEl = null; }
        ensureDom();
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
        streamEndWatchers.add(onHostStreamEnd);
        renderNow('mount');
        return api;
    }

    function destroy() {
        destroyed = true;
        if (timer) { clearTimeout(timer); timer = null; }
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange);
        streamEndWatchers.delete(onHostStreamEnd);
        if (bodyEl) { bodyEl.remove(); bodyEl = null; }
    }

    const api = {
        get element() { return rootEl; },
        get body() { return bodyEl; },
        mount,
        requestRedraw,
        redrawNow: renderNow,
        flushPending,
        setInteracting,
        setStreaming,
        isPaused,
        isHidden,
        isStreaming,
        getStats: () => ({
            ...stats,
            dirty,
            interacting,
            hidden: isHidden(),
            streaming: isStreaming(),
            paused: isPaused(),
        }),
        destroy,
    };
    return api;
}
