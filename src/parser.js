/**
 * ST-BubbleSkin · 多规则分组解析器 + DOM 原位包裹渲染引擎
 *
 * 核心保障：
 * 1. 不劫持酒馆原生 Markdown 渲染，不修改原始 chat[msgId].mes
 * 2. 跳过 pre/code/details/script/style 与非标记节点，100% 保留生图插件 <img data-ld-hash> 及旁白 DOM
 * 3. 同时支持：
 *    - 块级规则：[[BUBBLE|type=...|name=...|mood=...]] ... [[END]] 及兼容 <<BUBBLE|...>> ... <<END>>
 *    - 分组单行/行内兼容规则（对白组 + 心声组，可自由开关、自定义多条规则同时生效）
 *    - 流式未闭合气泡与半截开始行静默占位，不丢正文、不闪源码
 */

import {
    cleanDisplayName,
    getAvatarGlyph,
    isUnknownName,
    normalizeName,
    toHalfWidth,
    sampleHostChatSurface,
} from './utils.js';
import { getSettings, getSTContext } from './settings.js';
import { resolveCharacterVisual, resolveMoodBucket, getEffectiveMoodShape } from './palettes.js';
import { resolveGender, scheduleGenderInference } from './gender.js';
import { resolveBubbleMotion } from './motion.js';
import { resolveCanonicalName, scheduleAliasInference, resolveAvatarImageUrl } from './aliases.js';
import { resolveProfileForBubble } from './profiles.js';
import { isIdbRef, resolveIdbAvatarUrl } from './avatar-store.js';
import { resolveMoodIcon, createMoodIconElement } from './mood-icons.js';

/** 绝不穿透解析的标签（保护代码块、思维链、脚本、iframe、MVU 状态栏、前端卡片与已渲染气泡） */
const SKIP_TAGS = new Set([
    'PRE', 'CODE', 'SCRIPT', 'STYLE', 'TEXTAREA', 'DETAILS', 'SUMMARY', 'SVG',
    'IFRAME', 'OBJECT', 'EMBED', 'CANVAS', 'VIDEO', 'AUDIO', 'FORM', 'TABLE',
    'BUTTON', 'INPUT', 'SELECT', 'HR', 'SECTION', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'NAV',
]);

const PROTECTED_DESC_SEL = 'iframe, script, style, canvas, svg, table, form, details, pre, code, img[data-ld-hash], video, audio, object, embed';
const MVU_OR_HTML_LINE_RE = /^\s*(?:<!--|<UpdateVariable\b|<\/?VariableEdit\b|<\/?div\b|<\/?style\b|<\/?script\b|<\/?iframe\b|<!DOCTYPE\b|<html\b)/i;

/** 单条消息的渲染记忆：上一拍的气泡指纹与已渲染文本签名，用于抑制重绘闪动 */
const renderMemory = new WeakMap();

function shortHash(str) {
    const s = String(str ?? '');
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
}

function parseTypeWordSet(raw) {
    return new Set(
        String(raw || '')
            .split(/[,，、;；|\s]+/)
            .map((x) => toHalfWidth(x).trim().toLowerCase())
            .filter(Boolean),
    );
}

/**
 * 解析块头属性串，如 `type=对白|name=林晚|mood=温柔`
 * 支持按当前块规则自定义的对白/心声类型词匹配，兼顾全半角分隔符
 */
export function parseHeaderAttrs(attrStr, blockRule = null) {
    const raw = String(attrStr || '').trim();
    const parts = raw.split(/[|｜]/).map((s) => s.trim()).filter(Boolean);
    const map = {};
    for (const part of parts) {
        const eq = part.search(/[=＝]/);
        if (eq > 0) {
            const k = toHalfWidth(part.slice(0, eq)).trim().toLowerCase();
            const v = part.slice(eq + 1).trim();
            map[k] = v;
        }
    }
    const rawType = toHalfWidth(map.type || map.kind || map.t || '').trim().toLowerCase();
    const customDlg = blockRule?.dialogueTypes ? parseTypeWordSet(blockRule.dialogueTypes) : null;
    const customTht = blockRule?.thoughtTypes ? parseTypeWordSet(blockRule.thoughtTypes) : null;
    let type = 'dialogue';
    if (/^(旁白|叙述|叙事|narration|narrator)$/.test(rawType)) {
        type = 'narration';
    } else if (customTht && customTht.size > 0 && customTht.has(rawType)) {
        type = 'thought';
    } else if (customDlg && customDlg.size > 0 && customDlg.has(rawType)) {
        type = 'dialogue';
    } else if (/^(心声|内心|独白|心理|想法|思绪|thought|inner|mind)$/.test(rawType)) {
        type = 'thought';
    } else if (/^(对白|对话|说话|台词|speech|dialogue|say)$/.test(rawType)) {
        type = 'dialogue';
    }

    const name = map.name || map.speaker || map.char || map.n || '';
    const mood = map.mood || map.emotion || map.emo || map.m || '';
    return { type, name, mood };
}

let lastRuleFingerprint = '';
let lastCompiledRules = null;

/**
 * 编译当前启用的所有规则组（带指纹缓存，流式渲染零重复 new RegExp）
 */
export function compileActiveRules(ruleGroups) {
    const groups = ruleGroups || getSettings().ruleGroups || {};
    const fp = JSON.stringify(groups);
    if (lastCompiledRules && fp === lastRuleFingerprint) {
        return lastCompiledRules;
    }
    const blocks = [];
    for (const r of (groups.blockRules || [])) {
        if (!r || !r.enabled || !r.openPattern || !r.closePattern) continue;
        try {
            blocks.push({
                ...r,
                openRe: new RegExp(r.openPattern, 'u'),
                closeRe: new RegExp(r.closePattern, 'u'),
            });
        } catch (err) {
            console.warn('[ST-BubbleSkin] 块规则正则无效，已跳过:', r.name, err);
        }
    }

    const singles = [];
    const pushSingle = (list, fixedType) => {
        for (const r of (list || [])) {
            if (!r || !r.enabled || !r.pattern) continue;
            try {
                singles.push({
                    ...r,
                    fixedType,
                    re: new RegExp(r.pattern, 'u'),
                });
            } catch (err) {
                console.warn('[ST-BubbleSkin] 单行规则正则无效，已跳过:', r.name, err);
            }
        }
    };
    pushSingle(groups.dialogueRules, 'dialogue');
    pushSingle(groups.thoughtRules, 'thought');

    lastRuleFingerprint = fp;
    lastCompiledRules = { blocks, singles };
    return lastCompiledRules;
}

/**
 * 检测文本是否是“流式输出到一半的未闭合开始标记”
 */
function isPartialOpenLine(trimmedText) {
    if (!trimmedText) return false;
    return (
        /^\[{1,2}BUBBLE(?:\|[^\]]*)?$/i.test(trimmedText) ||
        /^<{1,2}BUBBLE(?:\|[^>]*)?$/i.test(trimmedText) ||
        /^\[{1,2}END?\]?$/i.test(trimmedText) ||
        /^<{1,2}END?>?$/i.test(trimmedText)
    );
}

/**
 * 检测某逻辑项是否为独立 HTML 标签包裹行（如 <q> 对白 或 <em>/<i> 斜体心声）
 */
function extractStandaloneTagText(item, tagSet) {
    if (!item) return null;
    const matchEl = (el) => el && el.nodeType === Node.ELEMENT_NODE && tagSet.has(el.tagName);
    if (item.kind === 'node') {
        const el = item.node;
        if (matchEl(el)) return (el.textContent || '').trim() || null;
        if (el.nodeType === Node.ELEMENT_NODE && el.tagName === 'P') {
            const meaningful = Array.from(el.childNodes).filter((n) =>
                !(n.nodeType === Node.TEXT_NODE && !n.nodeValue.trim()),
            );
            if (meaningful.length === 1 && matchEl(meaningful[0])) {
                return (meaningful[0].textContent || '').trim() || null;
            }
        }
        return null;
    }
    if (item.kind === 'inline-line') {
        const meaningful = (item.nodes || []).filter((n) =>
            !(n.nodeType === Node.TEXT_NODE && !n.nodeValue.trim()),
        );
        if (meaningful.length === 1 && matchEl(meaningful[0])) {
            return (meaningful[0].textContent || '').trim() || null;
        }
    }
    return null;
}

const Q_TAGS = new Set(['Q']);
const EM_TAGS = new Set(['EM', 'I']);

/**
 * 流式输出时识别未闭合的单行对白/心声开头（提前成泡追字，不闪源码）
 */
function matchStreamingPartialSingle(trimmed) {
    if (!trimmed) return null;
    const m = trimmed.match(/^[【\[<＜](对话|对白|说话|台词|talk|心声|内心|独白|心理|想法|thought|inner)[|｜丨]([^|｜丨】\]>＞\r\n]{1,36})[|｜丨]([\s\S]*)$/i);
    if (!m) return null;
    const kindWord = m[1].toLowerCase();
    const isThought = /^(心声|内心|独白|心理|想法|thought|inner)$/.test(kindWord);
    const rest = m[3] || '';
    // 若第 3 段还包含竖线，拆成 mood|body
    const pipeIdx = rest.search(/[|｜丨]/);
    let mood = '';
    let body = rest;
    if (pipeIdx > 0 && pipeIdx <= 12) {
        mood = rest.slice(0, pipeIdx).trim();
        body = rest.slice(pipeIdx + 1);
    }
    body = body.replace(/[】\]>＞]\s*$/, '');
    if (!body.trim()) return null;
    return { type: isThought ? 'thought' : 'dialogue', name: m[2].trim(), mood, body };
}

/**
 * 行内混排提取：把「旁白 + 对白/心声」混在同一行的文本拆成有序片段
 */
function extractInlineSegments(lineText, compiled, fallbackSpeaker = '') {
    if (!lineText || !lineText.trim()) return null;
    const hasCjkQ = compiled.singles.some((s) => s.id === 'builtin-dlg-quote-cjk');
    const hasDblQ = compiled.singles.some((s) => s.id === 'builtin-dlg-quote-double');
    const parts = [];
    const inlineRe = /([【\[<＜](?:对话|对白|说话|台词|talk|心声|内心|独白|心理|想法|thought|inner)[|｜丨][^】\]>＞\r\n]+[】\]>＞]|[「『][^」』\r\n]{2,}[」』]|[“"]{1,2}[^”"\r\n]{2,}[”"]{1,2})/gi;
    let last = 0;
    let hitCount = 0;
    let m;

    while ((m = inlineRe.exec(lineText)) !== null) {
        const tok = m[0];
        let hit = null;
        if (/^[【\[<＜]/.test(tok)) {
            hit = matchSingleRule(tok, compiled);
        } else if (/^[「『]/.test(tok) && hasCjkQ) {
            const inner = tok.slice(1, -1).trim();
            if (inner) hit = { type: 'dialogue', name: '', mood: '', body: inner };
        } else if (/^[“"]/.test(tok) && hasDblQ) {
            const inner = tok.replace(/^[“"]{1,2}|[”"]{1,2}$/g, '').trim();
            if (inner) hit = { type: 'dialogue', name: '', mood: '', body: inner };
        }
        if (!hit) continue;

        const before = lineText.slice(last, m.index).trim();
        // 如果引号前紧挨着「林晚道：」「沈砚笑道：」尝试顺手提取说话人姓名
        let speaker = hit.name || fallbackSpeaker;
        if (!hit.name && before) {
            const sp = before.match(/(?:^|[，,。！？!?；;、\s])([\u4e00-\u9fff]{2,4}?)(?:微微笑道|轻声说道|冷声道|低声道|笑着说|开口道|说道|问道|笑道|低语|冷哼|叹道|答道|喊道|道|说)\s*[:：，,]?$/);
            if (sp) speaker = sp[1];
        }
        if (before) parts.push({ kind: 'narration', text: before });
        parts.push({ kind: 'bubble', type: hit.type, name: speaker, mood: hit.mood || '', body: hit.body });
        hitCount++;
        last = m.index + tok.length;
    }
    if (hitCount === 0) return null;
    const after = lineText.slice(last).trim();
    if (after) parts.push({ kind: 'narration', text: after });
    return parts;
}

/**
 * 快速预检一个 DOM 子树是否可能命中任何启用规则
 */
function mightContainMarker(text, compiled, containerEl = null) {
    if (containerEl && containerEl.querySelector) {
        if (compiled.singles.some((s) => s.id === 'builtin-dlg-quote-double') && containerEl.querySelector('q')) {
            return true;
        }
        if (compiled.singles.some((s) => s.id === 'builtin-tht-asterisk') && containerEl.querySelector('em, i')) {
            return true;
        }
    }
    if (!text || !text.trim()) return false;
    if (getSettings().inlineExtract !== false && /[“"「『]|(?:对话|对白|心声|内心)[|｜丨]/.test(text)) {
        return true;
    }
    // 块开始/结束及单行压缩块预检
    for (const b of compiled.blocks) {
        const lines = text.split(/\r?\n/);
        for (const ln of lines) {
            const t = ln.trim();
            if (!t) continue;
            if (b.openRe.test(t) || b.closeRe.test(t) || isPartialOpenLine(t) || matchInlineBlockLine(t, compiled)) return true;
        }
    }
    // 单行规则预检
    for (const s of compiled.singles) {
        const lines = text.split(/\r?\n/);
        for (const ln of lines) {
            if (s.re.test(ln.trim())) return true;
        }
    }
    return false;
}

/**
 * 将「人话模板」（如 <对话|{name}|{text}> 或 【言|{name}|{mood}|{text}】）
 * 自动编译为带全半角/错括号容错的正则规则对象（零正则门槛！）
 */
export function compileHumanTemplateToRule(templateStr, name = '') {
    const raw = String(templateStr || '').trim();
    if (!raw || /[\r\n]/.test(raw)) {
        throw new Error('人话模板不能为空，且必须为单行');
    }
    const tokens = [];
    const tokenRe = /\{(name|mood|text)\}/g;
    let m;
    while ((m = tokenRe.exec(raw)) !== null) {
        tokens.push({ key: m[1], index: m.index, len: m[0].length });
    }
    if (!tokens.some((t) => t.key === 'text')) {
        throw new Error('模板必须包含 {text} 占位符（{name} 和 {mood} 可选）');
    }
    const seen = new Set();
    for (const t of tokens) {
        if (seen.has(t.key)) throw new Error(`占位符 {${t.key}} 只能出现一次`);
        seen.add(t.key);
    }

    // 把字面分隔符转为全半角宽容正则片段
    const escapeLiteralForgiving = (lit, isTrailing) => {
        let out = '';
        for (let i = 0; i < lit.length; i++) {
            const ch = lit[i];
            if (ch === '|' || ch === '｜' || ch === '丨') out += '[|｜丨]';
            else if (ch === '<' || ch === '＜') out += '[<＜]';
            else if (ch === '>' || ch === '＞') out += (isTrailing && i === lit.length - 1 ? '[>＞\\]】]?' : '[>＞]');
            else if (ch === '【' || ch === '[') out += '[【\\[]';
            else if (ch === '】' || ch === ']') out += (isTrailing && i === lit.length - 1 ? '[】\\]>]?' : '[】\\]]');
            else if (ch === ':' || ch === '：') out += '[:：]';
            else if (ch === '(' || ch === '（') out += '[\\(（]';
            else if (ch === ')' || ch === '）') out += '[\\)）]';
            else if (/\s/.test(ch)) out += '\\s*';
            else out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        }
        return out;
    };

    let regexStr = '^\\s*';
    let cursor = 0;
    let nameGroup = 0;
    let moodGroup = 0;
    let bodyGroup = 0;
    let groupIdx = 0;

    tokens.forEach((t, idx) => {
        const before = raw.slice(cursor, t.index);
        if (idx === 0 && !before) {
            throw new Error('模板开头必须有前缀符号或关键词（不能直接以占位符开头）');
        }
        if (idx > 0 && !before) {
            throw new Error('两个相邻占位符之间必须有分隔符（如 |、: 或括号）');
        }
        regexStr += escapeLiteralForgiving(before, false);
        groupIdx++;
        if (t.key === 'name') {
            nameGroup = groupIdx;
            regexStr += '([^\\r\\n|｜丨>＞\\]】]{1,36})';
        } else if (t.key === 'mood') {
            moodGroup = groupIdx;
            regexStr += '([^\\r\\n|｜丨>＞\\]】]{1,12})';
        } else {
            bodyGroup = groupIdx;
            regexStr += '([\\s\\S]+?)';
        }
        cursor = t.index + t.len;
    });

    const after = raw.slice(cursor);
    regexStr += escapeLiteralForgiving(after, true);
    regexStr += '\\s*$';

    // 验证生成的正则合法
    new RegExp(regexStr, 'u');

    return {
        id: `tpl-${Date.now().toString(36)}`,
        name: String(name || `模板 ${raw}`).trim().slice(0, 40),
        enabled: true,
        builtin: false,
        pattern: regexStr,
        humanTemplate: raw,
        nameGroup,
        moodGroup,
        bodyGroup,
        desc: `由人话模板自动生成：${raw}`,
    };
}

/** 拦截模型偶发原样复读的提示词样例占位符，避免渲染出假气泡 */
const PLACEHOLDER_NAMES = new Set(['角色姓名', '角色名', '姓名', 'character name', 'name']);
const PLACEHOLDER_BODIES = new Set(['内容', '台词内容', '台词', '心声内容', '心理活动', '正文', 'line', 'thought', 'text']);

/**
 * 容错：模型偷懒把标准多行块压成同一行输出，如 [[BUBBLE|type=对白|name=林晚|mood=警觉]]正文[[END]]
 */
function matchInlineBlockLine(trimmedText, compiled) {
    if (!trimmedText || !compiled.blocks.length) return null;
    for (const b of compiled.blocks) {
        let m = null;
        if (b.id === 'builtin-block-brackets') {
            m = trimmedText.match(/^\[\[BUBBLE\|([^\]\r\n]+)\]\]([\s\S]*?)\[\[END\]\]$/i);
        } else if (b.id === 'builtin-block-angle') {
            m = trimmedText.match(/^<<BUBBLE\|([^>\r\n]+)>>([\s\S]*?)<<END>>$/i);
        }
        if (m) {
            const attrs = parseHeaderAttrs(m[1] || '', b);
            return { blockRule: b, ruleId: b.id, ruleName: b.name, ...attrs, body: (m[2] || '').trim() };
        }
    }
    return null;
}

/**
 * 尝试匹配一条单行规则（对白组或心声组）
 */
function matchSingleRule(trimmedText, compiled) {
    const inlineBlk = matchInlineBlockLine(trimmedText, compiled);
    if (inlineBlk) return inlineBlk;
    for (const rule of compiled.singles) {
        const m = trimmedText.match(rule.re);
        if (!m) continue;
        const name = rule.nameGroup > 0 ? (m[rule.nameGroup] || '').trim() : '';
        const mood = rule.moodGroup > 0 ? (m[rule.moodGroup] || '').trim() : '';
        const body = rule.bodyGroup > 0 ? (m[rule.bodyGroup] || '').trim() : '';
        if (!body && !name) continue;
        if (PLACEHOLDER_NAMES.has(name.toLowerCase()) && PLACEHOLDER_BODIES.has(body.toLowerCase())) {
            continue;
        }
        return {
            ruleId: rule.id,
            ruleName: rule.name,
            type: rule.fixedType,
            name,
            mood,
            body,
        };
    }
    return null;
}

/**
 * 尝试匹配块开始行
 */
function matchBlockOpen(trimmedText, compiled) {
    for (const b of compiled.blocks) {
        const m = trimmedText.match(b.openRe);
        if (m) {
            const attrs = parseHeaderAttrs(m[1] || '', b);
            return { blockRule: b, ...attrs };
        }
    }
    return null;
}

/**
 * 尝试匹配块结束行
 */
function matchBlockClose(trimmedText, blockRule, compiled) {
    if (blockRule && blockRule.closeRe.test(trimmedText)) return true;
    for (const b of compiled.blocks) {
        if (b.closeRe.test(trimmedText)) return true;
    }
    return false;
}

/**
 * 判断一个容器元素（如 <p>）能否安全拆成按 <br> / \n 分割的逻辑行
 * 注意：仅对纯文本/内联元素构成的段落拆分，跳过含特殊块级或媒体组件的节点
 */
function splitElementToLogicalLines(el) {
    const lines = [];
    let currentNodes = [];

    const flush = () => {
        // 去掉空行？保留仅包含空白文本节点的行以便正文分段，但标记行用 trimmed 判断
        if (currentNodes.length > 0) {
            lines.push({ kind: 'inline-line', nodes: currentNodes });
            currentNodes = [];
        }
    };

    const children = Array.from(el.childNodes);
    for (const child of children) {
        if (child.nodeType === Node.ELEMENT_NODE && child.tagName === 'BR') {
            flush();
            continue;
        }
        if (child.nodeType === Node.TEXT_NODE && child.nodeValue.includes('\n')) {
            const parts = child.nodeValue.split(/\r?\n/);
            parts.forEach((part, idx) => {
                if (part.length > 0) {
                    currentNodes.push(document.createTextNode(part));
                }
                if (idx < parts.length - 1) {
                    flush();
                }
            });
            continue;
        }
        currentNodes.push(child);
    }
    flush();
    return lines;
}

/**
 * 从逻辑项提取纯文本（用于匹配标记行）
 */
function getItemText(item) {
    if (item.kind === 'node') {
        return item.node.textContent || '';
    }
    return item.nodes.map((n) => n.textContent || '').join('');
}

/**
 * 将逻辑项还原成可插入 DOM 的节点（原位移动已有节点，绝不销毁重写）
 */
function itemToDomNode(item, asParagraph = true) {
    if (item.kind === 'node') {
        return item.node;
    }
    if (asParagraph) {
        const p = document.createElement('p');
        p.className = 'stbs-p';
        for (const n of item.nodes) p.appendChild(n);
        return p;
    }
    const frag = document.createDocumentFragment();
    for (const n of item.nodes) frag.appendChild(n);
    return frag;
}

/**
 * 判断某节点是否已经是气泡、生图浮层或需跳过保护的节点
 */
function isProtectedNode(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = node.tagName || '';
    if (SKIP_TAGS.has(tag) || tag.includes('-')) return true;
    if (node.classList?.contains('stbs-bubble') || node.classList?.contains('stbs-pending')) return true;
    if (node.id && (node.id.startsWith('ld-') || /mvu|status|th-render/i.test(node.id))) return true;
    const cls = typeof node.className === 'string' ? node.className : '';
    if (cls && /\b(?:TH-|mvu|mes_reasoning|custom-|status[-_]?bar)/i.test(cls)) return true;
    // 带样式/类名/属性的非标准正文 DIV（第三方前端卡 / MVU 状态面板）一律原地保护，绝不拆解
    if (tag === 'DIV' && (cls || node.id || node.getAttribute?.('style'))) return true;
    if (typeof node.querySelector === 'function' && node.querySelector(PROTECTED_DESC_SEL)) return true;
    return false;
}

/**
 * 将单行文本中的轻 Markdown（**粗体** / *斜体* / ~~删除线~~）安全转为真实 DOM 节点
 */
function appendInlineRichText(container, rawText) {
    const str = String(rawText ?? '');
    const re = /(\*\*[^*\r\n]+?\*\*|~~[^~\r\n]+?~~|\*[^*\r\n]+?\*)/g;
    let last = 0;
    let m;
    while ((m = re.exec(str)) !== null) {
        if (m.index > last) container.appendChild(document.createTextNode(str.slice(last, m.index)));
        const tok = m[0];
        let tag = null;
        let inner = tok;
        if (tok.startsWith('**')) { tag = 'strong'; inner = tok.slice(2, -2); }
        else if (tok.startsWith('~~')) { tag = 'del'; inner = tok.slice(2, -2); }
        else if (tok.startsWith('*')) { tag = 'em'; inner = tok.slice(1, -1); }
        if (tag && inner) {
            const el = document.createElement(tag);
            el.textContent = inner;
            container.appendChild(el);
        } else {
            container.appendChild(document.createTextNode(tok));
        }
        last = m.index + tok.length;
    }
    if (last < str.length) container.appendChild(document.createTextNode(str.slice(last)));
}

/**
 * 构造气泡 DOM 元素
 */
export function buildBubbleElement({
    type,
    rawName,
    rawMood,
    bodyNodes,
    bodyText,
    streaming = false,
    isPreview = false,
    overrideKey = '',
    profileOverride = null,
    pinnedProfileId = '',
    forceIsUser = null,
    prevKeys = null,
    noAnim = false,
    themeMode = 'dark',
    unknownIndex = 0,
    messageSeed = '',
    alignUserRight = false,
    alignTracker = null,
    userName = '',
    contextText = '',
    knownNames = [],
    onGenderUpdated = null,
    onAliasMapped = null,
}) {
    const unknown = !overrideKey && isUnknownName(rawName);
    const displayName = cleanDisplayName(rawName);
    const rawNorm = normalizeName(displayName);
    const norm = overrideKey || (unknown ? '' : (resolveCanonicalName(displayName, knownNames) || rawNorm));
    const profRes = profileOverride
        ? { profile: profileOverride, kind: forceIsUser ? 'user' : 'explicit', isUser: Boolean(forceIsUser), profileId: profileOverride.id || '' }
        : resolveProfileForBubble({ rawName: displayName, canonicalNorm: norm, overrideKey, isPreview, pinnedProfileId });
    const activeProfile = profRes.profile || null;
    const visualKey = norm || displayName;
    const glyph = getAvatarGlyph(displayName);

    // 气泡指纹：同一楼层上一拍已存在的气泡，重绘时不再重播入场动画，消除整楼重扫时的闪烁
    const bodyPreview = bodyText != null
        ? String(bodyText)
        : (Array.isArray(bodyNodes) ? bodyNodes.map((n) => (n && n.textContent) || '').join('') : '');
    const bubbleKey = shortHash(`${type}|${norm || displayName}|${rawMood || ''}|${bodyPreview}`);
    const isRebuilt = !isPreview && (noAnim || (prevKeys instanceof Set && prevKeys.has(bubbleKey)));

    const { palette, style } = resolveCharacterVisual({
        rawName: visualKey,
        isUnknown: unknown,
        unknownIndex,
        messageSeed,
        profileOverride: activeProfile,
    });

    const moodResult = rawMood ? resolveMoodBucket(rawMood) : null;
    const genderInfo = resolveGender(visualKey, unknown, activeProfile);

    if (!streaming && !isPreview && !unknown && !profRes.isUser) {
        if (genderInfo.source === 'unknown') {
            scheduleGenderInference(visualKey, contextText, onGenderUpdated);
        }
        if (norm === rawNorm) {
            scheduleAliasInference(displayName, knownNames, contextText, onAliasMapped);
        }
    }

    const isAlignRight = alignTracker
        ? alignTracker.next({ canonicalNorm: norm, rawName: displayName, overrideKey, unknown, unknownIndex, profileOverride: activeProfile, isUser: profRes.isUser })
        : Boolean(alignUserRight && !unknown && (profRes.isUser || (userName && norm === normalizeName(userName))));

    const settings = getSettings();
    const thoughtStyle = settings.thoughtAvatarStyle || 'quiet';
    const motionInfo = resolveBubbleMotion({
        type,
        rawName: visualKey,
        isUnknown: unknown,
        unknownIndex,
        styleId: style?.id || 'pill',
        preferredMotion: style?.preferredMotion || '',
        messageSeed,
        profileOverride: activeProfile,
    });

    const root = document.createElement('div');
    root.className = [
        'stbs-bubble',
        type === 'thought' ? 'stbs-thought' : 'stbs-dialogue',
        type === 'thought' ? `stbs-tstyle-${thoughtStyle}` : '',
        `stbs-style-${style?.id || 'pill'}`,
        `stbs-theme-${themeMode}`,
        `stbs-m-${motionInfo.id}`,
        motionInfo.feel !== 'default' ? `stbs-mfeel-${motionInfo.feel}` : '',
        streaming ? 'stbs-streaming' : '',
        isRebuilt ? 'stbs-no-anim' : '',
        isAlignRight ? 'stbs-align-right' : '',
    ].filter(Boolean).join(' ');

    root.style.setProperty('--stbs-m-dur', `${motionInfo.durationSec}s`);
    root.style.setProperty('--stbs-m-delay', `${motionInfo.delaySec}s`);

    root.dataset.stbsType = type;
    root.dataset.stbsName = displayName;
    root.dataset.stbsKey = bubbleKey;
    root.dataset.stbsNorm = norm;
    root.dataset.stbsRawNorm = rawNorm;
    root.dataset.stbsGender = genderInfo.gender;
    root.dataset.stbsStyle = style?.id || 'pill';
    root.dataset.stbsPalette = palette?.id || '';
    root.dataset.stbsMotion = motionInfo.id;
    if (profRes.profileId) root.dataset.stbsProfileId = profRes.profileId;
    if (profRes.isUser) root.dataset.stbsIsUser = '1';
    if (rawMood) root.dataset.stbsMood = rawMood;
    if (moodResult?.bucket?.id) root.dataset.stbsMoodBucket = moodResult.bucket.id;

    // 注入色组 CSS 变量（完全按当前明暗模式取值）
    const pColors = palette ? (palette[themeMode] || palette.dark || palette.light) : null;
    if (pColors) {
        root.style.setProperty('--stbs-bg', pColors.bg);
        root.style.setProperty('--stbs-bg2', pColors.bg2 || pColors.bg);
        root.style.setProperty('--stbs-text', pColors.text);
        root.style.setProperty('--stbs-border', pColors.border);
        root.style.setProperty('--stbs-accent', pColors.accent);
        root.style.setProperty('--stbs-av-bg', pColors.avatarBg);
        root.style.setProperty('--stbs-av-text', pColors.avatarText || '#1e1e2e');
    }

    // 注入独立心情胶囊 CSS 变量（与角色色组完全解耦）
    if (moodResult?.bucket) {
        // 情绪胶囊位于气泡外部，直接贴在聊天区背景上；浅色底图下强制高对比 light 胶囊防止白底淡字隐身
        const outerMode = isPreview ? themeMode : (sampleHostChatSurface().mode === 'light' ? 'light' : themeMode);
        const mColors = moodResult.bucket[outerMode] || moodResult.bucket.light || moodResult.bucket.dark;
        if (mColors) {
            root.style.setProperty('--stbs-mood-bg', mColors.bg);
            root.style.setProperty('--stbs-mood-border', mColors.border);
            root.style.setProperty('--stbs-mood-text', mColors.text);
        }
    }

    // 头像（支持真实头像图片，加载失败自动回退文字首字）+ 性别爱心角标
    const avatar = document.createElement('div');
    avatar.className = 'stbs-avatar';
    avatar.title = `${displayName}${genderInfo.gender === 'female' ? ' · 女' : genderInfo.gender === 'male' ? ' · 男' : ' · 未知'}`;
    const glyphEl = document.createElement('span');
    glyphEl.className = 'stbs-avatar-glyph';
    glyphEl.textContent = glyph;
    if (glyph.length >= 2) glyphEl.classList.add('stbs-glyph-duo');
    avatar.appendChild(glyphEl);

    const moodBucketId = moodResult?.bucket?.id || '';
    const imgRef = !unknown ? resolveAvatarImageUrl(norm, displayName, moodBucketId, { profileOverride: activeProfile, isUser: profRes.isUser }) : '';
    if (imgRef) {
        const mountImg = (srcUrl) => {
            if (!srcUrl || avatar.querySelector('.stbs-avatar-img')) return;
            const img = document.createElement('img');
            img.className = 'stbs-avatar-img';
            img.src = srcUrl;
            img.alt = displayName;
            img.loading = 'lazy';
            img.onerror = () => img.remove();
            avatar.appendChild(img);
        };
        if (isIdbRef(imgRef)) {
            const cached = resolveIdbAvatarUrl(imgRef, (loadedUrl) => mountImg(loadedUrl));
            if (cached) mountImg(cached);
        } else {
            mountImg(imgRef);
        }
    }

    const heart = document.createElement('span');
    heart.className = `stbs-heart stbs-heart-${genderInfo.gender}`;
    heart.textContent = '♥';
    heart.setAttribute('aria-hidden', 'true');
    avatar.appendChild(heart);

    // 右侧列：外部上方元信息（姓名 + 心声小徽标 + 心情胶囊）+ 气泡本体
    const col = document.createElement('div');
    col.className = 'stbs-col';

    const meta = document.createElement('div');
    meta.className = 'stbs-meta';

    const nameEl = document.createElement('span');
    nameEl.className = 'stbs-name';
    nameEl.textContent = displayName;
    meta.appendChild(nameEl);

    if (type === 'thought') {
        const tIcon = document.createElement('span');
        tIcon.className = 'stbs-thought-ico';
        tIcon.title = '内心独白';
        tIcon.setAttribute('aria-label', '心声');
        tIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 17.5h9a4 4 0 0 0 .6-7.95A5.2 5.2 0 0 0 7.1 8.1a3.8 3.8 0 0 0 .4 9.4Z"/><circle cx="5.2" cy="20.4" r="1.2" fill="currentColor" stroke="none"/><circle cx="2.8" cy="22" r="0.8" fill="currentColor" stroke="none"/></svg>';
        meta.appendChild(tIcon);
    }

    if (rawMood && rawMood.trim()) {
        const moodText = rawMood.trim();
        const moodEl = document.createElement('span');
        const mShape = getEffectiveMoodShape(moodResult?.bucket);
        moodEl.className = `stbs-mood stbs-ms-${mShape}`;
        moodEl.textContent = moodText;
        if (moodResult?.bucket?.name) {
            moodEl.title = `情绪色系：${moodResult.bucket.name}`;
        }
        meta.appendChild(moodEl);

        const iconVal = resolveMoodIcon(moodText, moodResult?.bucket?.id || '');
        const icoTitle = moodResult?.bucket?.name ? `${moodText} · ${moodResult.bucket.name}` : moodText;
        const icoEl = createMoodIconElement(iconVal, icoTitle);
        icoEl.dataset.stbsIconVal = iconVal;
        meta.appendChild(icoEl);
    }

    if (!streaming && !isPreview && settings.tts?.enabled !== false) {
        const ttsBtn = document.createElement('button');
        ttsBtn.type = 'button';
        ttsBtn.className = 'stbs-tts-btn';
        ttsBtn.title = '朗读此条';
        ttsBtn.setAttribute('aria-label', '朗读');
        ttsBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.2a9.5 9.5 0 0 1 0 13.6"/></svg>';
        meta.appendChild(ttsBtn);
    }

    if (streaming && settings.streamingStatusEnabled !== false) {
        const stLabel = type === 'thought'
            ? String(settings.streamingThoughtLabel ?? '思索中……').trim()
            : String(settings.streamingDialogueLabel ?? '讲话中……').trim();
        if (stLabel) {
            const stEl = document.createElement('span');
            stEl.className = `stbs-stream-badge ${type === 'thought' ? 'is-thought' : 'is-dialogue'}`;
            stEl.innerHTML = `<i class="stbs-stream-dot"></i><span></span>`;
            stEl.querySelector('span').textContent = stLabel;
            meta.appendChild(stEl);
        }
    }

    col.appendChild(meta);

    // 气泡本体容器
    const bodyWrap = document.createElement('div');
    bodyWrap.className = 'stbs-body-wrap';

    const body = document.createElement('div');
    body.className = 'stbs-body';

    if (Array.isArray(bodyNodes) && bodyNodes.length > 0) {
        for (const n of bodyNodes) {
            body.appendChild(n);
        }
    } else if (bodyText !== undefined) {
        appendInlineRichText(body, bodyText);
    }

    if (streaming) {
        const cursor = document.createElement('span');
        cursor.className = 'stbs-stream-cursor';
        cursor.setAttribute('aria-hidden', 'true');
        body.appendChild(cursor);
    }

    bodyWrap.appendChild(body);
    col.appendChild(bodyWrap);

    root.appendChild(avatar);
    root.appendChild(col);
    return root;
}

function collectRawSegments(mesTextEl, streaming) {
    if (!streaming) {
        mesTextEl.querySelectorAll(':scope > .stbs-pending').forEach((n) => n.remove());
    }
    const segments = [];
    let curRaw = [];
    for (const node of Array.from(mesTextEl.childNodes)) {
        if (isProtectedNode(node)) {
            if (curRaw.length > 0) {
                segments.push({ nodes: curRaw, anchor: node });
                curRaw = [];
            }
        } else {
            curRaw.push(node);
        }
    }
    if (curRaw.length > 0) segments.push({ nodes: curRaw, anchor: null });
    return segments;
}

function commitSegmentInPlace(mesTextEl, seg, outNodes) {
    const outSet = new Set(outNodes);
    for (const oldNode of seg.nodes) {
        if (!outSet.has(oldNode) && oldNode.parentNode === mesTextEl) oldNode.remove();
    }
    const anchor = (seg.anchor && seg.anchor.parentNode === mesTextEl) ? seg.anchor : null;
    for (const newNode of outNodes) {
        if (!newNode) continue;
        if (newNode.parentNode !== mesTextEl || newNode.nextSibling !== anchor) {
            mesTextEl.insertBefore(newNode, anchor);
        }
    }
}

/**
 * 原位扫描并渲染单条消息的 `.mes_text` 容器
 * - 按受保护界桩（MVU 状态栏 / iframe / 前端卡片 / 代码块 / 已有气泡）切分段
 * - 界桩全程零摘除、零重插，彻底消灭 iframe 重载闪烁与死循环
 */
export function renderMessageElement(mesTextEl, options = {}) {
    if (!mesTextEl) return 0;
    const settings = getSettings();
    if (!settings.enabled) return 0;

    const {
        streaming = false,
        themeMode = 'dark',
        messageSeed = '',
        fallbackSpeaker = '',
        onGenderUpdated = null,
    } = options;

    const compiled = compileActiveRules(settings.ruleGroups);
    if (compiled.blocks.length === 0 && compiled.singles.length === 0) return 0;

    // 内容指纹短路：本楼层已渲染成气泡且文本未变时，直接跳过整楼重扫
    const mem = renderMemory.get(mesTextEl);
    if (mem?.sig && mesTextEl.querySelector(':scope > .stbs-bubble') && shortHash(mesTextEl.textContent) === mem.sig) return 0;
    const prevKeys = mem?.keys || null;

    const segments = collectRawSegments(mesTextEl, streaming);
    if (segments.length === 0) return 0;

    const ctx = getSTContext();
    const userName = ctx?.name1 || '';
    const doubleQuoteEnabled = compiled.singles.some((s) => s.id === 'builtin-dlg-quote-double');
    const asteriskThoughtEnabled = compiled.singles.some((s) => s.id === 'builtin-tht-asterisk');
    let unknownCounter = 0;
    let totalBubbles = 0;

    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
        const seg = segments[sIdx];
        const isLastSeg = sIdx === segments.length - 1;
        const segText = seg.nodes.map((n) => n.textContent || '').join('\n');
        const hasQ = doubleQuoteEnabled && seg.nodes.some((n) => n.nodeType === Node.ELEMENT_NODE && (n.tagName === 'Q' || n.querySelector?.('q')));
        const hasEm = asteriskThoughtEnabled && seg.nodes.some((n) => n.nodeType === Node.ELEMENT_NODE && (n.tagName === 'EM' || n.tagName === 'I' || n.querySelector?.('em, i')));
        if (!hasQ && !hasEm && !mightContainMarker(segText, compiled, null)) continue;

        const items = [];
        for (const node of seg.nodes) {
            if (node.nodeType === Node.TEXT_NODE) {
                if (!node.nodeValue.trim()) { items.push({ kind: 'node', node }); continue; }
                for (const part of node.nodeValue.split(/\r?\n/)) {
                    if (part.trim().length > 0) items.push({ kind: 'inline-line', nodes: [document.createTextNode(part)] });
                }
                continue;
            }
            if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'P') {
                const hasSpecial = node.querySelector(PROTECTED_DESC_SEL + ', div, blockquote');
                if (!hasSpecial && mightContainMarker(node.textContent || '', compiled, node)) {
                    items.push(...splitElementToLogicalLines(node));
                    continue;
                }
            }
            items.push({ kind: 'node', node });
        }

        const outNodes = [];
        let currentBlock = null;
        let segBubbles = 0;

        const finalizeBlock = (isStreamingBlock) => {
            if (!currentBlock) return;
            const bodyNodes = currentBlock.items.map((it) => itemToDomNode(it, true));
            if (currentBlock.type === 'narration') {
                bodyNodes.forEach((n) => {
                    if (n && n.nodeType === Node.ELEMENT_NODE) n.classList.add('stbs-narration');
                    outNodes.push(n);
                });
                currentBlock = null;
                return;
            }
            const unknown = isUnknownName(currentBlock.name);
            outNodes.push(buildBubbleElement({
                type: currentBlock.type, rawName: currentBlock.name, rawMood: currentBlock.mood,
                bodyNodes, streaming: isStreamingBlock, themeMode, prevKeys, noAnim: streaming,
                unknownIndex: unknown ? unknownCounter++ : 0, messageSeed,
                alignUserRight: settings.alignUserRight, userName, contextText: segText, onGenderUpdated,
            }));
            segBubbles++;
            currentBlock = null;
        };

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const trimmed = getItemText(item).trim();

            if (streaming && isLastSeg && i >= items.length - 2 && isPartialOpenLine(trimmed)) {
                if (!currentBlock) {
                    const ph = document.createElement('div');
                    ph.className = `stbs-pending stbs-theme-${themeMode}`;
                    ph.innerHTML = '<span class="stbs-pending-dot"></span><span>气泡生成中…</span>';
                    outNodes.push(ph);
                }
                continue;
            }

            const openHit = matchBlockOpen(trimmed, compiled);
            if (openHit) {
                if (currentBlock) finalizeBlock(false);
                currentBlock = { blockRule: openHit.blockRule, type: openHit.type, name: openHit.name, mood: openHit.mood, items: [] };
                continue;
            }

            if (currentBlock) {
                if (matchBlockClose(trimmed, currentBlock.blockRule, compiled)) { finalizeBlock(false); continue; }
                if (MVU_OR_HTML_LINE_RE.test(trimmed)) { finalizeBlock(false); outNodes.push(itemToDomNode(item, true)); continue; }
                if (trimmed.length > 0 || (item.kind === 'node' && item.node.nodeType === Node.ELEMENT_NODE)) currentBlock.items.push(item);
                continue;
            }

            if (MVU_OR_HTML_LINE_RE.test(trimmed)) { outNodes.push(itemToDomNode(item, true)); continue; }

            let singleHit = matchSingleRule(trimmed, compiled);
            if (!singleHit && doubleQuoteEnabled) {
                const qText = extractStandaloneTagText(item, Q_TAGS);
                if (qText) singleHit = { type: 'dialogue', name: '', mood: '', body: qText };
            }
            if (!singleHit && asteriskThoughtEnabled) {
                const emText = extractStandaloneTagText(item, EM_TAGS);
                if (emText) singleHit = { type: 'thought', name: '', mood: '', body: emText };
            }
            if (!singleHit && streaming && isLastSeg && i >= items.length - 2) {
                const partial = matchStreamingPartialSingle(trimmed);
                if (partial) {
                    const effName = partial.name || fallbackSpeaker;
                    outNodes.push(buildBubbleElement({
                        type: partial.type, rawName: effName, rawMood: partial.mood, bodyText: partial.body,
                        streaming: true, themeMode, noAnim: streaming, unknownIndex: isUnknownName(effName) ? unknownCounter++ : 0,
                        messageSeed, alignUserRight: settings.alignUserRight, userName, contextText: segText, onGenderUpdated,
                    }));
                    segBubbles++;
                    continue;
                }
            }
            if (singleHit) {
                if (singleHit.type === 'narration') {
                    const p = document.createElement('p');
                    p.className = 'stbs-narration';
                    appendInlineRichText(p, singleHit.body);
                    outNodes.push(p);
                    continue;
                }
                const effectiveName = (singleHit.name && singleHit.name.trim()) ? singleHit.name : fallbackSpeaker;
                outNodes.push(buildBubbleElement({
                    type: singleHit.type, rawName: effectiveName, rawMood: singleHit.mood, bodyText: singleHit.body,
                    streaming: false, themeMode, prevKeys, noAnim: streaming, unknownIndex: isUnknownName(effectiveName) ? unknownCounter++ : 0,
                    messageSeed, alignUserRight: settings.alignUserRight, userName, contextText: segText, onGenderUpdated,
                }));
                segBubbles++;
                continue;
            }

            if (settings.inlineExtract !== false && trimmed) {
                const segs = extractInlineSegments(trimmed, compiled, fallbackSpeaker);
                if (segs && segs.length > 0) {
                    for (const sItem of segs) {
                        if (sItem.kind === 'narration') {
                            const p = document.createElement('p');
                            p.className = 'stbs-narration';
                            appendInlineRichText(p, sItem.text);
                            outNodes.push(p);
                        } else {
                            outNodes.push(buildBubbleElement({
                                type: sItem.type, rawName: sItem.name, rawMood: sItem.mood, bodyText: sItem.body,
                                streaming: false, themeMode, prevKeys, noAnim: streaming, unknownIndex: isUnknownName(sItem.name) ? unknownCounter++ : 0,
                                messageSeed, alignUserRight: settings.alignUserRight, userName, contextText: segText, onGenderUpdated,
                            }));
                            segBubbles++;
                        }
                    }
                    continue;
                }
            }

            const narrNode = itemToDomNode(item, true);
            if (narrNode && narrNode.nodeType === Node.ELEMENT_NODE && !isProtectedNode(narrNode) && trimmed) {
                narrNode.classList.add('stbs-narration');
            }
            outNodes.push(narrNode);
        }

        if (currentBlock) finalizeBlock(streaming && isLastSeg);
        if (segBubbles === 0 && !outNodes.some((n) => n.classList?.contains('stbs-pending'))) continue;
        commitSegmentInPlace(mesTextEl, seg, outNodes);
        totalBubbles += segBubbles;
    }

    // 记录本拍结果：文本签名用于跳过无变更的重绘，气泡指纹用于下一拍抑制重复入场动画
    const keys = new Set();
    mesTextEl.querySelectorAll('.stbs-bubble').forEach((el) => {
        if (el.dataset.stbsKey) keys.add(el.dataset.stbsKey);
    });
    renderMemory.set(mesTextEl, { sig: shortHash(mesTextEl.textContent), keys });

    return totalBubbles;
}

/**
 * 纯文本规则测试器（供配置面板里的“规则实时测试”功能使用）
 */
export function testParseText(rawText, ruleGroups) {
    const compiled = compileActiveRules(ruleGroups);
    const lines = String(rawText || '').split(/\r?\n/);
    const results = [];
    let current = null;

    const flush = (unclosed) => {
        if (!current) return;
        const bodyStr = current.lines.join('\n').trim();
        if (current.type === 'narration') {
            results.push({ kind: 'narration', body: bodyStr });
            current = null;
            return;
        }
        results.push({
            kind: 'bubble',
            type: current.type,
            name: cleanDisplayName(current.name),
            mood: current.mood,
            body: bodyStr,
            ruleName: current.ruleName,
            unclosed,
        });
        current = null;
    };

    for (const line of lines) {
        const trimmed = line.trim();
        const openHit = matchBlockOpen(trimmed, compiled);
        if (openHit) {
            if (current) flush(true);
            current = {
                blockRule: openHit.blockRule,
                ruleName: openHit.blockRule.name,
                type: openHit.type,
                name: openHit.name,
                mood: openHit.mood,
                lines: [],
            };
            continue;
        }
        if (current) {
            if (matchBlockClose(trimmed, current.blockRule, compiled)) {
                flush(false);
            } else {
                current.lines.push(line);
            }
            continue;
        }
        if (!trimmed) continue;
        const singleHit = matchSingleRule(trimmed, compiled);
        if (singleHit) {
            if (singleHit.type === 'narration') {
                results.push({ kind: 'narration', body: singleHit.body });
                continue;
            }
            results.push({
                kind: 'bubble',
                type: singleHit.type,
                name: cleanDisplayName(singleHit.name),
                mood: singleHit.mood,
                body: singleHit.body,
                ruleName: singleHit.ruleName,
                unclosed: false,
            });
        } else {
            const segs = getSettings().inlineExtract !== false ? extractInlineSegments(trimmed, compiled, '') : null;
            if (segs && segs.length > 0) {
                for (const seg of segs) {
                    if (seg.kind === 'narration') results.push({ kind: 'narration', body: seg.text });
                    else results.push({ kind: 'bubble', type: seg.type, name: cleanDisplayName(seg.name), mood: seg.mood, body: seg.body, ruleName: '行内提取', unclosed: false });
                }
            } else {
                results.push({ kind: 'narration', body: line });
            }
        }
    }
    if (current) flush(true);
    return results;
}
