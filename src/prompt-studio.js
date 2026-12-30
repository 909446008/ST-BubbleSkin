/**
 * ST-BubbleSkin · 默认提示词库 + AI 自定义格式提示词 & 规则自动映射工坊
 *
 * 能力：
 * 1. 内置默认标准格式提示词（一键复制，与默认 [[BUBBLE|...]] 规则 100% 对齐）
 * 2. AI 自定义格式工坊：根据用户的自然语言描述（或贴入的一段旧角色卡输出样例），
 *    让模型（酒馆当前 API 或轻量 OpenAI 小模型）一次性生成：
 *      - 可直接贴进酒馆的格式规范提示词 (promptText)
 *      - 配套的 ST-BubbleSkin 规则分组映射配置 (blockRules / dialogueRules / thoughtRules)
 *      - 配套自检样例文本 (sampleOutput)
 * 3. 严格正则校验与防崩保护，生成后可立即用解析器跑一遍预览气泡效果，一键写入规则组并复制提示词。
 */

import { getSettings, saveSettings } from './settings.js';
import { requestAiCompletion } from './ai-client.js';
import { renderTaskMessages } from './ai-prompts.js';
import { parseJsonLoose } from './utils.js';

export const DEFAULT_FORMAT_PROMPT = `【对话与心声输出格式规范】
在正文叙事中，凡是角色的「开口对白」与「内心独白（心声）」，必须使用以下块标记包裹；其余环境描写、动作神态、旁白叙述一律保持普通文本，不要套用块标记。

格式模板：
[[BUBBLE|type=类型|name=角色姓名|mood=心情短词]]
正文内容（支持多行，可正常使用斜体、加粗等 Markdown 排版）
[[END]]

严格约束：
1. type 只能填写「对白」或「心声」，不得自创其他类型。
2. name 只写纯角色姓名（如 林晚、沈砚、Alice），不要在姓名后附带括号动作或修饰语；尚不知姓名的陌生人可填 未知、路人 或 ???。
3. mood 填写 1–6 个汉字的情绪或神态短词（如 温柔、冷淡、警觉、口是心非、委屈），无需固定词表，贴合当下语境即可。
4. 不要输出任何颜色代码、样式名称、头像、性别标签或 HTML/CSS。
5. [[BUBBLE|...]] 与 [[END]] 各自独占一行；若同一角色连续说出不同段落或先说话再接心声，请分别使用独立块，不要合并。
6. 生图标签（如 <local_img>...</local_img>）等其他指令放在块外的旁白区域，不要写进气泡块内部。

输出示例：
酒馆的木门被推开，风铃响了一声。湿漉漉的身影停在门口。

[[BUBBLE|type=对白|name=林晚|mood=温柔]]
「这么大的雨，你怎么还站在门口？
快进来吧，炉火还暖着。」
[[END]]

[[BUBBLE|type=心声|name=沈砚|mood=口是心非]]
那本书的最后一页，我夹了东西。她应该还没翻到。
[[END]]`;

/**
 * 按当前启用的标准块规则首选「对白/心声」类型词动态生成标准格式提示词
 */
export function getDynamicDefaultFormatPrompt() {
    const blks = getSettings().ruleGroups?.blockRules || [];
    const blk = blks.find((r) => r && r.enabled) || blks[0] || null;
    const first = (raw, fb) => String(raw || '').split(/[,，、;；|\s]+/).map((x) => x.trim()).filter(Boolean)[0] || fb;
    const dW = first(blk?.dialogueTypes, '对白');
    const tW = first(blk?.thoughtTypes, '心声');
    if (dW === '对白' && tW === '心声') return DEFAULT_FORMAT_PROMPT;
    return DEFAULT_FORMAT_PROMPT
        .replaceAll('type=对白', `type=${dW}`)
        .replaceAll('type=心声', `type=${tW}`)
        .replace('type 只能填写「对白」或「心声」', `type 只能填写「${dW}」或「${tW}」`);
}

/**
 * 从模型输出中稳健提取 JSON 对象
 */
function extractJsonObject(text) {
    const parsed = parseJsonLoose(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('模型未返回有效 JSON 对象');
    }
    return parsed;
}

/**
 * 校验并规范化 AI 返回的「格式提示词 + 映射规则」方案
 */
export function validateAndNormalizeFormatBundle(raw) {
    if (!raw || typeof raw !== 'object') {
        throw new Error('返回数据不是合法对象');
    }

    const title = String(raw.title || '自定义格式方案').trim().slice(0, 32);
    const promptText = String(raw.promptText || '').trim();
    const sampleOutput = String(raw.sampleOutput || '').trim();
    if (!promptText) {
        throw new Error('方案缺少格式提示词 promptText');
    }

    const stamp = Date.now().toString(36).slice(-4);
    const dialogueRules = [];
    const thoughtRules = [];
    const blockRules = [];

    const checkSingle = (list, target, prefix) => {
        if (!Array.isArray(list)) return;
        list.forEach((r, idx) => {
            if (!r || typeof r !== 'object') return;
            const rawPat = r.pattern || r.regex || r.regexp || r.rule || '';
            if (!rawPat) return;
            let pat = String(rawPat).trim();
            if (pat.length >= 2 && pat.startsWith('/') && /\/[gimsuy]*$/.test(pat)) {
                pat = pat.replace(/^\/|\/[gimsuy]*$/g, '');
            }
            // 校验正则合法性
            try {
                new RegExp(pat, 'u');
            } catch (err) {
                throw new Error(`生成的${prefix}正则无效 (${pat}): ${err.message}`);
            }
            const gObj = (r.groups && typeof r.groups === 'object') ? r.groups : {};
            target.push({
                id: `ai-fmt-${prefix}-${stamp}-${idx}`,
                name: String(r.name || `${title} · ${prefix === 'dlg' ? '对白' : '心声'}`).trim().slice(0, 40),
                enabled: true,
                builtin: false,
                pattern: pat,
                nameGroup: Math.max(0, Number(r.nameGroup ?? gObj.name ?? 0) || 0),
                moodGroup: Math.max(0, Number(r.moodGroup ?? gObj.mood ?? 0) || 0),
                bodyGroup: Math.max(1, Number(r.bodyGroup ?? gObj.body ?? gObj.content ?? 1) || 1),
                desc: String(r.desc || `由 AI 格式工坊生成（${title}）`).trim().slice(0, 80),
            });
        });
    };

    const rawDlg = raw.dialogueRules || raw.ruleGroups?.dialogue || raw.dialogue || [];
    const rawTht = raw.thoughtRules || raw.ruleGroups?.thought || raw.thought || [];
    const rawBlk = raw.blockRules || raw.ruleGroups?.blockRules || raw.blocks || [];
    checkSingle(rawDlg, dialogueRules, 'dlg');
    checkSingle(rawTht, thoughtRules, 'tht');

    if (Array.isArray(rawBlk)) {
        rawBlk.forEach((b, idx) => {
            if (!b || !b.openPattern || !b.closePattern) return;
            const op = String(b.openPattern).trim();
            const cp = String(b.closePattern).trim();
            try {
                new RegExp(op, 'u');
                new RegExp(cp, 'u');
            } catch (err) {
                throw new Error(`生成的块规则正则无效: ${err.message}`);
            }
            blockRules.push({
                id: `ai-fmt-blk-${stamp}-${idx}`,
                name: String(b.name || `${title} · 块标记`).trim().slice(0, 40),
                enabled: true,
                builtin: false,
                openPattern: op,
                closePattern: cp,
                desc: String(b.desc || `由 AI 格式工坊生成（${title}）`).trim().slice(0, 80),
            });
        });
    }

    if (dialogueRules.length === 0 && thoughtRules.length === 0 && blockRules.length === 0) {
        throw new Error('模型未生成任何有效的正则映射规则，请重试或补充格式要求');
    }

    return {
        title,
        promptText,
        sampleOutput,
        blockRules,
        dialogueRules,
        thoughtRules,
    };
}

/**
 * 将校验后的格式方案规则写入插件当前规则组
 */
export function applyFormatBundleRules(bundle) {
    const s = getSettings();
    const rg = s.ruleGroups;
    let added = 0;
    for (const r of (bundle.blockRules || [])) {
        rg.blockRules.push(r);
        added++;
    }
    for (const r of (bundle.dialogueRules || [])) {
        rg.dialogueRules.push(r);
        added++;
    }
    for (const r of (bundle.thoughtRules || [])) {
        rg.thoughtRules.push(r);
        added++;
    }
    saveSettings();
    return added;
}

/**
 * 复制文本到剪贴板（兼容 HTTP/HTTPS/手机端降级）
 */
export async function copyTextToClipboard(text) {
    const str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
            await navigator.clipboard.writeText(str);
            return true;
        } catch { /* fallback below */ }
    }
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
}

/**
 * 生成当前插件启用的格式协议说明（供提示词缝合作为唯一基准协议使用）
 */
export function buildCurrentFormatProtocol(baseMode = 'standard') {
    if (baseMode !== 'active') return DEFAULT_FORMAT_PROMPT;
    const rg = getSettings().ruleGroups || {};
    const blocks = (rg.blockRules || []).filter((r) => r.enabled);
    const dlgs = (rg.dialogueRules || []).filter((r) => r.enabled);
    const thts = (rg.thoughtRules || []).filter((r) => r.enabled);
    if (blocks.length === 1 && blocks[0].id === 'builtin-block-brackets' && dlgs.length === 0 && thts.length === 0) {
        return DEFAULT_FORMAT_PROMPT;
    }
    const lines = ['当前插件已启用的目标输出格式（请优先选用以下格式之一并保持统一）：'];
    if (blocks.length) {
        lines.push('【多行块格式】');
        blocks.forEach((r) => lines.push(`- ${r.name}${r.desc ? `：${r.desc}` : ''}`));
    }
    if (dlgs.length) {
        lines.push('【对白格式】');
        dlgs.forEach((r) => lines.push(`- ${r.name}${r.desc ? `：${r.desc}` : ''}`));
    }
    if (thts.length) {
        lines.push('【心声格式】');
        thts.forEach((r) => lines.push(`- ${r.name}${r.desc ? `：${r.desc}` : ''}`));
    }
    return lines.length > 1 ? lines.join('\n') : DEFAULT_FORMAT_PROMPT;
}

/**
 * 调用模型将目标气泡格式 + 主提示词 + 副提示词缝合，并返回中英对照改动反馈与调整思路
 */
export async function stitchPromptsWithAI({
    baseMode = 'standard',
    mainPrompt = '',
    extraPrompt = '',
    userNote = '',
    langPref = 'follow',
} = {}) {
    const main = String(mainPrompt || '').trim();
    const extra = String(extraPrompt || '').trim();
    const note = String(userNote || '').trim();
    if (!main && !extra && !note) {
        throw new Error('请至少填写主提示词、参考提示词或额外要求中的一项');
    }
    const langMap = {
        follow: '跟随主提示词语言（若主提示词为英文，正文指令保持英文但气泡格式示例与心情短词保留中文锚定；若未填主提示词则用简体中文）',
        zh: '统一使用简体中文输出',
        en: '规则正文使用英文（气泡 type=对白/心声 与示例保留中文锚定）',
    };
    const rawText = await requestAiCompletion({
        task: 'promptStitch',
        messages: renderTaskMessages('promptStitch', {
            baseFormat: buildCurrentFormatProtocol(baseMode),
            mainPrompt: main || '（未提供，请直接生成一份可独立粘贴进预设或世界书的完整规范）',
            extraPrompt: extra || '（未提供）',
            langPref: langMap[langPref] || langMap.follow,
            userNote: note || '（无特殊补充）',
        }),
        temperature: 0.35,
        timeoutMs: 65000,
    });
    const parsed = extractJsonObject(rawText);
    const stitchedPrompt = String(parsed.stitchedPrompt || '').trim();
    if (!stitchedPrompt) throw new Error('模型未返回有效的缝合提示词');
    const validActions = new Set(['保留', '替换', '新增', '精简']);
    const changes = Array.isArray(parsed.changes)
        ? parsed.changes
            .filter((c) => c && (c.section || c.detail))
            .map((c) => ({
                section: String(c.section || '格式规范').trim().slice(0, 60),
                action: validActions.has(String(c.action || '').trim()) ? String(c.action).trim() : '调整',
                detail: String(c.detail || '').trim(),
            }))
        : [];
    return {
        stitchedPrompt,
        summary: String(parsed.summary || '').trim(),
        changes,
        rationale: String(parsed.rationale || '').trim(),
    };
}

/**
 * 调用模型（酒馆当前 API 或轻量 OpenAI 兼容小模型）生成「格式提示词 + 正则映射规则 + 自检样例」
 */
export async function generateFormatAndRulesWithAI({ requirement = '' } = {}) {
    const req = String(requirement || '').trim();
    if (!req) {
        throw new Error('请先描述你想要的格式，或者直接贴入一段你想兼容的角色卡示例文本');
    }

    const rawText = await requestAiCompletion({
        task: 'format',
        messages: renderTaskMessages('format', { requirement: req }),
        temperature: 0.4,
    });

    const parsed = extractJsonObject(rawText);
    return validateAndNormalizeFormatBundle(parsed);
}
