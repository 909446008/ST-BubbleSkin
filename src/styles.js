/**
 * ST-BubbleSkin · 动态自定义气泡样式引擎 + 安全消毒器 + AI 样式工坊
 *
 * 核心安全原则：
 * - 自定义/AI 生成的样式只允许作用在 `.stbs-style-<safeId> .stbs-body` 及其伪元素上
 * - 强制剥离 `@import`、`url(`、`expression(`、`javascript:` 与任何 `{`/`}` 越界语法，绝不污染酒馆页面
 * - 支持所有 `var(--stbs-*)` 色组变量，保持样式与色组完全解耦
 */

import { getSettings, saveSettings, getSTContext } from './settings.js';
import { isValidMotionId } from './motion.js';

const STYLE_TAG_ID = 'stbs-custom-styles-sheet';

/**
 * 清洗并规范化 styleId，只保留安全小写字母/数字/连字符
 */
export function sanitizeStyleId(rawId) {
    const cleaned = String(rawId || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
    return cleaned || `ai-${Date.now().toString(36)}`;
}

/**
 * CSS 声明块安全消毒：只允许安全的单块声明（绝不允许大括号逃逸、外链 url 或脚本）
 */
export function sanitizeCssDeclarations(rawCss) {
    if (!rawCss || typeof rawCss !== 'string') return '';
    let s = rawCss
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/[{}]/g, '')
        .replace(/@import[^;]*;?/gi, '')
        .replace(/expression\s*\([^)]*\)/gi, '')
        .replace(/javascript\s*:/gi, '')
        .replace(/url\s*\([^)]*\)/gi, '')
        .trim();

    // 逐条过滤：剔除危险属性（position 仅在伪元素允许，由调用方决定）
    const safeLines = [];
    for (const chunk of s.split(';')) {
        const line = chunk.trim();
        if (!line) continue;
        const colon = line.indexOf(':');
        if (colon <= 0) continue;
        const prop = line.slice(0, colon).trim().toLowerCase();
        const val = line.slice(colon + 1).trim();
        if (!/^[a-z-]+$/.test(prop)) continue;
        if (!val || /behavior|moz-binding|-webkit-binding/i.test(prop)) continue;
        safeLines.push(`${prop}: ${val};`);
    }
    return safeLines.join(' ');
}

/**
 * 规范化单个自定义样式配方
 */
export function normalizeStyleRecipe(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = sanitizeStyleId(raw.id || raw.name);
    const name = String(raw.name || id).trim().slice(0, 20);
    const badge = String(raw.badge || '自定义').trim().slice(0, 8);
    const desc = String(raw.desc || '自定义气泡样式').trim().slice(0, 80);
    const dialogueCss = sanitizeCssDeclarations(raw.dialogueCss || '');
    const beforeCss = sanitizeCssDeclarations(raw.beforeCss || '');
    const afterCss = sanitizeCssDeclarations(raw.afterCss || '');
    const thoughtCss = sanitizeCssDeclarations(raw.thoughtCss || '');
    const preferredMotion = isValidMotionId(raw.preferredMotion) ? raw.preferredMotion : '';
    if (!dialogueCss && !beforeCss && !afterCss) return null;
    return {
        id,
        name,
        badge,
        desc,
        dialogueCss,
        beforeCss,
        afterCss,
        thoughtCss,
        preferredMotion,
        isCustom: true,
    };
}

/**
 * 为单个样式配方构建带严格作用域的 CSS 规则字符串
 */
export function compileStyleRecipeCss(recipe) {
    if (!recipe || !recipe.id) return '';
    const id = sanitizeStyleId(recipe.id);
    const rules = [];
    if (recipe.dialogueCss) {
        rules.push(`.stbs-dialogue.stbs-style-${id} .stbs-body { ${sanitizeCssDeclarations(recipe.dialogueCss)} }`);
    }
    if (recipe.beforeCss) {
        rules.push(`.stbs-dialogue.stbs-style-${id} .stbs-body::before { ${sanitizeCssDeclarations(recipe.beforeCss)} }`);
    }
    if (recipe.afterCss) {
        rules.push(`.stbs-dialogue.stbs-style-${id} .stbs-body::after { ${sanitizeCssDeclarations(recipe.afterCss)} }`);
    }
    if (recipe.thoughtCss) {
        rules.push(`.stbs-thought.stbs-style-${id} .stbs-body { ${sanitizeCssDeclarations(recipe.thoughtCss)} }`);
    }
    return rules.join('\n');
}

/**
 * 将所有已保存的自定义样式（以及可选的一个临时预览样式）注入到页面 <style>
 */
export function injectCustomStylesCss(previewRecipe = null) {
    if (typeof document === 'undefined') return;
    let tag = document.getElementById(STYLE_TAG_ID);
    if (!tag) {
        tag = document.createElement('style');
        tag.id = STYLE_TAG_ID;
        document.head.appendChild(tag);
    }
    const s = getSettings();
    const customs = Array.isArray(s.customStyles) ? s.customStyles : [];
    const blocks = customs.map(compileStyleRecipeCss).filter(Boolean);
    if (previewRecipe) {
        blocks.push(compileStyleRecipeCss({ ...previewRecipe, id: '__preview__' }));
    }
    tag.textContent = blocks.join('\n');
}

/**
 * 保存/更新一条自定义样式到设置并立即生效
 */
export function saveCustomStyleRecipe(rawRecipe) {
    const norm = normalizeStyleRecipe(rawRecipe);
    if (!norm) throw new Error('样式配方无效：缺少可用 CSS 属性');
    const s = getSettings();
    if (!Array.isArray(s.customStyles)) s.customStyles = [];
    const idx = s.customStyles.findIndex((x) => x.id === norm.id);
    if (idx >= 0) s.customStyles[idx] = norm;
    else s.customStyles.push(norm);
    saveSettings();
    injectCustomStylesCss();
    return norm;
}

/**
 * 删除一条自定义样式
 */
export function deleteCustomStyleRecipe(styleId) {
    const s = getSettings();
    s.customStyles = (s.customStyles || []).filter((x) => x.id !== styleId);
    s.disabledStyles = (s.disabledStyles || []).filter((x) => x !== styleId);
    saveSettings();
    injectCustomStylesCss();
}

/**
 * 导出用户自定义样式 JSON
 */
export function exportCustomStylesJson() {
    const s = getSettings();
    return {
        schemaVersion: '1.0.0',
        format: 'ST-BubbleSkin-Styles',
        exportedAt: new Date().toISOString(),
        styles: (s.customStyles || []).map(({ isCustom, ...rest }) => rest),
    };
}

/**
 * 从模型输出文本中稳健提取 JSON 对象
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

const RANDOM_THEMES = [
    '古风竹简宣纸，带淡淡墨线与精致角标',
    '赛博朋克切角荧光线框，利落科技感',
    '日系少女手账便利贴，带斜贴半透明纸胶带',
    '欧式火漆信封，典雅双框与细金线光泽',
    '柔和糖果果冻胶囊，饱满高光Q弹可爱',
    '极简水墨留白诗笺，轻盈清冷高级感',
    '魔法星穹星芒纹框，梦幻细光晕',
    '复古打字机牛皮纸卡片，精致裁切感',
];

/**
 * 调用模型（酒馆当前 API 或自定义轻量 OpenAI 兼容小模型）生成一个新的气泡样式配方
 * @param {object} options
 * @param {string} [options.requirement] 用户要求；为空则随机挑选灵感主题
 * @param {'st_quiet' | 'custom_openai'} [options.provider]
 */
export async function generateStyleWithAI({ requirement = '', provider } = {}) {
    const s = getSettings();
    const aiCfg = s.ai || s.gender || {};
    const useProvider = provider || aiCfg.aiProvider || 'st_quiet';
    const themeHint = requirement.trim()
        ? requirement.trim()
        : RANDOM_THEMES[Math.floor(Math.random() * RANDOM_THEMES.length)];

    const systemMsg = [
        'You are a senior CSS UI designer for a chat bubble theme plugin (ST-BubbleSkin).',
        'Return ONLY a single valid JSON object (no markdown commentary outside JSON).',
        'STRICT RULES:',
        '1. Never hardcode fixed text/background colors; ALWAYS derive colors from CSS variables: var(--stbs-bg), var(--stbs-bg2), var(--stbs-text), var(--stbs-border), var(--stbs-accent), and color-mix(in srgb, ...).',
        '2. Never use url(), @import, expression(), or curly braces inside CSS values.',
        '3. Ensure mobile readability: keep padding >= 9px 13px and avoid cutting off text.',
        '4. JSON schema:',
        '{"id":"short-kebab-id","name":"2-6字中文样式名","badge":"AI","desc":"一句话风格说明","preferredMotion":"one of breathe|sheen|halo|float|undercurrent|mist|ripple","dialogueCss":"CSS declarations for .stbs-body","beforeCss":"optional ::before declarations or empty string","afterCss":"optional ::after declarations or empty string","thoughtCss":"optional small tweak for thought bubble or empty string"}',
    ].join('\n');

    const userMsg = `请设计一款独特好看的聊天气泡 CSS 样式配方，风格要求：${themeHint}。\n只输出符合上述 schema 的单个 JSON 对象，注意善用 var(--stbs-bg)、var(--stbs-bg2)、var(--stbs-border)、var(--stbs-accent) 与 color-mix()，保证日间和夜间模式都好看、不吃字。`;

    let rawText = '';

    if (useProvider === 'custom_openai') {
        const apiUrl = (aiCfg.customApiUrl || '').trim();
        const apiKey = (aiCfg.customApiKey || '').trim();
        const model = (aiCfg.customModel || '').trim();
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
                    temperature: 0.9,
                    max_tokens: 700,
                    messages: [
                        { role: 'system', content: systemMsg },
                        { role: 'user', content: userMsg },
                    ],
                }),
            });
            if (!res.ok) {
                throw new Error(`自定义模型接口返回 HTTP ${res.status}`);
            }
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
            responseLength: 600,
        });
    }

    const parsed = extractJsonObject(rawText);
    // 加一个短随机后缀防重名覆盖
    parsed.id = sanitizeStyleId(`${parsed.id || 'ai-style'}-${Date.now().toString(36).slice(-4)}`);
    parsed.badge = 'AI';
    const norm = normalizeStyleRecipe(parsed);
    if (!norm) {
        throw new Error('模型生成的样式缺少有效 CSS 声明，请再试一次');
    }
    return norm;
}
