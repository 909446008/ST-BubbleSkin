/**
 * ST-BubbleSkin · 色卡池、样式与色组双维度分配、三层心情路由、导入对比度检查
 */

import { hashString, normalizeName, contrastRatio, deepClone, toHalfWidth } from './utils.js';
import { getSettings, getSTContext } from './settings.js';

let defaultPack = null;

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
    return defaultPack;
}

/**
 * 允许测试或离线演示直接注入色卡包
 */
export function setDefaultPalettePack(pack) {
    defaultPack = pack;
}

export function getDefaultPalettePack() {
    return defaultPack;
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
    const settings = getSettings();
    const disabled = new Set(settings.disabledPalettes || []);
    const edited = settings.editedBuiltinPalettes || {};

    const builtins = ((defaultPack && defaultPack.characterPalettes) || []).map((p) => {
        const merged = edited[p.id] ? { ...deepClone(p), ...deepClone(edited[p.id]), id: p.id } : deepClone(p);
        return {
            ...merged,
            isBuiltin: true,
            enabled: !disabled.has(p.id),
        };
    });

    const customs = (settings.customPalettes || []).map((p) => ({
        ...deepClone(p),
        isBuiltin: false,
        enabled: !disabled.has(p.id),
    }));

    return [...builtins, ...customs];
}

/**
 * 获取当前启用的角色色组池
 */
export function getEnabledPalettes() {
    const all = getAllPalettes();
    const enabled = all.filter((p) => p.enabled);
    return enabled.length > 0 ? enabled : all;
}

/**
 * 获取所有心情家族桶
 */
export function getMoodBuckets() {
    return (defaultPack && Array.isArray(defaultPack.moodBuckets)) ? defaultPack.moodBuckets : [];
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
export function resolveCharacterVisual({ rawName, isUnknown, unknownIndex = 0, messageSeed = '' }) {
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
    const override = (settings.characterOverrides && settings.characterOverrides[norm]) || {};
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
                    temperature: 0.85,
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
