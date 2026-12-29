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

import { getSettings, saveSettings, getSTContext } from './settings.js';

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
 * 从模型输出中稳健提取 JSON 对象
 */
function extractJsonObject(text) {
    const s = String(text || '').trim();
    const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const cand = fenced ? fenced[1].trim() : s;
    const start = cand.indexOf('{');
    const end = cand.lastIndexOf('}');
    if (start === -1 || end <= start) {
        throw new Error('模型未返回有效 JSON 对象');
    }
    return JSON.parse(cand.slice(start, end + 1));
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
            if (!r || !r.pattern) return;
            const pat = String(r.pattern).trim();
            // 校验正则合法性
            try {
                new RegExp(pat, 'u');
            } catch (err) {
                throw new Error(`生成的${prefix}正则无效 (${pat}): ${err.message}`);
            }
            target.push({
                id: `ai-fmt-${prefix}-${stamp}-${idx}`,
                name: String(r.name || `${title} · ${prefix === 'dlg' ? '对白' : '心声'}`).trim().slice(0, 40),
                enabled: true,
                builtin: false,
                pattern: pat,
                nameGroup: Math.max(0, Number(r.nameGroup) || 0),
                moodGroup: Math.max(0, Number(r.moodGroup) || 0),
                bodyGroup: Math.max(1, Number(r.bodyGroup) || 1),
                desc: String(r.desc || `由 AI 格式工坊生成（${title}）`).trim().slice(0, 80),
            });
        });
    };

    checkSingle(raw.dialogueRules, dialogueRules, 'dlg');
    checkSingle(raw.thoughtRules, thoughtRules, 'tht');

    if (Array.isArray(raw.blockRules)) {
        raw.blockRules.forEach((b, idx) => {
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
 * 调用模型（酒馆当前 API 或轻量 OpenAI 兼容小模型）生成「格式提示词 + 正则映射规则 + 自检样例」
 */
export async function generateFormatAndRulesWithAI({ requirement = '', provider } = {}) {
    const req = String(requirement || '').trim();
    if (!req) {
        throw new Error('请先描述你想要的格式，或者直接贴入一段你想兼容的角色卡示例文本');
    }

    const s = getSettings();
    const g = s.gender || {};
    const useProvider = provider || g.aiProvider || 'st_quiet';

    const systemMsg = [
        'You are an expert prompt engineer and JavaScript RegExp author for the SillyTavern plugin ST-BubbleSkin.',
        'The user wants a custom dialogue/thought output format (or wants to reverse-engineer rules from an existing chat snippet).',
        'Return ONLY a single valid JSON object with NO commentary outside JSON.',
        'CRITICAL RULES:',
        '1. AVOID raw HTML angle brackets like <tag> in newly designed formats because SillyTavern DOMPurify strips unknown HTML tags! Prefer brackets like 【...】, [...], @Name(Mood):, etc.',
        '2. Each regex in dialogueRules / thoughtRules matches a SINGLE trimmed line (compiled with new RegExp(pattern, "u")), using standard JS capturing groups (1-indexed). Set moodGroup=0 if no mood, nameGroup=0 if no name.',
        '3. Make sure every regex in dialogueRules / thoughtRules ACTUALLY MATCHES the lines you write in sampleOutput!',
        '4. In promptText, write a clear, concise Chinese system-prompt rule ready to paste into SillyTavern (forbid outputting colors/styles/HTML, keep narration plain text, include 2 short examples).',
        '5. JSON schema:',
        '{',
        '  "title": "短方案名（如：古风极简言念格式）",',
        '  "promptText": "完整可直接贴进酒馆的中文格式提示词（含示例）",',
        '  "dialogueRules": [',
        '    {"name":"规则名","pattern":"JS regex string","nameGroup":1,"moodGroup":2,"bodyGroup":3,"desc":"简短说明"}',
        '  ],',
        '  "thoughtRules": [',
        '    {"name":"规则名","pattern":"JS regex string","nameGroup":1,"moodGroup":2,"bodyGroup":3,"desc":"简短说明"}',
        '  ],',
        '  "blockRules": [],',
        '  "sampleOutput": "一段包含1句旁白+1句对白+1句心声的示例文本，严格按你设计的格式书写，用于立刻校验正则命中"',
        '}',
    ].join('\n');

    const userMsg = `用户的格式想法或待兼容示例：\n${req}\n\n请一次性设计配套的酒馆格式提示词、精准的 JS 正则映射规则（dialogueRules / thoughtRules）以及可立即测试命中的 sampleOutput。只输出单个合法 JSON 对象。`;

    let rawText = '';

    if (useProvider === 'custom_openai') {
        const apiUrl = (g.customApiUrl || '').trim();
        const apiKey = (g.customApiKey || '').trim();
        const model = (g.customModel || '').trim();
        if (!apiUrl || !model) {
            throw new Error('请先填写自定义小模型的 API URL 和模型名称（或切回“酒馆当前 API”）');
        }
        const endpoint = /\/chat\/completions$/i.test(apiUrl.replace(/\/+$/, ''))
            ? apiUrl.replace(/\/+$/, '')
            : `${apiUrl.replace(/\/+$/, '')}/chat/completions`;
        const headers = { 'Content-Type': 'application/json' };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 35000);
        try {
            const res = await fetch(endpoint, {
                method: 'POST',
                headers,
                signal: controller.signal,
                body: JSON.stringify({
                    model,
                    temperature: 0.4,
                    max_tokens: 1400,
                    messages: [
                        { role: 'system', content: systemMsg },
                        { role: 'user', content: userMsg },
                    ],
                }),
            });
            if (!res.ok) throw new Error(`自定义模型接口返回 HTTP ${res.status}`);
            const data = await res.json();
            rawText = data?.choices?.[0]?.message?.content || '';
        } finally {
            clearTimeout(timer);
        }
    } else {
        const ctx = getSTContext();
        if (!ctx || typeof ctx.generateQuietPrompt !== 'function') {
            throw new Error('当前环境未检测到酒馆 generateQuietPrompt，请改用「自定义轻量小模型」模式');
        }
        rawText = await ctx.generateQuietPrompt({
            quietPrompt: `${systemMsg}\n\n${userMsg}`,
            quietToLoud: false,
            skipWIAN: true,
            responseLength: 1200,
        });
    }

    const parsed = extractJsonObject(rawText);
    return validateAndNormalizeFormatBundle(parsed);
}
