/**
 * ST-BubbleSkin · 情绪外置图标解析、Iconify 在线检索、AI 图标验证与 DOM 渲染
 */

import { escapeHtml } from './utils.js';
import { getSettings } from './settings.js';
import { isIdbRef, resolveIdbAvatarUrl } from './avatar-store.js';
import {
    ICONIFY_COLLECTIONS,
    MONO_ICONIFY_PREFIXES,
    BUILTIN_BUCKET_ICONS,
    BUILTIN_WORD_ICONS,
    ZH_TO_EN_ICON_MAP,
} from './mood-icons-data.js';

export { ICONIFY_COLLECTIONS, QUICK_OFFLINE_ICONS } from './mood-icons-data.js';

const searchCache = new Map();

export function normalizeIconMoodKey(raw) {
    return String(raw || '').trim().replace(/^[\s\[\]【】()（）<>《》「」『』"']+|[\s\[\]【】()（）<>《》「」『』"']+$/g, '').toLowerCase();
}

export function isIconifyRef(val) {
    return typeof val === 'string' && val.startsWith('iconify:') && val.split(':').length >= 3;
}

export function parseIconifyRef(val) {
    if (!isIconifyRef(val)) return null;
    const parts = val.slice(8).split(':');
    const prefix = parts[0]?.trim();
    const name = parts.slice(1).join(':').trim();
    if (!prefix || !name) return null;
    return {
        prefix,
        name,
        mono: MONO_ICONIFY_PREFIXES.has(prefix),
        url: `https://api.iconify.design/${encodeURIComponent(prefix)}/${encodeURIComponent(name)}.svg`,
    };
}

export function translateIconQuery(raw) {
    const q = String(raw || '').trim();
    if (!q) return '';
    if (ZH_TO_EN_ICON_MAP[q]) return ZH_TO_EN_ICON_MAP[q];
    for (const [zh, en] of Object.entries(ZH_TO_EN_ICON_MAP)) {
        if (q.includes(zh)) return en;
    }
    return q;
}

/**
 * 三层回退解析情绪外置图标：词级自定义 -> 词级内置 -> 桶级自定义 -> 桶级内置 -> 默认星点
 */
export function resolveMoodIcon(rawMood, bucketId = '') {
    const s = getSettings();
    const preset = s.moodIconPreset === 'emoji' ? 'emoji' : 'symbolic';
    const norm = normalizeIconMoodKey(rawMood);

    if (norm && s.moodWordIcons?.[norm]) return s.moodWordIcons[norm];
    if (norm && BUILTIN_WORD_ICONS[preset]?.[norm]) return BUILTIN_WORD_ICONS[preset][norm];
    if (norm) {
        const table = BUILTIN_WORD_ICONS[preset] || {};
        for (const [kw, ico] of Object.entries(table)) {
            if (norm.includes(kw)) return ico;
        }
    }
    if (bucketId && s.moodBucketIcons?.[bucketId]) return s.moodBucketIcons[bucketId];
    if (bucketId && BUILTIN_BUCKET_ICONS[preset]?.[bucketId]) return BUILTIN_BUCKET_ICONS[preset][bucketId];
    return preset === 'emoji' ? '🙂' : '✦';
}

/**
 * 查询 Iconify 公开矢量图标库（支持中文关键词自动转译，结果缓存防重复请求）
 */
export async function searchIconifyIcons(rawQuery, prefix = 'fluent-emoji-flat', limit = 36) {
    const en = translateIconQuery(rawQuery) || 'emotion';
    const cacheKey = `${prefix}|${en.toLowerCase()}|${limit}`;
    if (searchCache.has(cacheKey)) return searchCache.get(cacheKey);

    const params = new URLSearchParams({ query: en, limit: String(limit) });
    if (prefix && prefix !== 'all') params.set('prefix', prefix);
    const res = await fetch(`https://api.iconify.design/search?${params.toString()}`);
    if (!res.ok) throw new Error(`图标库响应异常：HTTP ${res.status}`);
    const data = await res.json();
    const icons = (Array.isArray(data?.icons) ? data.icons : []).map((full) => {
        const idx = full.indexOf(':');
        const p = idx > 0 ? full.slice(0, idx) : prefix;
        const n = idx > 0 ? full.slice(idx + 1) : full;
        return {
            ref: `iconify:${p}:${n}`,
            prefix: p,
            name: n,
            mono: MONO_ICONIFY_PREFIXES.has(p),
            url: `https://api.iconify.design/${encodeURIComponent(p)}/${encodeURIComponent(n)}.svg`,
        };
    });
    searchCache.set(cacheKey, icons);
    return icons;
}

/**
 * 校验并解析 AI 返回的图标建议：若偏好在线套系则走 Iconify 实时检索防 404，失败自动回退 Emoji
 */
export async function resolveAiIconValue(rawIcon = '', iconQuery = '', preferSource = 'emoji') {
    const cleanIcon = String(rawIcon || '').trim();
    const src = String(preferSource || 'emoji').trim();
    if (src && src !== 'emoji') {
        const q = String(iconQuery || '').trim() || cleanIcon;
        if (q) {
            try {
                const hits = await searchIconifyIcons(q, src, 4);
                if (hits.length > 0) return hits[0].ref;
            } catch { /* fallback to emoji */ }
        }
    }
    if (isIconifyRef(cleanIcon)) return cleanIcon;
    return cleanIcon || '✦';
}

/**
 * 构造外置情绪图标 DOM（兼容 Emoji、Unicode、单色/彩色 Iconify SVG、IndexedDB 贴纸与图片 URL）
 */
export function createMoodIconElement(iconVal, title = '') {
    const wrap = document.createElement('span');
    wrap.className = 'stbs-mood-ico';
    if (title) wrap.title = title;
    const val = String(iconVal || '').trim();
    if (!val) return wrap;

    const ic = parseIconifyRef(val);
    if (ic) {
        if (ic.mono) {
            const m = document.createElement('span');
            m.className = 'stbs-mood-ico-mono';
            m.style.webkitMaskImage = `url("${ic.url}")`;
            m.style.maskImage = `url("${ic.url}")`;
            wrap.appendChild(m);
        } else {
            const img = document.createElement('img');
            img.className = 'stbs-mood-ico-img';
            img.src = ic.url;
            img.alt = '';
            img.loading = 'lazy';
            img.onerror = () => { wrap.textContent = '✦'; };
            wrap.appendChild(img);
        }
        return wrap;
    }

    if (isIdbRef(val) || /^https?:\/\//i.test(val) || val.startsWith('data:image/')) {
        const img = document.createElement('img');
        img.className = 'stbs-mood-ico-img';
        img.alt = '';
        img.loading = 'lazy';
        img.onerror = () => img.remove();
        if (isIdbRef(val)) {
            const cached = resolveIdbAvatarUrl(val, (u) => { img.src = u; });
            if (cached) img.src = cached;
        } else {
            img.src = val;
        }
        wrap.appendChild(img);
        return wrap;
    }

    wrap.classList.add('stbs-mood-ico-txt');
    wrap.innerHTML = escapeHtml(val);
    return wrap;
}
