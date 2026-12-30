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
 * 采样当前酒馆/Luker 聊天卡片实际呈现的底色、渐变、字色、字体与真实明暗模式：
 * 1. 优先读取真实 #chat .mes（非系统楼层）；若在欢迎页/空对话无 .mes，则在 #chat 内做零闪烁瞬态探针采样后立刻移除
 * 2. 若 .mes 背景透明，依次回退 #chat / #sheld / --SmartThemeChatTintColor / --SmartThemeBlurTintColor / body / :root
 * 3. 与预览画布「酒馆底色」和自动日夜模式共用同一份采样结果，彻底杜绝米色等自定义 CSS 主题被误判成黑底
 */
function isChromatic(rgb) {
    if (!rgb) return false;
    return (Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b)) >= 24;
}

let hostSurfaceCache = null;
let hostSurfaceCacheAt = 0;
let hostSurfaceCacheDoc = null;

export function invalidateHostSurfaceCache() {
    hostSurfaceCache = null;
    hostSurfaceCacheAt = 0;
}

export function sampleHostChatSurface({ force = false } = {}) {
    if (!force && hostSurfaceCache && hostSurfaceCacheDoc === globalThis.document && (Date.now() - hostSurfaceCacheAt) < 250) {
        return hostSurfaceCache;
    }
    const res = {
        hasBg: false,
        bgCss: '',
        bgRgba: null,
        bgImage: '',
        wallImage: '',
        wallBgCss: '',
        wallBgImage: '',
        drawerBgRgba: null,
        backdropBlur: '',
        textColor: '',
        textRgba: null,
        borderColor: '',
        accentColor: '',
        accentRgba: null,
        fontFamily: '',
        fontSize: '',
        mode: 'dark',
    };
    if (typeof document === 'undefined' || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
        return res;
    }

    const chatEl = document.getElementById('chat');
    const sheldEl = document.getElementById('sheld');
    const rootStyle = window.getComputedStyle(document.documentElement);

    let mesEl = document.querySelector('#chat .mes:not([is_system="true"]):not(.stbs-theme-probe)')
        || document.querySelector('#chat .mes:not(.stbs-theme-probe)');
    let mesTextEl = mesEl ? mesEl.querySelector('.mes_text') : null;
    let probeEl = null;

    try {
        if (!mesEl && chatEl) {
            probeEl = document.createElement('div');
            probeEl.className = 'mes stbs-theme-probe';
            probeEl.setAttribute('is_user', 'false');
            probeEl.setAttribute('is_system', 'false');
            probeEl.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;visibility:hidden;pointer-events:none;overflow:hidden;';
            probeEl.innerHTML = '<div class="mes_block"><div class="mes_text">T</div></div>';
            chatEl.appendChild(probeEl);
            mesEl = probeEl;
            mesTextEl = probeEl.querySelector('.mes_text');
        }

        const mesStyle = mesEl ? window.getComputedStyle(mesEl) : null;
        const chatStyle = chatEl ? window.getComputedStyle(chatEl) : null;
        const sheldStyle = sheldEl ? window.getComputedStyle(sheldEl) : null;
        const bodyStyle = document.body ? window.getComputedStyle(document.body) : null;
        const drawerEl = document.querySelector('.drawer-content') || document.getElementById('top-settings-holder');
        const drawerStyle = drawerEl ? window.getComputedStyle(drawerEl) : null;
        const sendFormEl = document.getElementById('send_form');
        const sendFormStyle = sendFormEl ? window.getComputedStyle(sendFormEl) : null;
        const topBarEl = document.getElementById('top-bar') || document.getElementById('top-settings-holder');
        const topBarStyle = topBarEl ? window.getComputedStyle(topBarEl) : null;

        // 1) 真实聊天卡片层：.mes 一旦有自定义底色（哪怕是 0.46 半透黑纱玻璃）立即锁定，不被假白色 chat_tint 覆盖
        const candidates = [
            { raw: mesStyle?.backgroundColor || '', img: mesStyle?.backgroundImage || '', fromMes: true },
            { raw: chatStyle?.backgroundColor || '', img: chatStyle?.backgroundImage || '', fromMes: false },
            { raw: sheldStyle?.backgroundColor || '', img: '', fromMes: false },
            { raw: rootStyle.getPropertyValue('--SmartThemeBlurTintColor').trim(), img: '', fromMes: false },
            { raw: rootStyle.getPropertyValue('--SmartThemeChatTintColor').trim(), img: '', fromMes: false },
            { raw: bodyStyle?.backgroundColor || '', img: '', fromMes: false },
            { raw: rootStyle.backgroundColor || '', img: '', fromMes: false },
        ];

        for (const item of candidates) {
            const raw = item.raw || '';
            let parsed = raw ? parseColor(raw) : null;
            const hasGrad = Boolean(item.fromMes && item.img && item.img !== 'none' && /gradient\(/i.test(item.img));
            if ((!parsed || parsed.a < 0.08) && hasGrad) {
                const m = item.img.match(/rgba?\([^)]+\)|#[0-9a-f]{3,6}/i);
                if (m) parsed = parseColor(m[0]);
            }
            if (!parsed || parsed.a < 0.08) continue;
            res.hasBg = true;
            res.bgCss = (raw && parseColor(raw)?.a >= 0.08) ? raw : `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${parsed.a})`;
            res.bgRgba = parsed;
            res.bgImage = hasGrad ? item.img : '';
            if (item.fromMes || parsed.a >= 0.45) break;
        }

        // 2) 采样酒馆抽屉/弹窗层底色与磨砂模糊（如薄暮的 rgba(20,20,25,0.88) + blur(10px)）
        const drawerBgCand = [
            drawerStyle?.backgroundColor || '',
            rootStyle.getPropertyValue('--SmartThemeBlurTintColor').trim(),
            topBarStyle?.backgroundColor || '',
        ];
        for (const rawDb of drawerBgCand) {
            const p = parseColor(rawDb);
            if (p && p.a >= 0.42) { res.drawerBgRgba = p; break; }
        }
        const bf = drawerStyle?.backdropFilter || drawerStyle?.webkitBackdropFilter || mesStyle?.backdropFilter || '';
        if (bf && bf !== 'none' && /blur\(/i.test(bf)) res.backdropBlur = bf;

        // 3) 采样酒馆壁纸图与底层背景色/渐变（壁纸层优先，其次酒馆预设色，最后回退 body/:root）
        const wallLayers = [document.getElementById('bg1'), document.getElementById('bg_custom'), document.querySelector('.bg_custom'), sheldEl, document.body, document.documentElement];
        for (const bgEl of wallLayers) {
            if (!bgEl) continue;
            const st = window.getComputedStyle(bgEl);
            if (!res.wallImage && st?.backgroundImage && st.backgroundImage !== 'none' && /url\(/i.test(st.backgroundImage)) {
                res.wallImage = st.backgroundImage;
            }
            if (!res.wallBgImage && st?.backgroundImage && st.backgroundImage !== 'none' && /gradient\(/i.test(st.backgroundImage)) {
                res.wallBgImage = st.backgroundImage;
            }
        }
        const wallColorCand = [
            document.getElementById('bg1') ? window.getComputedStyle(document.getElementById('bg1')).backgroundColor : '',
            document.getElementById('bg_custom') ? window.getComputedStyle(document.getElementById('bg_custom')).backgroundColor : '',
            sheldEl ? window.getComputedStyle(sheldEl).backgroundColor : '',
            rootStyle.getPropertyValue('--SmartThemeChatTintColor').trim(),
            rootStyle.getPropertyValue('--SmartThemeBlurTintColor').trim(),
            drawerStyle?.backgroundColor || '',
            bodyStyle?.backgroundColor || '',
            rootStyle.backgroundColor || '',
        ];
        for (const rawWc of wallColorCand) {
            const wp = parseColor(rawWc);
            if (wp && wp.a >= 0.45) { res.wallBgCss = rawWc; break; }
        }

        const textEl = mesTextEl || chatEl || document.body;
        const textStyle = textEl ? window.getComputedStyle(textEl) : null;
        const textCandidates = [
            textStyle?.color || '',
            rootStyle.getPropertyValue('--SmartThemeBodyColor').trim(),
            bodyStyle?.color || '',
        ];
        for (const rawTx of textCandidates) {
            const p = parseColor(rawTx);
            if (p && p.a >= 0.4) {
                res.textColor = rawTx;
                res.textRgba = p;
                break;
            }
        }
        if (textStyle?.fontFamily) res.fontFamily = textStyle.fontFamily;
        if (textStyle?.fontSize) res.fontSize = textStyle.fontSize;

        // 4) 采样主题边框色与彩色强调色（精准提取如薄暮樱花粉 #eb6a9f）
        const bdCand = [
            drawerStyle?.borderColor || '',
            chatStyle?.borderColor || '',
            mesStyle?.borderColor || '',
            rootStyle.getPropertyValue('--SmartThemeBorderColor').trim(),
        ];
        for (const rawBd of bdCand) {
            const p = parseColor(rawBd);
            if (p && p.a >= 0.15) { res.borderColor = rawBd; break; }
        }
        const nameEl = mesEl?.querySelector('.name_text');
        const nameStyle = nameEl ? window.getComputedStyle(nameEl) : null;
        const acCand = [
            chatStyle?.borderColor || '',
            drawerStyle?.borderColor || '',
            sendFormStyle?.borderColor || '',
            topBarStyle?.borderBottomColor || '',
            mesStyle?.borderColor || '',
            rootStyle.getPropertyValue('--SmartThemeBorderColor').trim(),
            nameStyle?.color || '',
            rootStyle.getPropertyValue('--SmartThemeQuoteColor').trim(),
            rootStyle.getPropertyValue('--SmartThemeUnderlineColor').trim(),
        ];
        for (const rawAc of acCand) {
            const p = parseColor(rawAc);
            if (p && p.a >= 0.25 && isChromatic(p)) {
                const lum = relativeLuminance(p);
                if (lum > 0.03 && lum < 0.92) {
                    res.accentColor = rawAc;
                    res.accentRgba = p;
                    break;
                }
            }
        }

        const gradFirstColor = res.wallBgImage ? parseColor((res.wallBgImage.match(/rgba?\([^)]+\)|#[0-9a-f]{3,6}/i) || [])[0] || '') : null;
        const primaryBg = res.drawerBgRgba || res.bgRgba || (res.wallBgCss ? parseColor(res.wallBgCss) : null) || gradFirstColor;
        if (res.textRgba && res.textRgba.a >= 0.5 && primaryBg && primaryBg.a < 0.72) {
            res.mode = relativeLuminance(res.textRgba) > 0.42 ? 'dark' : 'light';
        } else if (primaryBg && primaryBg.a >= 0.35) {
            res.mode = relativeLuminance(primaryBg) < 0.36 ? 'dark' : 'light';
        } else if (res.textRgba && res.textRgba.a >= 0.4) {
            res.mode = relativeLuminance(res.textRgba) > 0.42 ? 'dark' : 'light';
        } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
            res.mode = 'light';
        } else {
            res.mode = 'dark';
        }
    } catch { /* ignore */ } finally {
        if (probeEl && probeEl.parentNode) probeEl.remove();
    }
    hostSurfaceCache = res;
    hostSurfaceCacheAt = Date.now();
    hostSurfaceCacheDoc = globalThis.document;
    return res;
}

/**
 * 自动探测当前酒馆/Luker 页面实际是深色还是浅色模式
 * @returns {'dark' | 'light'}
 */
export function detectHostThemeMode() {
    return sampleHostChatSurface().mode;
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
    if (isMainModal && typeof document !== 'undefined' && document.querySelector('.stbs-av-lightbox-mask, .stbs-lb-mask, #stbs-qdrawer-mask, .stbs-csel-portal, #ll-overlay, .ll-dlg-mask, .ll-csel-menu')) {
        return true;
    }
    return false;
}

/**
 * 轻打扰两段式确认删除：
 * - 首次点击进入红色确认态（不弹原生 confirm，不遮挡视野）
 * - 再次点击执行删除；点击页面别处、按 Esc 或 3.5 秒超时自动静默复位
 */
export function bindSoftConfirm(btn, onConfirm, { confirmText = '确认？', timeoutMs = 3500 } = {}) {
    if (!btn || typeof onConfirm !== 'function') return;
    let armed = false;
    let timer = null;
    let origHtml = '';
    let origTitle = '';

    const disarm = () => {
        if (!armed) return;
        armed = false;
        if (timer) { clearTimeout(timer); timer = null; }
        btn.classList.remove('stbs-soft-confirm');
        btn.innerHTML = origHtml;
        if (origTitle) btn.title = origTitle; else btn.removeAttribute('title');
        document.removeEventListener('pointerdown', onOutside, true);
        document.removeEventListener('keydown', onEsc, true);
    };
    const onOutside = (ev) => {
        if (btn.contains(ev.target)) return;
        disarm();
    };
    const onEsc = (ev) => {
        if (ev.key === 'Escape') {
            ev.stopPropagation();
            disarm();
        }
    };

    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (btn.disabled) return;
        if (!armed) {
            armed = true;
            origHtml = btn.innerHTML;
            origTitle = btn.title || '';
            btn.classList.add('stbs-soft-confirm');
            const isIcon = btn.classList.contains('stbs-row-ico');
            btn.textContent = isIcon ? '确认' : confirmText;
            btn.title = '再次点击确认，点击别处取消';
            document.addEventListener('pointerdown', onOutside, true);
            document.addEventListener('keydown', onEsc, true);
            timer = setTimeout(disarm, timeoutMs);
            return;
        }
        disarm();
        onConfirm(e);
    });
}

function extractBalancedJson(str) {
    let start = -1;
    let openCh = '';
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch === '{' || ch === '[') { start = i; openCh = ch; break; }
    }
    if (start < 0) return '';
    const stack = [openCh === '{' ? '}' : ']'];
    let inStr = false;
    let esc = false;
    for (let i = start + 1; i < str.length; i++) {
        const ch = str[i];
        if (inStr) {
            if (esc) { esc = false; continue; }
            if (ch === '\\') { esc = true; continue; }
            if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{') stack.push('}');
        else if (ch === '[') stack.push(']');
        else if (ch === '}' || ch === ']') {
            if (stack.length && stack[stack.length - 1] === ch) stack.pop();
            if (stack.length === 0) return str.slice(start, i + 1);
        }
    }
    return str.slice(start);
}

function sanitizeJsonText(str) {
    let out = '';
    let inStr = false;
    let esc = false;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (inStr) {
            if (esc) { out += ch; esc = false; continue; }
            if (ch === '\\') {
                const next = str[i + 1];
                const isValidEsc = next && (
                    '"\\/bfnrt'.includes(next)
                    || (next === 'u' && /^[0-9a-fA-F]{4}/.test(str.slice(i + 2, i + 6)))
                );
                if (isValidEsc) { out += ch; esc = true; }
                else { out += '\\\\'; }
                continue;
            }
            if (ch === '"') { inStr = false; out += ch; continue; }
            if (ch === '\n') { out += '\\n'; continue; }
            if (ch === '\r') { out += '\\r'; continue; }
            if (ch === '\t') { out += '\\t'; continue; }
            out += ch;
        } else {
            if (ch === '"') inStr = true;
            out += ch;
        }
    }
    return out.replace(/,\s*([}\]])/g, '$1');
}

function repairTruncatedJson(str) {
    const stack = [];
    let inStr = false;
    let esc = false;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (inStr) {
            if (esc) { esc = false; continue; }
            if (ch === '\\') { esc = true; continue; }
            if (ch === '"') inStr = false;
            continue;
        }
        if (ch === '"') inStr = true;
        else if (ch === '{') stack.push('}');
        else if (ch === '[') stack.push(']');
        else if ((ch === '}' || ch === ']') && stack.length && stack[stack.length - 1] === ch) stack.pop();
    }
    let repaired = str.replace(/,\s*$/, '');
    if (inStr) repaired += '"';
    repaired = repaired.replace(/,\s*([}\]])/g, '$1');
    while (stack.length) repaired += stack.pop();
    return repaired;
}

/**
 * 稳健解析大模型返回的 JSON（兼容 <think> 思考块、Markdown 围栏、裸换行、尾逗号与轻微截断）
 */
export function parseJsonLoose(raw) {
    const cleaned = String(raw || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/<think>[\s\S]*$/gi, '')
        .trim();
    if (!cleaned) return null;
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = (fenced ? fenced[1] : cleaned).trim();
    const candidates = [body];
    const balanced = extractBalancedJson(body);
    if (balanced && balanced !== body) candidates.push(balanced);
    for (const c of candidates) {
        try { return JSON.parse(c); } catch { /* next */ }
        const san = sanitizeJsonText(c);
        try { return JSON.parse(san); } catch { /* next */ }
        try { return JSON.parse(repairTruncatedJson(san)); } catch { /* next */ }
    }
    return null;
}
