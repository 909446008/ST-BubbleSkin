/**
 * ST-BubbleSkin · 全功能 AI 提示词注册表（支持查看、增删改 system/user 条目与恢复默认）
 */

import { deepClone } from './utils.js';
import { getSettings, saveSettings } from './settings.js';

export const PROMPT_TASKS = [
    {
        id: 'avatarPrompt',
        label: '头像提示词',
        vars: '{{name}} {{gender}} {{mood}} {{context}}',
        subTasks: [
            { id: 'avatarPromptNatural', label: '自然语言' },
            { id: 'avatarPromptTags', label: 'Tag 标签' },
        ],
    },
    { id: 'style', label: '生成样式', vars: '{{requirement}}' },
    { id: 'palette', label: '生成配色', vars: '{{requirement}} {{count}}' },
    { id: 'format', label: '生成格式', vars: '{{requirement}}' },
    { id: 'mood', label: '心情分桶', vars: '{{buckets}} {{words}}' },
    { id: 'moodDesign', label: '情绪样式设计', vars: '{{buckets}} {{requirement}}' },
    { id: 'gender', label: '性别识别', vars: '{{name}} {{context}}' },
    { id: 'alias', label: '别名识别', vars: '{{name}} {{known}} {{context}}' },
];

export const DEFAULT_AI_PROMPTS = {
    avatarPromptNatural: [
        {
            id: 'avn-sys-1',
            role: 'system',
            enabled: true,
            content: '你是自然语言绘画提示词专家（适配 MOSS、GPT-Image 等模型）。根据角色资料、性别与情绪，只输出一段简洁流畅的自然语言单人头肩肖像描写，聚焦发型发色、瞳色五官、服饰细节、神态表情与柔和光影。不要输出解释、标题、括号备注或引号。',
        },
        {
            id: 'avn-usr-1',
            role: 'user',
            enabled: true,
            content: '角色名：{{name}}\n性别：{{gender}}\n期望情绪神态：{{mood}}\n\n参考资料：\n{{context}}\n\n请直接输出自然语言头像提示词：',
        },
    ],
    avatarPromptTags: [
        {
            id: 'avt-sys-1',
            role: 'system',
            enabled: true,
            content: 'You are a Danbooru / NovelAI portrait tag expert. Output ONLY comma-separated English Danbooru tags for a solo head-and-shoulders character avatar (e.g., 1girl, silver long hair, red eyes, gentle smile, dark coat). Order: subject count/gender -> hair -> eyes -> expression -> outfit -> lighting/mood. NEVER output sentences, Chinese characters, explanations, or quotes.',
        },
        {
            id: 'avt-usr-1',
            role: 'user',
            enabled: true,
            content: 'Character: {{name}}\nGender: {{gender}}\nTarget mood/expression: {{mood}}\n\nReference context:\n{{context}}\n\nOutput ONLY English comma-separated Danbooru tags:',
        },
    ],
    style: [
        {
            id: 'st-sys-1',
            role: 'system',
            enabled: true,
            content: 'You are a senior CSS UI designer for ST-BubbleSkin. Return ONLY a valid JSON object. Never hardcode colors; derive colors from var(--stbs-bg), var(--stbs-bg2), var(--stbs-text), var(--stbs-border), var(--stbs-accent), and color-mix(). Never use url(), @import, expression(), or braces inside CSS values. Schema: {"id":"kebab-id","name":"2-6字中文名","badge":"AI","desc":"简短描述","preferredMotion":"breathe|sheen|halo|float|undercurrent|mist|ripple","dialogueCss":"...","beforeCss":"","afterCss":"","thoughtCss":""}',
        },
        {
            id: 'st-usr-1',
            role: 'user',
            enabled: true,
            content: '请设计一款独特的聊天气泡 CSS 样式配方，风格要求：{{requirement}}。只输出单个合法 JSON 对象。',
        },
    ],
    palette: [
        {
            id: 'pal-sys-1',
            role: 'system',
            enabled: true,
            content: 'You are a colorist for ST-BubbleSkin. Return ONLY a valid JSON object with {"characterPalettes":[...]}. Every palette must have dark and light 7-slot hex colors (bg,bg2,text,border,accent,avatarBg,avatarText) with WCAG contrast >= 7:1.',
        },
        {
            id: 'pal-usr-1',
            role: 'user',
            enabled: true,
            content: '请按以下主题创作 {{count}} 套风格统一且辨识度高的角色双模色组：{{requirement}}。只输出合法 JSON 对象。',
        },
    ],
    format: [
        {
            id: 'fmt-sys-1',
            role: 'system',
            enabled: true,
            content: 'You are a prompt engineer and JS RegExp author for ST-BubbleSkin. Return ONLY a valid JSON object with {title,promptText,dialogueRules,thoughtRules,blockRules,sampleOutput}. Avoid raw HTML angle brackets in new formats; ensure every regex matches sampleOutput.',
        },
        {
            id: 'fmt-usr-1',
            role: 'user',
            enabled: true,
            content: '用户的格式要求或待兼容示例：\n{{requirement}}\n\n请输出配套格式提示词、正则映射规则与自检 sampleOutput 的单个合法 JSON 对象。',
        },
    ],
    mood: [
        {
            id: 'md-sys-1',
            role: 'system',
            enabled: true,
            content: '你是情绪分类与视觉图标助手。严格只输出 JSON 数组，格式 [{"word":"原词","bucketId":"色系id","icon":"1个最贴切的Emoji或符号","iconQuery":"1到2个英文图标检索词"}]，不要输出任何额外文字。',
        },
        {
            id: 'md-usr-1',
            role: 'user',
            enabled: true,
            content: '可选情绪色系：\n{{buckets}}\n\n请将以下心情词逐一归入最贴切的色系 ID，并附带推荐图标与英文图标关键词：\n{{words}}',
        },
    ],
    moodDesign: [
        {
            id: 'mdd-sys-1',
            role: 'system',
            enabled: true,
            content: '你是 UI 视觉与色彩设计师。为给定情绪列表设计高分辨度的双模胶囊配色、形状与情绪图标。严格只输出单个 JSON 对象：{"items":[{"id":"情绪id","shape":"pill|tag|outline|glow|ribbon|stamp|slash","accentHex":"#rrggbb","icon":"1个贴切的Emoji或符号","iconQuery":"1到2个英文图标关键词"}]}。不同情绪的形状、色相与图标要尽量拉开区分度。',
        },
        {
            id: 'mdd-usr-1',
            role: 'user',
            enabled: true,
            content: '情绪列表：\n{{buckets}}\n\n风格要求：{{requirement}}\n\n请只输出 JSON 对象。',
        },
    ],
    gender: [
        {
            id: 'gd-sys-1',
            role: 'system',
            enabled: true,
            content: 'You classify character gender from context. Output only one English word: female, male, or unknown. Never guess without clues.',
        },
        {
            id: 'gd-usr-1',
            role: 'user',
            enabled: true,
            content: '请判断角色「{{name}}」的性别（只输出 female / male / unknown）：\n\n{{context}}',
        },
    ],
    alias: [
        {
            id: 'al-sys-1',
            role: 'system',
            enabled: true,
            content: 'Match a character alias to one exact name from the list, or output NONE. Output only the name or NONE.',
        },
        {
            id: 'al-usr-1',
            role: 'user',
            enabled: true,
            content: '已知角色名单：{{known}}\n新称呼：「{{name}}」\n若明确指代名单内某角色只输出该原名，否则输出 NONE。\n\n当前片段：\n{{context}}',
        },
    ],
};

export function getTaskPromptEntries(taskId) {
    const custom = getSettings().aiPrompts?.[taskId];
    if (Array.isArray(custom) && custom.length > 0) return deepClone(custom);
    return deepClone(DEFAULT_AI_PROMPTS[taskId] || []);
}

export function saveTaskPromptEntries(taskId, entries) {
    const s = getSettings();
    if (!s.aiPrompts) s.aiPrompts = {};
    s.aiPrompts[taskId] = deepClone(entries);
    saveSettings();
}

export function resetTaskPromptEntries(taskId) {
    const s = getSettings();
    if (s.aiPrompts) delete s.aiPrompts[taskId];
    saveSettings();
    return getTaskPromptEntries(taskId);
}

/**
 * 将指定功能的提示词条目渲染成 OpenAI messages 数组
 */
export function renderTaskMessages(taskId, vars = {}) {
    const entries = getTaskPromptEntries(taskId).filter((e) => e && e.enabled !== false && String(e.content || '').trim());
    return entries.map((e) => {
        let text = String(e.content || '');
        for (const [k, v] of Object.entries(vars)) {
            text = text.replaceAll(`{{${k}}}`, String(v ?? ''));
        }
        return {
            role: e.role === 'system' ? 'system' : 'user',
            content: text,
        };
    });
}
