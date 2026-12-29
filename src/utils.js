/**
 * ST-BubbleSkin · 通用工具库
 * - 确定性 FNV-1a 32位哈希
 * - 姓名规范化与未知角色识别
 * - Slack / Notion 通行规则头像取字
 * - WCAG 2.1 对比度检查与背景亮度自动日夜识别
 */

const UNKNOWN_NAMES = new Set([
    '',
    '?', '??', '???', '？', '？？', '？？？',
    '未知', '未知人物', '未知角色', '陌生人', '路人', '路人甲', '路人乙', '路人丙',
    '神秘人', '黑衣人', '蒙面人', '某人', '旁人', '众人', '人群', '声音', '画外音',
    'unknown', 'anonymous', 'anon', 'stranger', 'npc', 'someone', '???', 'n/a', 'none', 'null',
]);

/**
 * 确定性 32 位 FNV-1a 哈希（跨平台、跨会话完全一致）
 * @param {string} input
 * @param {number} [seed=0x811c9dc5]
 * @returns {number} 无符号 32 位整数
 */
export function hashString(input, seed = 0x811c9dc5) {
    const str = String(input ?? '');
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    // 再做一次 Murmur 终结混合，改善短中文词分布均匀性
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    return h >>> 0;
}

/**
 * 全角转半角 + 清理首尾空白
 */
export function toHalfWidth(str) {
    return String(str ?? '').replace(/[\uFF01-\uFF5E]/g, (ch) =>
        String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
    ).replace(/\u3000/g, ' ');
}

/**
 * 规范化角色姓名（用于哈希与映射查找）：
 * - 去除首尾空白、全半角统一、合并连续空白
 * - 剥离末尾括号状态附注，如 "林晚（轻笑）" / "林晚(小声)" -> "林晚"
 * - 剥离多余包裹引号与末尾冒号
 * - 拉丁字母统一小写
 */
export function normalizeName(rawName) {
    let s = toHalfWidth(String(rawName ?? '')).trim();
    if (!s) return '';
    // 去掉首尾书名号/引号/方括号
    s = s.replace(/^["'“”‘’「」『』【】\[\]<>《》]+|["'“”‘’「」『』【】\[\]<>《》:：]+$/g, '').trim();
    // 去掉尾部括号附注（保留括号前主体；如果括号外为空则保留原内容）
    const stripped = s.replace(/\s*[\(（][^\)）]{1,24}[\)）]\s*$/u, '').trim();
    if (stripped) s = stripped;
    s = s.replace(/\s+/g, ' ').trim();
    return s.toLowerCase();
}

/**
 * 用于展示的干净角色名（保留大小写，但去掉首尾多余标点）
 */
export function cleanDisplayName(rawName) {
    const s = String(rawName ?? '').trim()
        .replace(/^["'“”‘’「」『』【】\[\]]+|["'“”‘’「」『』【】\[\]:：]+$/g, '')
        .trim();
    return s || '未知';
}

/**
 * 判断是否属于“未知角色”（不参与姓名哈希，按消息内出现顺序临时分配）
 */
export function isUnknownName(rawName) {
    const norm = normalizeName(rawName);
    if (!norm) return true;
    if (UNKNOWN_NAMES.has(norm)) return true;
    if (/^[?？\*\.…\-_~]+$/.test(norm)) return true;
    if (/^(路人|陌生人|未知|神秘人|群众|士兵|侍卫|店员|npc)\s*[a-z0-9甲乙丙丁一二三四五六七八九十]*$/i.test(norm)) {
        return true;
    }
    return false;
}

/**
 * 头像取字（参考 Slack / Notion / Discord 通行规则）：
 * - 跳过标点与空白
 * - 含 CJK 汉字/假名/谚文：取第一个有效文字（复姓同样取首字）
 * - 纯拉丁词：单词取首字母大写；多词取首词首字母 + 末词首字母大写
 * - 全空或无有效文字：返回 "?"
 */
export function getAvatarGlyph(rawName) {
    const s = cleanDisplayName(rawName);
    if (!s || isUnknownName(s)) {
        // 如果是具体如 "路人甲" 仍给 "?" 或首字？未知角色统一 "?" 更清晰
        return '?';
    }
    // 跳过标点找第一个有效文字或字母数字
    const cjkMatch = s.match(/[\u4E00-\u9FFF\u3400-\u4DBF\u3040-\u30FF\uAC00-\uD7AF]/u);
    if (cjkMatch) {
        return cjkMatch[0];
    }
    // 拉丁 / 字母数字分词
    const words = s
        .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
        .trim()
        .split(/\s+/)
        .map((w) => w.replace(/^['-]+|['-]+$/g, ''))
        .filter(Boolean);

    if (words.length === 0) return '?';
    if (words.length === 1) {
        return Array.from(words[0])[0].toUpperCase();
    }
    const first = Array.from(words[0])[0].toUpperCase();
    const last = Array.from(words[words.length - 1])[0].toUpperCase();
    return `${first}${last}`;
}

/**
 * 解析颜色字符串为 { r, g, b, a }（支持 #rgb / #rrggbb / rgb() / rgba()）
 */
export function parseColor(colorStr) {
    if (!colorStr || typeof colorStr !== 'string') return null;
    const s = colorStr.trim();
    const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hexMatch) {
        let hex = hexMatch[1];
        if (hex.length === 3) {
            hex = hex.split('').map((c) => c + c).join('');
        }
        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
            a: 1,
        };
    }
    const rgbMatch = s.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
    if (rgbMatch) {
        return {
            r: Math.min(255, Math.max(0, Number(rgbMatch[1]))),
            g: Math.min(255, Math.max(0, Number(rgbMatch[2]))),
            b: Math.min(255, Math.max(0, Number(rgbMatch[3]))),
            a: rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1,
        };
    }
    return null;
}

/**
 * 计算 WCAG 2.1 相对亮度 [0, 1]
 */
export function relativeLuminance(rgb) {
    if (!rgb) return 0;
    const conv = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * conv(rgb.r) + 0.7152 * conv(rgb.g) + 0.0722 * conv(rgb.b);
}

/**
 * 计算两种颜色的 WCAG 对比度（1 ~ 21）
 */
export function contrastRatio(colorA, colorB) {
    const a = typeof colorA === 'string' ? parseColor(colorA) : colorA;
    const b = typeof colorB === 'string' ? parseColor(colorB) : colorB;
    if (!a || !b) return null;
    const l1 = relativeLuminance(a);
    const l2 = relativeLuminance(b);
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
}

/**
 * 自动探测当前酒馆/Luker 页面实际是深色还是浅色模式：
 * 1. 优先测 #chat / #sheld / body 的不透明背景色亮度
 * 2. 若皮肤使用透明底 + 壁纸图，则读取正文文字颜色 / --SmartThemeBodyColor 亮度反推（亮字=深色皮，暗字=浅色皮）
 * 3. 最后回退系统 prefers-color-scheme
 * @returns {'dark' | 'light'}
 */
export function detectHostThemeMode() {
    const candidates = [
        document.getElementById('chat'),
        document.getElementById('sheld'),
        document.body,
        document.documentElement,
    ].filter(Boolean);

    for (const el of candidates) {
        const style = window.getComputedStyle(el);
        const bg = parseColor(style.backgroundColor);
        if (bg && bg.a >= 0.45) {
            return relativeLuminance(bg) < 0.36 ? 'dark' : 'light';
        }
    }

    // 透明壁纸皮肤：优先用文字颜色亮度反推（避免暗色壁纸+浅色系统误判）
    try {
        const rootStyle = window.getComputedStyle(document.documentElement);
        const themeVar = rootStyle.getPropertyValue('--SmartThemeBodyColor').trim();
        const varColor = parseColor(themeVar);
        if (varColor && varColor.a >= 0.4) {
            return relativeLuminance(varColor) > 0.42 ? 'dark' : 'light';
        }
        for (const el of candidates) {
            const fg = parseColor(window.getComputedStyle(el).color);
            if (fg && fg.a >= 0.4) {
                return relativeLuminance(fg) > 0.42 ? 'dark' : 'light';
            }
        }
    } catch { /* ignore */ }

    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
        return 'light';
    }
    return 'dark';
}

/**
 * 转义 HTML 特殊字符
 */
export function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * 简单深拷贝（JSON 安全）
 */
export function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
}

/**
 * 判断按 Esc 时是否应忽略关闭面板（保护中文输入法取消未上屏候选词、输入框编辑与顶层子浮层）
 */
export function shouldIgnoreEscClose(e, { isMainModal = false } = {}) {
    if (!e || e.key !== 'Escape') return true;
    if (e.isComposing || e.keyCode === 229) return true;
    const isEditable = (el) => {
        if (!el || typeof el !== 'object') return false;
        const tag = String(el.tagName || '').toUpperCase();
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
    };
    if (isEditable(e.target) || (typeof document !== 'undefined' && isEditable(document.activeElement))) {
        return true;
    }
    if (isMainModal && typeof document !== 'undefined' && document.querySelector('.stbs-av-lightbox-mask')) {
        return true;
    }
    return false;
}
