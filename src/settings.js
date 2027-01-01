/**
 * ST-BubbleSkin · 配置持久化与规则分组数据模型
 */

import { deepClone } from './utils.js';
import { emit } from './view-bus.js';

export const EXTENSION_KEY = 'st_bubble_skin';
const LOCAL_FALLBACK_KEY = 'ST_BubbleSkin_Settings_v1';

/**
 * 内置默认解析规则（分「对白组」「心声组」及「通用块组」）
 * 用户可自由开启/关闭、新增、修改、删除任意规则，支持同时生效兼容历史聊天记录。
 */
export const DEFAULT_BLOCK_DIALOGUE_TYPES = '对白, 对话, 说话, 台词, speech, dialogue, say';
export const DEFAULT_BLOCK_THOUGHT_TYPES = '心声, 内心, 独白, 心理, 想法, 思绪, thought, inner, mind';

export function createStandardBlockRule() {
    return {
        id: 'builtin-block-brackets',
        name: '标准块 [[BUBBLE|...]] ... [[END]]',
        enabled: true,
        builtin: true,
        openPattern: '^\\s*\\[\\[BUBBLE\\|([^\\]\\r\\n]+)\\]\\]\\s*$',
        closePattern: '^\\s*\\[\\[END\\]\\]\\s*$',
        dialogueTypes: DEFAULT_BLOCK_DIALOGUE_TYPES,
        thoughtTypes: DEFAULT_BLOCK_THOUGHT_TYPES,
        desc: '[[BUBBLE|type=对白|name=林晚|mood=温柔]] ... [[END]]',
    };
}

/**
 * 仅恢复插件自带的核心标准块规则（builtin-block-brackets），不复活其他预置规则，也不动任何自定义规则
 */
export function restoreStandardRuleOnly() {
    const s = getSettings();
    if (!s.ruleGroups || typeof s.ruleGroups !== 'object') {
        s.ruleGroups = { blockRules: [], dialogueRules: [], thoughtRules: [] };
    }
    if (!Array.isArray(s.ruleGroups.blockRules)) s.ruleGroups.blockRules = [];
    const std = createStandardBlockRule();
    const idx = s.ruleGroups.blockRules.findIndex((r) => r && r.id === std.id);
    if (idx >= 0) s.ruleGroups.blockRules[idx] = std;
    else s.ruleGroups.blockRules.unshift(std);
    saveSettings();
    return std;
}

export function createDefaultRuleGroups() {
    return {
        /** 块级标记规则（推荐默认，支持多行正文、原生 Markdown 与流式未闭合） */
        blockRules: [
            createStandardBlockRule(),
            {
                id: 'builtin-block-angle',
                name: '尖括号块 <<BUBBLE|...>> ... <<END>>',
                enabled: false,
                builtin: true,
                openPattern: '^\\s*<<BUBBLE\\|([^>\\r\\n]+)>>\\s*$',
                closePattern: '^\\s*<<END>>\\s*$',
                dialogueTypes: DEFAULT_BLOCK_DIALOGUE_TYPES,
                thoughtTypes: DEFAULT_BLOCK_THOUGHT_TYPES,
                desc: '<<BUBBLE|type=对白|name=林晚|mood=温柔>> ... <<END>>',
            },
        ],
        /** 对白组规则 */
        dialogueRules: [
            {
                id: 'builtin-dlg-cjk-4',
                name: '方括号四段【对话|姓名|心情|正文】',
                enabled: true,
                builtin: true,
                pattern: '^[\\s]*[【\\[](?:对话|对白|说话|台词|speech|dialogue)[|｜]([^|｜】\\]]+)[|｜]([^|｜】\\]]{1,12})[|｜]([\\s\\S]+?)[】\\]][\\s]*$',
                nameGroup: 1,
                moodGroup: 2,
                bodyGroup: 3,
                desc: '示例：【对话|知薇|温柔|你回来啦。】',
            },
            {
                id: 'builtin-dlg-cjk-3',
                name: '方括号三段【对话|姓名|正文】',
                enabled: true,
                builtin: true,
                pattern: '^[\\s]*[【\\[](?:对话|对白|说话|台词|speech|dialogue)[|｜]([^|｜】\\]]+)[|｜]([\\s\\S]+?)[】\\]][\\s]*$',
                nameGroup: 1,
                moodGroup: 0,
                bodyGroup: 2,
                desc: '示例：【对话|知薇|你回来啦。】',
            },
            {
                id: 'builtin-dlg-angle-pipe',
                name: '尖括号三段 <对话|姓名|正文>',
                enabled: false,
                builtin: true,
                pattern: '^[\\s]*[<＜\\[](?:对话|对白|说话|台词|talk)[|｜丨]([^|｜丨>＞\\]]+)[|｜丨]([\\s\\S]+?)[>＞\\]]?[\\s]*$',
                nameGroup: 1,
                moodGroup: 0,
                bodyGroup: 2,
                desc: '示例：<对话|知薇|你回来啦。>',
            },
            {
                id: 'builtin-dlg-colon',
                name: '剧本冒号 姓名：「对白」',
                enabled: false,
                builtin: true,
                pattern: '^\\s*([^\\s:：\\[\\]【】<>]{1,12})\\s*[:：]\\s*[「“]([^」”]+)[」”]\\s*$',
                nameGroup: 1,
                moodGroup: 0,
                bodyGroup: 2,
                desc: '示例：林晚：「快进来吧。」',
            },
            {
                id: 'builtin-dlg-quote-cjk',
                name: '直角引号 「…」 / 『…』',
                enabled: false,
                builtin: true,
                pattern: '^\\s*[「『]([^」』]+)[」』]\\s*$',
                nameGroup: 0,
                moodGroup: 0,
                bodyGroup: 1,
                desc: '独占行无署名对白，自动归属当前角色',
            },
            {
                id: 'builtin-dlg-quote-double',
                name: '双引号 “…” / ““…”” / "…"',
                enabled: false,
                builtin: true,
                pattern: '^\\s*[“"]{1,2}([^”"]+)[”"]{1,2}[。！？!?…]?\\s*$',
                nameGroup: 0,
                moodGroup: 0,
                bodyGroup: 1,
                desc: '独占行双引号或双层引号对白，自动归属当前角色',
            },
        ],
        /** 心声组规则 */
        thoughtRules: [
            {
                id: 'builtin-tht-cjk-4',
                name: '方括号四段【心声|姓名|心情|正文】',
                enabled: true,
                builtin: true,
                pattern: '^[\\s]*[【\\[](?:心声|内心|独白|心理|想法|thought|inner)[|｜]([^|｜】\\]]+)[|｜]([^|｜】\\]]{1,12})[|｜]([\\s\\S]+?)[】\\]][\\s]*$',
                nameGroup: 1,
                moodGroup: 2,
                bodyGroup: 3,
                desc: '示例：【心声|沈砚|警觉|她应该还没发现。】',
            },
            {
                id: 'builtin-tht-cjk-3',
                name: '方括号三段【心声|姓名|正文】',
                enabled: true,
                builtin: true,
                pattern: '^[\\s]*[【\\[](?:心声|内心|独白|心理|想法|thought|inner)[|｜]([^|｜】\\]]+)[|｜]([\\s\\S]+?)[】\\]][\\s]*$',
                nameGroup: 1,
                moodGroup: 0,
                bodyGroup: 2,
                desc: '示例：【心声|沈砚|她应该还没发现。】',
            },
            {
                id: 'builtin-tht-angle-pipe',
                name: '尖括号三段 <心声|姓名|正文>',
                enabled: false,
                builtin: true,
                pattern: '^[\\s]*[<＜\\[](?:心声|内心|独白|心理|想法|thought|inner)[|｜丨]([^|｜丨>＞\\]]+)[|｜丨]([\\s\\S]+?)[>＞\\]]?[\\s]*$',
                nameGroup: 1,
                moodGroup: 0,
                bodyGroup: 2,
                desc: '示例：<心声|沈砚|她应该还没发现。>',
            },
            {
                id: 'builtin-tht-asterisk',
                name: '星号斜体 *心声*',
                enabled: false,
                builtin: true,
                pattern: '^\\s*\\*([^*\\r\\n]+)\\*\\s*$',
                nameGroup: 0,
                moodGroup: 0,
                bodyGroup: 1,
                desc: '独占行 *内容* 或斜体心声，自动归属当前角色',
            },
            {
                id: 'builtin-tht-paren',
                name: '括号心理 （心声）/ (心声)',
                enabled: false,
                builtin: true,
                pattern: '^\\s*[（(]([^）)\\r\\n]+)[）)]\\s*$',
                nameGroup: 0,
                moodGroup: 0,
                bodyGroup: 1,
                desc: '独占行括号心声，自动归属当前角色',
            },
        ],
    };
}

export function createDefaultSettings() {
    return {
        enabled: true,
        /** 云端镜像登记表：精确文件名 → key，随 extensionSettings 跨设备同步 */
        cloudMirrorIds: { files: {}, orphans: [] },
        /** 主题模式：兼容保留 themeMode，同时支持独立的自动开关与手动日/夜偏好 */
        themeMode: 'auto',
        themeManual: 'dark',
        /** 面板整体皮肤：host（跟随酒馆主题，默认） | builtin（内置极简皮肤） */
        panelSkinMode: 'host',
        /** 心声头像风格：quiet（虚线思考点） | breathe（柔光呼吸） | minimal（极简细框） | film（柔焦胶片） */
        thoughtAvatarStyle: 'quiet',
        /** 正交气泡动效配置（对白/心声独立开关、独立全局/按人随机模式、三档强度） */
        motion: {
            dialogueEnabled: true,
            thoughtEnabled: true,
            /** global（全局统一） | per_character（按人稳定随机） */
            dialogueMode: 'global',
            dialogueMotion: 'breathe',
            thoughtMode: 'global',
            thoughtMotion: 'undercurrent',
            /** soft（轻柔推荐） | normal（标准） | vivid（醒目） */
            intensity: 'soft',
        },
        /** 是否让 {{user}} 角色气泡永远靠右显示（最高优先级，与全局对齐模式解耦） */
        alignUserRight: false,
        /** 全局对齐模式：left（全部居左） | alternate（交替左右） | fixed_speaker（按人定边） */
        bubbleAlignMode: 'left',
        /** 气泡正文字号：默认跟随酒馆主题，开启自定义后按 px 精确控制 */
        customFontSizeEnabled: false,
        customFontSize: 15,
        /** 气泡横向最大宽度占比（40%–100%，默认 100% 全展开） */
        bubbleMaxWidth: 100,
        /** 全局随机盐（点击“全员重摇”时更新，让所有未手动锁定的角色集体换装） */
        globalSeedSalt: '',
        /** 当前激活的场景主题预设名（仅作展示标记） */
        activeScenePreset: 'omni',
        /** 悬浮球按钮显示与位置 */
        fabVisible: true,
        fabPos: { side: 'right', topPercent: 68 },
        /** 完整渲染最近 N 层（0 表示不限）与更早楼层策略（lite 轻渲染 | none 不渲染） */
        renderLimit: 4,
        olderFloorMode: 'lite',
        /** 桌面端浮动面板记忆位置与尺寸（null 表示默认居中） */
        modalRect: null,
        /** 右侧预览区自定义样例文本（为空则使用内置剧情样例） */
        previewSampleText: '',
        /** 排版与显示元素控制 */
        density: 'normal', // compact | normal | relaxed
        showAvatar: true,
        showGenderBadge: true,
        showMoodBadge: true,
        avatarMode: 'auto_card', // auto_card | glyph
        narrationStyle: 'none', // none | line | paper
        inlineExtract: true,
        /** 流式输出气泡状态提示（如 讲话中…… / 思索中……） */
        streamingStatusEnabled: true,
        streamingDialogueLabel: '讲话中……',
        streamingThoughtLabel: '思索中……',
        /** 角色别名归并（自动启发式 + 手动映射 + 可选 AI 会话级归并） */
        aliasAutoMatch: true,
        aliasAiInfer: false,
        aliases: {},
        aliasSessionCache: {},
        aliasBlocklist: [],
        /** 自定义情绪色系与情绪胶囊样式覆盖 */
        customMoodBuckets: [],
        editedMoodBuckets: {},
        moodStyleMode: 'global', // global | per_mood
        moodGlobalShape: 'pill', // pill | tag | outline | glow | ribbon | stamp | slash
        /** 情绪展示模式与外置图标配置 */
        moodDisplayMode: 'both', // both（图标与文字） | badge（仅文字） | icon（仅图标）
        moodIconPreset: 'symbolic', // symbolic（物象） | emoji（表情）
        moodAiIconSource: 'emoji', // emoji | fluent-emoji-flat | lucide | twemoji | ph | pixelarticons
        moodBucketIcons: {},
        moodWordIcons: {},
        /** 多语言模型方案管理 + 按功能路由（空串=跟随默认模型） */
        aiProfiles: [],
        aiDefaultProfileId: '',
        aiRoutes: {
            style: '',
            palette: '',
            format: '',
            avatarPrompt: '',
            gender: '',
            alias: '',
            mood: '',
        },
        /** 各 AI 功能的自定义提示词覆盖 */
        aiPrompts: {},
        /** 多生图引擎方案配置（Metheus-Qing / OpenAI 兼容 / 第三方 NovelAI） */
        imageProfiles: [],
        imageDefaultProfileId: '',
        imageAutoReadContext: true,
        /** IndexedDB 头像库中锁定保护不被清理的 key 列表 */
        lockedAvatarKeys: [],
        /** 头像库单角色历史保留上限（重 Roll 保留旧图时的自动轮换阈值，0 表示不限制） */
        avatarHistoryLimitPerChar: 20,
        /** 右侧预览画布是否继承当前酒馆 UI 主题底色与字体 */
        previewFollowHostTheme: true,
        /** 独立隔离的双演示人物档案（不与真实聊天角色冲突，支持启用/停用、改名与重置） */
        demoProfile: createDemoCharacterOverride(),
        demoProfile2: createDemoCharacter2Override(),
        /** 样式启用状态与自定义/AI 生成样式池 */
        disabledStyles: [],
        customStyles: [],
        /** 角色色组覆盖/禁用与自定义色组 */
        disabledPalettes: [],
        customPalettes: [],
        /** 覆盖内置色组的编辑副本（按 palette.id 存储） */
        editedBuiltinPalettes: {},
        /** 用户手动心情映射：{ [normalizedMood]: bucketId } */
        moodOverrides: {},
        /** 角色手动覆盖（兼容旧版，已自动同步迁移至 characterProfiles） */
        characterOverrides: {},
        /** 独立 ID 角色方案池（支持启用/停用、彻底改名、同名多方案随机） */
        characterProfiles: [],
        /** 独立 ID 用户映射方案池（支持自定义自己气泡、多称呼映射、多套自设方案） */
        userProfiles: [],
        /** 用户自动识别：匹配当前酒馆 Persona 用户名 & 独立匹配「我」/「你」 */
        userMatchPersona: true,
        userMatchSelf: true,
        userMatchYou: true,
        userMatchPronouns: true,
        profilesMigratedV221: false,
        /** 数据库（龙血玄黄 shujuku）与记忆表格（柚月 ST-Memory-Context）同步配置 */
        memorySync: {
            source: 'auto', // auto | shujuku | gaigai
            autoSync: true,
            autoCreateChars: false,
            selectedTables: [], // 空数组=自动识别人物/角色相关表
            tableKeywords: '人物,角色,档案,主角,NPC,状态',
            fieldRules: {
                name: '姓名,角色名,名字,名称,角色,人物,name',
                gender: '性别,gender,sex',
                identity: '年龄,身份,职业,定位,阵营,头衔,关系,age,role',
                appearance: '外貌,长相,发型,发色,瞳色,衣着,服装,穿着,穿搭,外观,特征,服饰,装扮,appearance,outfit',
                note: '性格,备注,设定,背景,简介,状态,当前位置,情绪,好感,personality,status,note',
            },
        },
        /** 按 chatId 严格隔离的会话级角色信息：{ [chatKey]: { [norm]: { syncedText, syncedFields, syncedTables, manualNote, source, updatedAt } } } */
        chatCharacterInfo: {},
        /** 性别三层存储与可选模型补全 */
        gender: {
            /** 自动记录开关（开启后允许会话级自动缓存与补全写回） */
            autoRecord: true,
            /** 可选异步模型补全（默认关闭，防并发抢锁和额外耗费） */
            aiInferEnabled: false,
            /** 补全模式：st_quiet（酒馆当前 API） | custom_openai（自定义轻量小模型） */
            aiProvider: 'st_quiet',
            customApiUrl: '',
            customApiKey: '',
            customModel: '',
            /** 通过 /v1/models 拉取并缓存的可用模型列表 */
            fetchedModels: [],
            /** 会话级记录：{ [chatId]: { [normalizedName]: 'female' | 'male' | 'unknown' } } */
            sessionCache: {},
        },
        /** 规则分组（支持内置块格式 + 历史单行对白/心声规则 + 用户自定义扩展） */
        ruleGroups: createDefaultRuleGroups(),
    };
}

/**
 * 安全获取 SillyTavern / Luker 全局上下文
 */
export function getSTContext() {
    try {
        if (globalThis.SillyTavern && typeof globalThis.SillyTavern.getContext === 'function') {
            return globalThis.SillyTavern.getContext();
        }
    } catch {
        // ignore
    }
    return null;
}

/**
 * 就地补全缺省字段（不替换顶层对象引用，防止外部已持有的 settings 引用变成孤儿对象）
 */
function mergeDefaultsInPlace(target, defaults) {
    if (!target || typeof target !== 'object' || Array.isArray(target)) {
        return deepClone(defaults);
    }
    for (const key of Object.keys(defaults)) {
        const defVal = defaults[key];
        const curVal = target[key];
        if (curVal === undefined || curVal === null) {
            target[key] = deepClone(defVal);
        } else if (Array.isArray(defVal)) {
            if (!Array.isArray(curVal)) target[key] = deepClone(defVal);
        } else if (defVal && typeof defVal === 'object') {
            if (typeof curVal !== 'object' || Array.isArray(curVal)) {
                target[key] = deepClone(defVal);
            } else {
                mergeDefaultsInPlace(curVal, defVal);
            }
        }
    }
    return target;
}

let cachedSettings = null;
let initializedHostRef = null;
let settingsVersion = 1;

export function getSettingsVersion() {
    return settingsVersion;
}

/**
 * 增量补齐插件升级后新增的内置规则（不覆盖用户对已有规则的开关状态）
 */
function ensureBuiltinRulesMigrated(settings) {
    const defGroups = createDefaultRuleGroups();
    if (!settings.ruleGroups || typeof settings.ruleGroups !== 'object') {
        settings.ruleGroups = defGroups;
        settings.rulesInitialized = true;
        return;
    }
    for (const key of ['blockRules', 'dialogueRules', 'thoughtRules']) {
        if (!Array.isArray(settings.ruleGroups[key])) {
            settings.ruleGroups[key] = deepClone(defGroups[key]);
        }
    }
    // 仅首次未初始化时补齐默认规则；用户主动删除任意规则后不再强行复活
    if (!settings.rulesInitialized) {
        for (const key of ['blockRules', 'dialogueRules', 'thoughtRules']) {
            const existingIds = new Set(settings.ruleGroups[key].map((r) => r && r.id));
            for (const defRule of defGroups[key]) {
                if (!existingIds.has(defRule.id)) {
                    settings.ruleGroups[key].push(deepClone(defRule));
                }
            }
        }
        settings.rulesInitialized = true;
    }
}

export const DEMO_CHAR_KEY = '__stbs_demo__';
export const DEMO_CHAR_NAME = '林晚（示例）';
export const DEMO_CHAR_2_KEY = '__stbs_demo_2__';
export const DEMO_CHAR_2_NAME = '沈砚（示例）';

export function createDemoCharacterOverride() {
    return {
        enabled: true,
        displayName: DEMO_CHAR_NAME,
        gender: 'female',
        appearance: {
            identity: '22岁东亚年轻女性',
            hair: '齐肩深茶褐色微卷发',
            face: '琥珀金色大眼眸',
            outfit: '深海蓝立领风衣配米白衬衫内搭',
            extra: '右侧耳畔别一枚精致金色银杏发夹',
        },
        avatarUrl: 'assets/demo/warm-gentle.jpg',
        moodAvatars: {
            'warm-affection': 'assets/demo/warm-gentle.jpg',
            'bright-joy': 'assets/demo/bright-joy.jpg',
            'calm-serene': 'assets/demo/calm-serene.jpg',
            'melancholy-grief': 'assets/demo/melancholy-grief.jpg',
            'anger-fierce': 'assets/demo/anger-fierce.jpg',
            'alert-tense': 'assets/demo/alert-tense.jpg',
            'mystic-musing': 'assets/demo/mystic-musing.jpg',
            'firm-resolve': 'assets/demo/firm-resolve.jpg',
            'obsessive-desire': 'assets/demo/obsessive-desire.jpg',
            'dread-despair': 'assets/demo/dread-despair.jpg',
        },
    };
}

export function createDemoCharacter2Override() {
    return {
        enabled: true,
        displayName: DEMO_CHAR_2_NAME,
        gender: 'male',
        appearance: {
            identity: '24岁东亚清冷英俊年轻男性',
            hair: '清爽微凌乱乌黑短碎发',
            face: '深邃灰蓝色丹凤眼，高挺鼻梁',
            outfit: '炭黑立领长风衣配深灰高领针织衫内搭',
            extra: '鼻梁架一副极简细银框半框眼镜',
        },
        avatarUrl: 'assets/demo/shenyan/calm-serene.jpg',
        moodAvatars: {
            'warm-affection': 'assets/demo/shenyan/warm-affection.jpg',
            'bright-joy': 'assets/demo/shenyan/bright-joy.jpg',
            'calm-serene': 'assets/demo/shenyan/calm-serene.jpg',
            'melancholy-grief': 'assets/demo/shenyan/melancholy-grief.jpg',
            'anger-fierce': 'assets/demo/shenyan/anger-fierce.jpg',
            'alert-tense': 'assets/demo/shenyan/alert-tense.jpg',
            'mystic-musing': 'assets/demo/shenyan/mystic-musing.jpg',
            'firm-resolve': 'assets/demo/shenyan/firm-resolve.jpg',
            'obsessive-desire': 'assets/demo/shenyan/obsessive-desire.jpg',
            'dread-despair': 'assets/demo/shenyan/dread-despair.jpg',
        },
    };
}

function seedSingleDemo(cur, factory, fallbackName) {
    if (!cur || typeof cur !== 'object') return factory();
    if (cur.enabled === undefined) cur.enabled = true;
    if (!cur.displayName) cur.displayName = fallbackName;
    if (!cur.moodAvatars || typeof cur.moodAvatars !== 'object') cur.moodAvatars = factory().moodAvatars;
    if (!cur.avatarUrl && Object.keys(cur.moodAvatars).length === 0) {
        const defDemo = factory();
        cur.avatarUrl = defDemo.avatarUrl;
        cur.moodAvatars = defDemo.moodAvatars;
    }
    if (!cur.appearance) cur.appearance = factory().appearance;
    return cur;
}

function ensureDemoCharacterSeeded(settings) {
    settings.demoProfile = seedSingleDemo(settings.demoProfile, createDemoCharacterOverride, DEMO_CHAR_NAME);
    settings.demoProfile2 = seedSingleDemo(settings.demoProfile2, createDemoCharacter2Override, DEMO_CHAR_2_NAME);
    // 清理早期版本写入 characterOverrides['林晚'] 的自动演示壳，彻底与真实正文角色隔离
    const legacy = settings.characterOverrides?.['林晚'];
    if (legacy) {
        const isAutoDemo = String(legacy.avatarUrl || '').startsWith('assets/demo/')
            || (!legacy.avatarUrl && (!legacy.moodAvatars || Object.keys(legacy.moodAvatars).length === 0) && !legacy.paletteId && !legacy.styleId);
        if (isAutoDemo) delete settings.characterOverrides['林晚'];
    }
}

/**
 * 读取并初始化配置（稳定返回同一对象引用，彻底杜绝闭包修改丢失）
 */
export function getSettings() {
    const ctx = getSTContext();
    if (ctx && ctx.extensionSettings) {
        const hostObj = ctx.extensionSettings[EXTENSION_KEY];
        if (hostObj && hostObj === initializedHostRef && cachedSettings === hostObj) {
            return cachedSettings;
        }
        const defaults = createDefaultSettings();
        if (!hostObj || typeof hostObj !== 'object') {
            let fallback = null;
            try {
                const raw = localStorage.getItem(LOCAL_FALLBACK_KEY);
                if (raw) fallback = JSON.parse(raw);
            } catch { /* ignore */ }
            ctx.extensionSettings[EXTENSION_KEY] = mergeDefaultsInPlace(fallback || {}, defaults);
        } else {
            mergeDefaultsInPlace(hostObj, defaults);
        }
        ensureBuiltinRulesMigrated(ctx.extensionSettings[EXTENSION_KEY]);
        ensureDemoCharacterSeeded(ctx.extensionSettings[EXTENSION_KEY]);
        cachedSettings = ctx.extensionSettings[EXTENSION_KEY];
        initializedHostRef = cachedSettings;
        return cachedSettings;
    }

    if (!cachedSettings) {
        const defaults = createDefaultSettings();
        let saved = null;
        try {
            const raw = localStorage.getItem(LOCAL_FALLBACK_KEY);
            if (raw) saved = JSON.parse(raw);
        } catch { /* ignore */ }
        cachedSettings = mergeDefaultsInPlace(saved || {}, defaults);
        ensureBuiltinRulesMigrated(cachedSettings);
        ensureDemoCharacterSeeded(cachedSettings);
    }
    return cachedSettings;
}

/**
 * 持久化当前配置
 */
let localFallbackTimer = null;
function flushLocalFallback() {
    localFallbackTimer = null;
    try {
        // localStorage 兜底副本自动脱敏，绝不将 API Key 明文写入 localStorage
        const safeCopy = deepClone(getSettings());
        if (Array.isArray(safeCopy.aiProfiles)) safeCopy.aiProfiles.forEach((p) => { if (p) p.apiKey = ''; });
        if (Array.isArray(safeCopy.imageProfiles)) safeCopy.imageProfiles.forEach((p) => { if (p) p.apiKey = ''; });
        if (safeCopy.gender && typeof safeCopy.gender === 'object') safeCopy.gender.customApiKey = '';
        if (safeCopy.tts && typeof safeCopy.tts === 'object') safeCopy.tts.apiKey = '';
        localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify(safeCopy));
    } catch { /* ignore quota */ }
}

export function saveSettings() {
    settingsVersion++;
    const settings = getSettings();
    const ctx = getSTContext();
    if (ctx && ctx.extensionSettings) {
        ctx.extensionSettings[EXTENSION_KEY] = settings;
        initializedHostRef = settings;
        if (typeof ctx.saveSettingsDebounced === 'function') {
            ctx.saveSettingsDebounced();
        }
    }
    // 兜底副本体量大（含头像队列与人物资料），合并连续点击后的写入，避免每次操作都同步序列化
    if (localFallbackTimer) clearTimeout(localFallbackTimer);
    localFallbackTimer = setTimeout(flushLocalFallback, 800);
    emit('config:changed', { domains: ['all'], source: 'saveSettings' });
}

/**
 * 导出完整配置（默认自动脱敏清除所有 API Key 与会话私密资料，安全可分享）
 */
export function exportSettingsBundle({ includeSecrets = false } = {}) {
    const s = deepClone(getSettings());
    if (!includeSecrets) {
        if (Array.isArray(s.aiProfiles)) s.aiProfiles.forEach((p) => { if (p) p.apiKey = ''; });
        if (Array.isArray(s.imageProfiles)) s.imageProfiles.forEach((p) => { if (p) p.apiKey = ''; });
        if (s.gender && typeof s.gender === 'object') s.gender.customApiKey = '';
        if (s.tts && typeof s.tts === 'object') s.tts.apiKey = '';
        s.chatCharacterInfo = {};
    }
    return {
        format: 'ST-BubbleSkin-Config',
        schemaVersion: '1.0.0',
        exportedAt: new Date().toISOString(),
        sanitized: !includeSecrets,
        settings: s,
    };
}

/**
 * 导入完整配置包（导入脱敏包时自动保留本机同名模型/生图方案的已有密钥）
 */
export function importSettingsBundle(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new Error('JSON 格式无效');
    }
    if (obj.format && obj.format !== 'ST-BubbleSkin-Config') {
        throw new Error(`不是有效的 BubbleSkin 配置文件（检测到 ${obj.format}）`);
    }
    const incoming = obj.format === 'ST-BubbleSkin-Config' && obj.settings ? obj.settings : obj;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
        throw new Error('配置主体缺失或格式损坏');
    }
    const knownKeys = ['enabled', 'themeMode', 'ruleGroups', 'profiles', 'aiProfiles', 'customStyles', 'customPalettes', 'density', 'alignMode'];
    if (!knownKeys.some((k) => Object.prototype.hasOwnProperty.call(incoming, k))) {
        throw new Error('未识别到有效的 BubbleSkin 配置字段');
    }
    const prev = getSettings();
    if (typeof window !== 'undefined') {
        try { window.__stbsLastBackup = exportSettingsBundle({ includeSecrets: false }); } catch { /* ignore */ }
    }
    const prevAiKeys = new Map((prev.aiProfiles || []).filter((p) => p?.id && p.apiKey).map((p) => [p.id, p.apiKey]));
    const prevImgKeys = new Map((prev.imageProfiles || []).filter((p) => p?.id && p.apiKey).map((p) => [p.id, p.apiKey]));
    const prevLegacyKey = prev.gender?.customApiKey || '';
    const prevTtsKey = prev.tts?.apiKey || '';

    const defaults = createDefaultSettings();
    const merged = mergeDefaultsInPlace(deepClone(incoming), defaults);
    if (Array.isArray(merged.aiProfiles)) {
        merged.aiProfiles.forEach((p) => { if (p && !p.apiKey && prevAiKeys.has(p.id)) p.apiKey = prevAiKeys.get(p.id); });
    }
    if (Array.isArray(merged.imageProfiles)) {
        merged.imageProfiles.forEach((p) => { if (p && !p.apiKey && prevImgKeys.has(p.id)) p.apiKey = prevImgKeys.get(p.id); });
    }
    if (merged.gender && !merged.gender.customApiKey && prevLegacyKey) {
        merged.gender.customApiKey = prevLegacyKey;
    }
    if (merged.tts && !merged.tts.apiKey && prevTtsKey) {
        merged.tts.apiKey = prevTtsKey;
    }
    const ctx = getSTContext();
    if (ctx && ctx.extensionSettings) {
        ctx.extensionSettings[EXTENSION_KEY] = merged;
    }
    cachedSettings = merged;
    initializedHostRef = merged;
    saveSettings();
    return merged;
}
