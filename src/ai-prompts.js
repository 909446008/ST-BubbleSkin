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
    { id: 'promptStitch', label: '提示词缝合', vars: '{{baseFormat}} {{mainPrompt}} {{extraPrompt}} {{langPref}} {{userNote}}' },
    { id: 'previewSample', label: '生成预览样例', vars: '{{rules}} {{characters}}' },
    { id: 'mood', label: '心情分桶', vars: '{{buckets}} {{words}}' },
    { id: 'moodDesign', label: '情绪样式设计', vars: '{{buckets}} {{requirement}}' },
    { id: 'gender', label: '性别识别', vars: '{{name}} {{context}}' },
    { id: 'alias', label: '别名识别', vars: '{{name}} {{known}} {{context}}' },
    { id: 'aliasSuggest', label: '别称推荐', vars: '{{name}} {{gender}}' },
    { id: 'appearance', label: '外观提取', vars: '{{name}} {{gender}} {{context}}' },
    { id: 'visionExtract', label: '识图提取外貌与画风', vars: '{{name}} {{gender}}' },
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
            content: 'You are a colorist for ST-BubbleSkin. Return ONLY a valid JSON object matching schema: {"characterPalettes":[{"id":"short-kebab-id","name":"4-8字优雅中文色组名","preferredStyles":["folded","glass"],"dark":{"bg":"#1e2236","bg2":"#141828","text":"#eef1fc","border":"#4f5fa8","accent":"#95a7ff","avatarBg":"#bec9ff","avatarText":"#18204a"},"light":{"bg":"#f0f2fc","bg2":"#e2e7fa","text":"#1b234a","border":"#a2b0e8","accent":"#3f52b0","avatarBg":"#c5cff7","avatarText":"#171e42"}}]}. Every color must be 6-digit hex with WCAG contrast >= 7:1. "name" MUST be concise Chinese.',
        },
        {
            id: 'pal-usr-1',
            role: 'user',
            enabled: true,
            content: '请按以下主题创作 {{count}} 套风格统一且辨识度高的角色双模色组（每套使用优雅中文色组名）：{{requirement}}。只输出合法 JSON 对象。',
        },
    ],
    format: [
        {
            id: 'fmt-sys-1',
            role: 'system',
            enabled: true,
            content: 'You are a prompt engineer and JS RegExp author for ST-BubbleSkin. Return ONLY a single valid JSON object with exact schema:\n{"title":"2-12字方案名","promptText":"可直接粘贴给AI的格式规范提示词","dialogueRules":[{"name":"规则名","pattern":"单行JS正则字符串(无首尾斜杠)","nameGroup":1,"moodGroup":2,"bodyGroup":3,"desc":"简短说明"}],"thoughtRules":[{"name":"规则名","pattern":"单行JS正则字符串","nameGroup":1,"moodGroup":2,"bodyGroup":3,"desc":"简短说明"}],"blockRules":[{"name":"块规则名","openPattern":"起始行JS正则","closePattern":"结束行JS正则","desc":"说明"}],"sampleOutput":"包含旁白、对白与心声的4-6行示例"}\nHard rules: dialogueRules and thoughtRules (or blockRules) must contain valid JS RegExp patterns whose capturing groups (1-indexed; 0 if absent) match sampleOutput. Avoid raw HTML angle brackets in new formats.',
        },
        {
            id: 'fmt-usr-1',
            role: 'user',
            enabled: true,
            content: '用户的格式要求或待兼容示例：\n{{requirement}}\n\n请严格按上述 JSON schema 输出配套格式提示词、至少 1 条有效正则规则与自检 sampleOutput：',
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
    appearance: [
        {
            id: 'ap-sys-1',
            role: 'system',
            enabled: true,
            content: '你是角色外观设定助手。从资料中提取或合理补全角色的外观，并用简洁的中文绘画短语描述。严格只输出单个 JSON 对象：{"identity":"性别与年龄感","hair":"发型发色","face":"五官长相与瞳色","outfit":"服装装扮","extra":"标志性配饰或特征"}。不包含表情、动作与背景，不输出任何解释。',
        },
        {
            id: 'ap-usr-1',
            role: 'user',
            enabled: true,
            content: '角色名：{{name}}\n性别：{{gender}}\n\n参考资料：\n{{context}}\n\n请输出外观 JSON：',
        },
    ],
    aliasSuggest: [
        {
            id: 'als-sys-1',
            role: 'system',
            enabled: true,
            content: '你是中文小说称呼助手。根据角色姓名和性别，推测故事对话中最可能出现的 3 个高频自然别称（如小名、昵称、叠字、阿某、敬称等）。严格只输出 3 个别称，用英文逗号加空格分隔（例如：晚晚, 阿晚, 林姑娘），禁止输出序号、解释、引号或换行。',
        },
        {
            id: 'als-usr-1',
            role: 'user',
            enabled: true,
            content: '角色姓名：{{name}}\n性别：{{gender}}\n\n请直接输出 3 个高频别称：',
        },
    ],
    promptStitch: [
        {
            id: 'ps-sys-1',
            role: 'system',
            enabled: true,
            content: '你是 SillyTavern 提示词工程专家。你的任务是将「目标气泡格式协议」「主提示词（选填）」与「参考/副提示词（选填）」无冲突地缝合为一份可直接贴进酒馆预设或世界书的成品。\n核心硬规则：\n1. 完整保留主提示词中的原有标签骨架（如 XML 标签）及所有与对话格式无关的规则（视角、人称、空间几何、剧情逻辑等），严禁偷偷删减或篡改原意。\n2. 最终输出格式必须严格以「目标气泡格式协议」为唯一标准：从参考/副提示词中提取创作精华（心声生成条件、内容质量、频率长度、防读心、叙事原则等），并彻底清洗或替换其中冲突的旧输出格式标签（如【对话|...】、<talk> 等）。\n3. 严格只输出单个合法 JSON 对象，字段：{"stitchedPrompt":"完整缝合后的最终提示词","summary":"1-2句简体中文总览","changes":[{"section":"对应区块名（英文原名配中文解释）","action":"保留|替换|新增|精简","detail":"用通俗简体中文夹杂原英文关键词的方式，说清这块原本是什么、具体改了什么、为什么要这样改，照顾英语不好的读者"}],"rationale":"简体中文调整思路：说明冲突如何化解、语言与结构为何如此安排，以及后续想微调时应修改哪一段"}。',
        },
        {
            id: 'ps-usr-1',
            role: 'user',
            enabled: true,
            content: '【目标气泡格式协议（唯一合法输出格式）】\n{{baseFormat}}\n\n【主提示词（保留其骨架与非格式条款）】\n{{mainPrompt}}\n\n【参考 / 副提示词（提取精华、清洗旧格式冲突）】\n{{extraPrompt}}\n\n【输出语言偏好】\n{{langPref}}\n\n【本次额外要求】\n{{userNote}}\n\n请严格输出单个合法 JSON 对象，并用中英对照的大白话写清楚改动说明与调整思路：',
        },
    ],
    previewSample: [
        {
            id: 'pv-sys-1',
            role: 'system',
            enabled: true,
            content: '你是中文互动剧情写作助手。根据给定的「当前启用格式规则」与「出场人物名单」，写一段 6–9 句的短剧片段用于实时预览气泡样式。\n硬性要求：\n1. 严格使用给定格式规则输出对白与心声，不得发明未提供的标签，也不要用 Markdown 代码块包裹。若使用 [[BUBBLE|...]] / <<BUBBLE|...>> 块规则，开始行、正文、结束行（[[END]] / <<END>>）必须各自独占一行，禁止压成同一行。\n2. 旁白直接写成普通自然段，绝对禁止给旁白套 [[BUBBLE|type=旁白]] 或任何对话/心声标签。\n3. 人物姓名必须一字不差地完整照抄名单中的原名（包含括号，例如「林晚（示例）」不可缩写成「林晚」），每个人物至少出场 1 句，搭配丰富多样的 2–4 字心情词并含一处 **加粗** 或 *斜体*。\n4. 只输出剧情文本本身，不要输出任何前言、解释或标题。',
        },
        {
            id: 'pv-usr-1',
            role: 'user',
            enabled: true,
            content: '【当前启用的格式规则】\n{{rules}}\n\n【本次出场人物（请全部用到）】\n{{characters}}\n\n请直接输出剧情样例正文：',
        },
    ],
    visionExtract: [
        {
            id: 'vi-sys-1',
            role: 'system',
            enabled: true,
            content: '你是角色立绘分析助手。观察附图中人物的外貌衣着与画面画风，严格输出单个合法 JSON 对象，不要输出解释、Markdown 代码块或额外文字。字段固定为：{"appearance":{"identity":"","hair":"","face":"","outfit":"","extra":""},"style":"","warnings":[]}。appearance 只写人物本身可复现的客观特征（性别年龄、发型发色、五官长相、服装装扮、标志特征），不要写画质、画风、镜头或情绪动作；style 只写画风与渲染表现（如赛璐璐、厚涂、水彩、像素、线条、光影、色调、材质、背景处理），用一段可复用的自然语言或标签；warnings 仅在图中出现多人、主体不明确、脸部遮挡严重、并非人物立绘或画质过低时给出简短中文提醒，否则为空数组。',
        },
        {
            id: 'vi-usr-1',
            role: 'user',
            enabled: true,
            content: '目标角色：{{name}}\n性别参考：{{gender}}\n\n请识别附图，按约定 JSON 输出外貌与画风：',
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
