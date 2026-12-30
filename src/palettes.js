/**
 * ST-BubbleSkin · 色卡池、样式与色组双维度分配、三层心情路由、导入对比度检查
 */

import { hashString, normalizeName, contrastRatio, parseColor, deepClone, toHalfWidth } from './utils.js';
import { getSettings, saveSettings, getSettingsVersion } from './settings.js';
import { requestAiCompletion } from './ai-client.js';
import { renderTaskMessages } from './ai-prompts.js';
import { resolveAiIconValue } from './mood-icons.js';

let defaultPack = null;
let packRevision = 0;
let cachedPalettesKey = '';
let cachedPalettesVal = null;
let cachedMoodBucketsKey = '';
let cachedMoodBucketsVal = null;

/**
 * 加载内置默认色卡 JSON（使用 import.meta.url，兼容任意安装路径）
 */
export async function loadDefaultPalettePack() {
    if (defaultPack) return defaultPack;
    const url = new URL('../palettes/default-palettes.json', import.meta.url);
    const res = await fetch(url.href, { cache: 'no-cache' });
    if (!res.ok) {
        throw new Error(`加载默认色卡失败: HTTP ${res.status}`);
    }
    defaultPack = await res.json();
    packRevision += 1;
    return defaultPack;
}

/**
 * 允许测试或离线演示直接注入色卡包
 */
export function setDefaultPalettePack(pack) {
    defaultPack = pack;
    packRevision += 1;
}

/**
 * 获取所有可用样式定义（内置 9 种 + 社区导入/AI 生成的自定义样式）
 */
export function getAllStyles() {
    const builtins = ((defaultPack && Array.isArray(defaultPack.styles)) ? defaultPack.styles : []).map((s) => ({
        ...s,
        isCustom: false,
    }));
    const customs = (getSettings().customStyles || []).map((s) => ({
        ...s,
        isCustom: true,
    }));
    return [...builtins, ...customs];
}

/**
 * 获取启用的样式列表（若全被禁用，则回退全部以防崩溃）
 */
export function getEnabledStyles() {
    const all = getAllStyles();
    const disabled = new Set(getSettings().disabledStyles || []);
    const enabled = all.filter((s) => !disabled.has(s.id));
    return enabled.length > 0 ? enabled : all;
}

/**
 * 获取合并后的完整角色色组列表（内置池 + 编辑覆盖 + 用户自定义池）
 */
export function getAllPalettes() {
    const cacheKey = `${packRevision}:${getSettingsVersion()}`;
    if (cachedPalettesVal && cachedPalettesKey === cacheKey) {
        return cachedPalettesVal;
    }
    const settings = getSettings();
    const disabled = new Set(settings.disabledPalettes || []);
    const edited = settings.editedBuiltinPalettes || {};

    const builtins = ((defaultPack && defaultPack.characterPalettes) || []).map((p) => {
        const merged = edited[p.id] ? { ...deepClone(p), ...deepClone(edited[p.id]), id: p.id } : p;
        return {
            ...merged,
            isBuiltin: true,
            enabled: !disabled.has(p.id),
        };
    });

    const customs = (settings.customPalettes || []).map((p) => ({
        ...p,
        isBuiltin: false,
        enabled: !disabled.has(p.id),
    }));

    cachedPalettesKey = cacheKey;
    cachedPalettesVal = [...builtins, ...customs];
    return cachedPalettesVal;
}

/**
 * 获取当前启用的角色色组池
 */
export function getEnabledPalettes() {
    const all = getAllPalettes();
    const enabled = all.filter((p) => p.enabled);
    return enabled.length > 0 ? enabled : all;
}

export const MOOD_SHAPES = [
    { id: 'pill', name: '圆润药丸' },
    { id: 'tag', name: '直角切标' },
    { id: 'outline', name: '镂空细框' },
    { id: 'glow', name: '柔光微晕' },
    { id: 'ribbon', name: '色条徽章' },
    { id: 'stamp', name: '虚线印章' },
    { id: 'slash', name: '斜切锐角' },
];

const DEFAULT_SHAPE_BY_BUCKET = {
    'warm-affection': 'pill',
    'warm-gentle': 'pill',
    'joy-bright': 'glow',
    'calm-cool': 'tag',
    'shy-tender': 'glow',
    'melancholy-grief': 'outline',
    'anger-fierce': 'slash',
    'alert-tense': 'tag',
    'mystic-musing': 'stamp',
    'firm-resolve': 'ribbon',
    'obsessive-desire': 'stamp',
    'dread-despair': 'slash',
};

export function synthesizeMoodColorsFromHex(accentHex) {
    const rgb = parseColor(accentHex || '#8b5cf6') || { r: 139, g: 92, b: 246 };
    const { r, g, b } = rgb;
    const mix = (a, t, w) => Math.round(a * (1 - w) + t * w);
    return {
        dark: {
            bg: `rgba(${r}, ${g}, ${b}, 0.25)`,
            border: `rgba(${mix(r, 255, 0.25)}, ${mix(g, 255, 0.25)}, ${mix(b, 255, 0.25)}, 0.58)`,
            text: `rgb(${mix(r, 255, 0.74)}, ${mix(g, 255, 0.74)}, ${mix(b, 255, 0.74)})`,
        },
        light: {
            bg: `rgba(${r}, ${g}, ${b}, 0.14)`,
            border: `rgba(${r}, ${g}, ${b}, 0.46)`,
            text: `rgb(${mix(r, 15, 0.45)}, ${mix(g, 23, 0.45)}, ${mix(b, 42, 0.45)})`,
        },
    };
}

/**
 * 获取所有心情家族桶（内置 10 桶 + 用户自定义情绪色系 + 单色系样式覆盖）
 */
export function getMoodBuckets() {
    const cacheKey = `${packRevision}:${getSettingsVersion()}`;
    if (cachedMoodBucketsVal && cachedMoodBucketsKey === cacheKey) {
        return cachedMoodBucketsVal;
    }
    const s = getSettings();
    const edited = s.editedMoodBuckets || {};
    const builtins = (defaultPack && Array.isArray(defaultPack.moodBuckets)) ? defaultPack.moodBuckets : [];
    const customs = Array.isArray(s.customMoodBuckets) ? s.customMoodBuckets : [];
    const mergeOv = (b, isBuiltin) => {
        const ov = edited[b.id] || {};
        return {
            ...b,
            isBuiltin,
            shape: ov.shape || b.shape || DEFAULT_SHAPE_BY_BUCKET[b.id] || 'pill',
            dark: ov.dark ? { ...b.dark, ...ov.dark } : b.dark,
            light: ov.light ? { ...b.light, ...ov.light } : b.light,
        };
    };
    cachedMoodBucketsKey = cacheKey;
    cachedMoodBucketsVal = [
        ...builtins.map((b) => mergeOv(b, true)),
        ...customs.map((b) => mergeOv(b, false)),
    ];
    return cachedMoodBucketsVal;
}

export function getEffectiveMoodShape(bucket) {
    const s = getSettings();
    if (s.moodStyleMode === 'per_mood') {
        return bucket?.shape || 'pill';
    }
    return s.moodGlobalShape || 'pill';
}

export function saveMoodBucketStyle(bucketId, patch) {
    const s = getSettings();
    if (!s.editedMoodBuckets) s.editedMoodBuckets = {};
    const prev = s.editedMoodBuckets[bucketId] || {};
    s.editedMoodBuckets[bucketId] = {
        ...prev,
        ...(patch.shape ? { shape: patch.shape } : {}),
        ...(patch.dark ? { dark: { ...(prev.dark || {}), ...patch.dark } } : {}),
        ...(patch.light ? { light: { ...(prev.light || {}), ...patch.light } } : {}),
    };
    saveSettings();
}

export function resetMoodBucketStyles() {
    const s = getSettings();
    s.editedMoodBuckets = {};
    s.moodStyleMode = 'global';
    s.moodGlobalShape = 'pill';
    saveSettings();
}

export async function designMoodBucketsWithAI(requirement = '', iconSource = '') {
    const buckets = getMoodBuckets();
    const validShapes = new Set(MOOD_SHAPES.map((x) => x.id));
    const listStr = buckets.map((b) => `- ${b.id}: ${b.name}`).join('\n');
    const reqText = String(requirement || '').trim() || '高辨识度，不同情绪在色相与形态上有清晰视觉区分';
    const prefSource = iconSource || getSettings().moodAiIconSource || 'emoji';
    const raw = await requestAiCompletion({
        task: 'moodDesign',
        messages: renderTaskMessages('moodDesign', { buckets: listStr, requirement: reqText }),
        temperature: 0.85,
        maxTokens: 2400,
        timeoutMs: 55000,
    });
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('模型未返回有效设计 JSON');
    const parsed = JSON.parse(m[0]);
    const arr = Array.isArray(parsed.items) ? parsed.items : [];
    const validIds = new Set(buckets.map((b) => b.id));
    const matched = arr.filter((x) => x && validIds.has(x.id));
    const result = await Promise.all(matched.map(async (x) => {
        const shape = validShapes.has(x.shape) ? x.shape : 'pill';
        const colors = synthesizeMoodColorsFromHex(x.accentHex || '#8b5cf6');
        const icon = await resolveAiIconValue(x.icon || '', x.iconQuery || '', prefSource);
        return { id: x.id, shape, icon, ...colors };
    }));
    if (result.length === 0) throw new Error('模型未返回有效情绪样式方案');
    return result;
}

/**
 * 新建自定义情绪色系（自动由单主色合成日/夜高对比度胶囊配色）
 */
export function createCustomMoodBucket({ name, accentHex, keywords = [] }) {
    const cleanName = String(name || '').trim().slice(0, 12);
    if (!cleanName) throw new Error('请填写情绪色系名称');
    const rgb = parseColor(accentHex || '#8b5cf6') || { r: 139, g: 92, b: 246 };
    const { r, g, b } = rgb;
    const mix = (a, t, w) => Math.round(a * (1 - w) + t * w);
    const dkText = `rgb(${mix(r, 255, 0.72)}, ${mix(g, 255, 0.72)}, ${mix(b, 255, 0.72)})`;
    const ltText = `rgb(${mix(r, 15, 0.45)}, ${mix(g, 23, 0.45)}, ${mix(b, 42, 0.45)})`;
    const kws = Array.isArray(keywords)
        ? keywords
        : String(keywords || '').split(/[,，、\s\r\n]+/).map((s) => s.trim()).filter(Boolean);
    const item = {
        id: `cmood-${Date.now().toString(36)}`,
        name: cleanName,
        accentHex: accentHex || '#8b5cf6',
        dark: { bg: `rgba(${r}, ${g}, ${b}, 0.25)`, border: `rgba(${mix(r, 255, 0.25)}, ${mix(g, 255, 0.25)}, ${mix(b, 255, 0.25)}, 0.58)`, text: dkText },
        light: { bg: `rgba(${r}, ${g}, ${b}, 0.14)`, border: `rgba(${r}, ${g}, ${b}, 0.45)`, text: ltText },
        keywords: kws,
        isBuiltin: false,
    };
    const s = getSettings();
    if (!Array.isArray(s.customMoodBuckets)) s.customMoodBuckets = [];
    s.customMoodBuckets.push(item);
    saveSettings();
    return item;
}

export function deleteCustomMoodBucket(bucketId) {
    const s = getSettings();
    s.customMoodBuckets = (s.customMoodBuckets || []).filter((b) => b.id !== bucketId);
    if (s.moodOverrides) {
        for (const [k, v] of Object.entries(s.moodOverrides)) {
            if (v === bucketId) delete s.moodOverrides[k];
        }
    }
    saveSettings();
}

/**
 * AI 批量将 1 个或多个心情词归入当前情绪色系，返回 [{ word, bucketId }] 供用户微调确认
 */
export async function classifyMoodsWithAI(rawInput, iconSource = '') {
    const words = Array.from(new Set(
        String(rawInput || '')
            .split(/[,，、;；|\r\n]+/)
            .map((w) => normalizeMood(w))
            .filter(Boolean),
    ));
    if (words.length === 0) throw new Error('请输入至少一个心情词');
    const buckets = getMoodBuckets();
    const prefSource = iconSource || getSettings().moodAiIconSource || 'emoji';
    const bucketDesc = buckets.map((b) => `- ${b.id}: ${b.name}（${(b.keywords || []).slice(0, 6).join('、')}）`).join('\n');
    const raw = await requestAiCompletion({
        task: 'mood',
        messages: renderTaskMessages('mood', { buckets: bucketDesc, words: words.join('、') }),
        temperature: 0.15,
        maxTokens: Math.min(1000, 100 + words.length * 60),
        timeoutMs: 25000,
    });
    const m = raw.match(/\[[\s\S]*\]/);
    if (!m) throw new Error('模型未返回有效分类 JSON');
    const arr = JSON.parse(m[0]);
    const validIds = new Set(buckets.map((b) => b.id));
    return Promise.all(words.map(async (w) => {
        const hit = arr.find((x) => normalizeMood(x?.word) === w);
        const bid = hit && validIds.has(hit.bucketId) ? hit.bucketId : (resolveMoodBucket(w)?.bucket?.id || buckets[0].id);
        const icon = await resolveAiIconValue(hit?.icon || '', hit?.iconQuery || w, prefSource);
        return { word: w, bucketId: bid, icon };
    }));
}

/**
 * 按姓名确定性分配「色组 + 样式」（双维度独立哈希 + 色组 preferredStyles 软加权 + 手动覆盖优先）
 * - 已知角色：跨会话、跨角色卡完全稳定
 * - 未知角色：按消息内出现顺序 unknownIndex 临时分配，不落库、不撞脸
 *
 * @param {object} params
 * @param {string} params.rawName
 * @param {boolean} params.isUnknown
 * @param {number} params.unknownIndex
 * @param {string} [params.messageSeed]
 */
export function resolveCharacterVisual({ rawName, isUnknown, unknownIndex = 0, messageSeed = '', profileOverride = null }) {
    const settings = getSettings();
    const enabledPalettes = getEnabledPalettes();
    const enabledStyles = getEnabledStyles();
    const allPalettes = getAllPalettes();
    const allStyles = getAllStyles();

    if (enabledPalettes.length === 0 || enabledStyles.length === 0) {
        return { palette: null, style: { id: 'pill', name: '圆润泡泡' } };
    }

    // 1. 未知角色：仅按当前消息内出现顺序临时分配，不读手动覆盖也不落库
    if (isUnknown) {
        const baseHash = hashString(`unknown::${messageSeed}`, 0x9e3779b9);
        const pIdx = (baseHash + unknownIndex * 5) % enabledPalettes.length;
        const sIdx = ((baseHash >>> 8) + unknownIndex * 3) % enabledStyles.length;
        return {
            palette: enabledPalettes[pIdx],
            style: enabledStyles[sIdx],
        };
    }

    const norm = normalizeName(rawName);
    const override = profileOverride
        || (norm === '__stbs_demo__'
            ? (settings.demoProfile || {})
            : ((settings.characterOverrides && settings.characterOverrides[norm]) || {}));
    const globalSalt = settings.globalSeedSalt ? `::g${settings.globalSeedSalt}` : '';
    const salt = `${globalSalt}${override.rerollSalt ? `::r${override.rerollSalt}` : ''}`;

    // 2. 色组：手动锁 > 确定性哈希（独立盐值）
    let palette = null;
    if (override.paletteId) {
        palette = allPalettes.find((p) => p.id === override.paletteId) || null;
    }
    if (!palette) {
        const pHash = hashString(`palette::${norm}${salt}`, 0x811c9dc5);
        palette = enabledPalettes[pHash % enabledPalettes.length];
    }

    // 3. 样式：手动锁 > 独立维度确定性哈希（带 preferredStyles 软加权，不强制绑定）
    let style = null;
    if (override.styleId) {
        style = allStyles.find((s) => s.id === override.styleId) || null;
    }
    if (!style) {
        const sHash = hashString(`style::${norm}${salt}`, 0x27d4eb2d);
        const prefIds = Array.isArray(palette.preferredStyles) ? palette.preferredStyles : [];
        const enabledPref = enabledStyles.filter((s) => prefIds.includes(s.id));
        // 约 55% 概率走色组偏爱样式做软加权，45% 均匀分布到全样式池，保持多样且绝对稳定
        if (enabledPref.length > 0 && (sHash % 100) < 55) {
            style = enabledPref[(sHash >>> 7) % enabledPref.length];
        } else {
            style = enabledStyles[(sHash >>> 3) % enabledStyles.length];
        }
    }

    return { palette, style };
}

/**
 * 规范化心情词
 */
export function normalizeMood(rawMood) {
    return toHalfWidth(String(rawMood ?? ''))
        .trim()
        .replace(/^[\[\]【】()（）""''「」『』#]+|[\[\]【】()（）""''「」『』#。，,!！?？]+$/g, '')
        .trim()
        .toLowerCase();
}

/**
 * 三层心情路由（胶囊色与角色色组完全解耦）：
 * 1. 用户手动映射（最高优先）
 * 2. 内置中文情绪词根语义归桶（先精确命中，再按词根长度降序子串匹配，避免"暴怒"撞成治愈绿）
 * 3. 确定性哈希兜底（开放词不穷举、同词永远同桶）
 *
 * @param {string} rawMood
 * @returns {{ bucket: object, matchedBy: 'manual' | 'keyword' | 'hash' } | null}
 */
export function resolveMoodBucket(rawMood) {
    const mood = normalizeMood(rawMood);
    if (!mood) return null;
    const buckets = getMoodBuckets();
    if (buckets.length === 0) return null;

    const settings = getSettings();
    const overrides = settings.moodOverrides || {};

    // 第 1 层：手动映射
    if (overrides[mood]) {
        const hit = buckets.find((b) => b.id === overrides[mood]);
        if (hit) return { bucket: hit, matchedBy: 'manual' };
    }

    // 第 2 层：内置语义词根匹配（精确命中优先，其次最长子串匹配）
    let bestBucket = null;
    let bestLen = 0;
    for (const bucket of buckets) {
        const kws = Array.isArray(bucket.keywords) ? bucket.keywords : [];
        for (const kw of kws) {
            const k = String(kw).toLowerCase();
            if (!k) continue;
            if (mood === k) {
                return { bucket, matchedBy: 'keyword' };
            }
            if (mood.includes(k) && k.length > bestLen) {
                bestLen = k.length;
                bestBucket = bucket;
            }
        }
    }
    if (bestBucket) {
        return { bucket: bestBucket, matchedBy: 'keyword' };
    }

    // 第 3 层：确定性哈希兜底
    const idx = hashString(`mood::${mood}`, 0x517cc1b7) % buckets.length;
    return { bucket: buckets[idx], matchedBy: 'hash' };
}

/**
 * 检查单个色组的对比度与字段完整性（导入时警告但不阻塞）
 * @param {object} palette
 * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
 */
export function validatePalette(palette) {
    const errors = [];
    const warnings = [];
    if (!palette || typeof palette !== 'object') {
        return { valid: false, errors: ['色组必须是对象'], warnings };
    }
    if (!palette.id || typeof palette.id !== 'string') {
        errors.push('缺少字符串字段 id');
    }
    if (!palette.name || typeof palette.name !== 'string') {
        errors.push('缺少字符串字段 name');
    }

    const requiredSlots = ['bg', 'text', 'border', 'accent', 'avatarBg'];
    const modes = ['dark', 'light'];
    let hasAtLeastOneMode = false;

    for (const m of modes) {
        if (!palette[m]) continue;
        hasAtLeastOneMode = true;
        for (const slot of requiredSlots) {
            if (!palette[m][slot]) {
                warnings.push(`[${palette.name || palette.id}] ${m} 模式缺少 ${slot}，将使用兜底值`);
            }
        }
        const ratio = contrastRatio(palette[m].bg, palette[m].text);
        if (ratio !== null && ratio < 4.5) {
            warnings.push(`[${palette.name || palette.id}] ${m} 模式正文/背景对比度仅 ${ratio.toFixed(2)}:1（建议 ≥ 4.5:1）`);
        }
        if (palette[m].avatarBg && palette[m].avatarText) {
            const avRatio = contrastRatio(palette[m].avatarBg, palette[m].avatarText);
            if (avRatio !== null && avRatio < 3.0) {
                warnings.push(`[${palette.name || palette.id}] ${m} 模式头像字/底对比度仅 ${avRatio.toFixed(2)}:1（建议 ≥ 3.0:1）`);
            }
        }
    }

    if (!hasAtLeastOneMode) {
        errors.push('色组必须至少包含 dark 或 light 配色对象');
    }

    return { valid: errors.length === 0, errors, warnings };
}

/**
 * 规范化导入的色组对象（如果只提供了单一模式，自动补齐另一模式缺省字段，确保渲染不报错）
 */
export function normalizeImportedPalette(raw) {
    const fallbackDark = {
        bg: '#232730', bg2: '#181b22', text: '#eef0f5', border: '#5c6475',
        accent: '#aeb8cc', avatarBg: '#cbd3e3', avatarText: '#1e232e',
    };
    const fallbackLight = {
        bg: '#f3f5f8', bg2: '#e6e9f0', text: '#1f2430', border: '#b5bdcc',
        accent: '#4d576b', avatarBg: '#cfd5e2', avatarText: '#1d222d',
    };

    const fillMode = (src, fb) => {
        const merged = { ...fb, ...(src || {}) };
        if (!merged.bg2) merged.bg2 = merged.bg;
        if (!merged.avatarText) merged.avatarText = fb.avatarText;
        return merged;
    };

    return {
        id: String(raw.id || `custom-${Date.now().toString(36)}`).trim(),
        name: String(raw.name || '未命名色组').trim(),
        enabled: raw.enabled !== false,
        preferredStyles: Array.isArray(raw.preferredStyles) ? raw.preferredStyles : [],
        dark: fillMode(raw.dark || raw.light, fallbackDark),
        light: fillMode(raw.light || raw.dark, fallbackLight),
    };
}

/**
 * 导出当前完整色卡池 JSON（可直接被本插件重新导入）
 */
export function exportPalettePackJson() {
    return {
        schemaVersion: '1.0.0',
        format: 'ST-BubbleSkin-Palettes',
        exportedAt: new Date().toISOString(),
        license: defaultPack?.license || 'CC-BY-4.0 / MIT',
        sources: defaultPack?.sources || [],
        characterPalettes: getAllPalettes().map(({ isBuiltin, ...rest }) => rest),
    };
}

/**
 * 若 AI 生成的色组正文对比度不足 4.5:1，自动兜底校准文字色确保可读性
 */
export function autoFixPaletteContrast(rawPal) {
    const pal = normalizeImportedPalette(rawPal);
    const fixMode = (modeObj, isDark) => {
        const r = contrastRatio(modeObj.bg, modeObj.text);
        if (r !== null && r < 4.5) {
            modeObj.text = isDark ? '#f1f5f9' : '#182030';
        }
        const avR = contrastRatio(modeObj.avatarBg, modeObj.avatarText);
        if (avR !== null && avR < 3.5) {
            const bgDark = contrastRatio(modeObj.avatarBg, '#ffffff') > contrastRatio(modeObj.avatarBg, '#111827');
            modeObj.avatarText = bgDark ? '#f8fafc' : '#111827';
        }
    };
    fixMode(pal.dark, true);
    fixMode(pal.light, false);
    return pal;
}

const RANDOM_PALETTE_THEMES = [
    '中国古典敦煌壁画色系（石青、朱砂、泥金）',
    '江南烟雨园林（黛瓦、月白、雨过天青）',
    '东京雨夜赛博（电光蓝、霓虹紫、冷翡翠）',
    '法式甜点屋（覆盆子慕斯、开心果、海盐焦糖）',
    '北欧极光与雪松（冰川青、极光绿、暮色灰蓝）',
    '哥特古堡烛火（酒红天鹅绒、古铜金、暗夜墨紫）',
];

/**
 * 🤖 AI 色卡工坊：按用户要求或随机主题一次生成 1~3 套日/夜双模 6 槽位色组（自动对比度校准）
 */
export async function generatePalettesWithAI({ requirement = '', count = 3, provider } = {}) {
    const s = getSettings();
    const g = s.gender || {};
    const useProvider = provider || g.aiProvider || 'st_quiet';
    const num = Math.max(1, Math.min(4, Number(count) || 3));
    const themeHint = requirement.trim()
        ? requirement.trim()
        : RANDOM_PALETTE_THEMES[Math.floor(Math.random() * RANDOM_PALETTE_THEMES.length)];

    const systemMsg = [
        'You are a master colorist and UI palette designer for ST-BubbleSkin.',
        'Return ONLY a single valid JSON object with NO commentary outside JSON.',
        'REQUIREMENTS:',
        `1. Generate exactly ${num} distinct, harmonious character color palettes matching the theme.`,
        '2. Every color must be a valid 6-digit hex like "#1d2438".',
        '3. Each palette MUST have both "dark" (deep rich bg, crisp light text, contrast >= 7:1) and "light" (soft pale tinted bg, deep dark text, contrast >= 7:1).',
        '4. Optional "preferredStyles" can pick 2-3 from: ["pill","card","glass","double","gradient","stamp","folded","neon","scroll"].',
        '5. JSON schema:',
        '{"characterPalettes":[{"id":"short-kebab-id","name":"4-8字优雅中文色组名","preferredStyles":["folded","glass"],"dark":{"bg":"#1e2236","bg2":"#141828","text":"#eef1fc","border":"#4f5fa8","accent":"#95a7ff","avatarBg":"#bec9ff","avatarText":"#18204a"},"light":{"bg":"#f0f2fc","bg2":"#e2e7fa","text":"#1b234a","border":"#a2b0e8","accent":"#3f52b0","avatarBg":"#c5cff7","avatarText":"#171e42"}}]}',
    ].join('\n');

    const userMsg = `请按以下主题创作 ${num} 套风格统一又彼此区分度高的角色气泡双模色组（每套含日间和夜间高对比度 7 槽位色值）：\n主题：${themeHint}\n只输出合法 JSON 对象。`;

    const rawText = await requestAiCompletion({
        task: 'palette',
        messages: renderTaskMessages('palette', { requirement: themeHint, count: num }),
        temperature: 0.85,
        maxTokens: 4096,
        timeoutMs: 65000,
    });

    const sClean = String(rawText || '').trim();
    const fenced = sClean.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const cand = fenced ? fenced[1].trim() : sClean;
    const start = cand.indexOf('{');
    const end = cand.lastIndexOf('}');
    if (start === -1 || end <= start) throw new Error('模型未返回有效色卡 JSON');
    const parsed = JSON.parse(cand.slice(start, end + 1));
    const arr = Array.isArray(parsed.characterPalettes) ? parsed.characterPalettes : (Array.isArray(parsed) ? parsed : [parsed]);

    const stamp = Date.now().toString(36).slice(-4);
    const out = arr
        .filter((x) => x && typeof x === 'object')
        .map((item, idx) => {
            const fixed = autoFixPaletteContrast({
                ...item,
                id: `ai-${String(item.id || `pal-${idx}`).replace(/[^a-z0-9_-]/gi, '').toLowerCase()}-${stamp}`,
            });
            return fixed;
        })
        .filter((p) => validatePalette(p).valid);

    if (out.length === 0) throw new Error('模型未生成有效色组，请再试一次');
    return out;
}
