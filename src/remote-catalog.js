/**
 * ST-BubbleSkin · 开源色卡库 & 样式库在线拉取与多格式适配器
 *
 * 支持一键打开内置开源源，或输入任意 HTTPS JSON URL：
 * - ST-BubbleSkin 原生色卡/样式 JSON
 * - Catppuccin 官方开源 palette.json (MIT) -> 自动合成 14 套莫兰迪日/夜色组
 * - Open Color 官方开源 open-color.json (MIT) -> 自动合成 13 套清澈日/夜色组
 * - 通用数组 [{ name, colors: [...] }] 或 { "色名": "#hex" } -> 自动生成合规日/夜色组
 */

import { parseColor, relativeLuminance } from './utils.js';
import { normalizeImportedPalette, validatePalette } from './palettes.js';
import { normalizeStyleRecipe } from './styles.js';

export const BUILTIN_PALETTE_SOURCES = [
    {
        id: 'oriental-36',
        name: '🎋 东方雅色 36 选（月白墨青·墨玉·靛金等双模精修）',
        license: 'MIT',
        url: 'https://cdn.jsdelivr.net/gh/909446008/ST-BubbleSkin@main/palettes/oriental-palettes.json',
        mirrors: [
            'https://fastly.jsdelivr.net/gh/909446008/ST-BubbleSkin@main/palettes/oriental-palettes.json',
            'https://raw.githubusercontent.com/909446008/ST-BubbleSkin/main/palettes/oriental-palettes.json',
        ],
        localFallback: '../palettes/oriental-palettes.json',
    },
    {
        id: 'community-pack',
        name: '🏮 精选社区色卡（国风·和风·马卡龙·赛博 16 套）',
        license: 'MIT / CC-BY-4.0',
        url: 'https://cdn.jsdelivr.net/gh/909446008/ST-BubbleSkin@main/palettes/community-palettes.json',
        mirrors: [
            'https://fastly.jsdelivr.net/gh/909446008/ST-BubbleSkin@main/palettes/community-palettes.json',
            'https://raw.githubusercontent.com/909446008/ST-BubbleSkin/main/palettes/community-palettes.json',
        ],
        localFallback: '../palettes/community-palettes.json',
    },
    {
        id: 'catppuccin',
        name: '🐱 Catppuccin 官方开源色板（14 套莫兰迪）',
        license: 'MIT',
        url: 'https://cdn.jsdelivr.net/gh/catppuccin/palette@main/palette.json',
        mirrors: [
            'https://fastly.jsdelivr.net/gh/catppuccin/palette@main/palette.json',
            'https://raw.githubusercontent.com/catppuccin/palette/main/palette.json',
        ],
    },
    {
        id: 'open-color',
        name: '🎨 Open Color 官方开源色板（13 色系）',
        license: 'MIT',
        url: 'https://cdn.jsdelivr.net/gh/yeun/open-color@master/open-color.json',
        mirrors: [
            'https://fastly.jsdelivr.net/gh/yeun/open-color@master/open-color.json',
            'https://raw.githubusercontent.com/yeun/open-color/master/open-color.json',
        ],
    },
    {
        id: 'coolors-open',
        name: '🌈 Coolors 开源色带库（4 色方案自动双模合成）',
        license: 'MIT',
        url: 'https://cdn.jsdelivr.net/gh/CristhGunners/Coolors@master/source/data/palette.json',
        mirrors: [
            'https://fastly.jsdelivr.net/gh/CristhGunners/Coolors@master/source/data/palette.json',
            'https://raw.githubusercontent.com/CristhGunners/Coolors/master/source/data/palette.json',
        ],
    },
];

export const BUILTIN_STYLE_SOURCES = [
    {
        id: 'community-styles',
        name: '✨ 精选社区样式包（手账·宣纸·终端·机甲等 8 款）',
        license: 'MIT',
        url: 'https://cdn.jsdelivr.net/gh/909446008/ST-BubbleSkin@main/palettes/community-styles.json',
        mirrors: [
            'https://fastly.jsdelivr.net/gh/909446008/ST-BubbleSkin@main/palettes/community-styles.json',
            'https://raw.githubusercontent.com/909446008/ST-BubbleSkin/main/palettes/community-styles.json',
        ],
        localFallback: '../palettes/community-styles.json',
    },
];

function rgbToHex(r, g, b) {
    const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
    return '#' + [clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function mixHex(hexA, hexB, weightA = 0.5) {
    const a = parseColor(hexA);
    const b = parseColor(hexB);
    if (!a || !b) return hexA || hexB || '#271e38';
    const w = Math.max(0, Math.min(1, weightA));
    return rgbToHex(
        a.r * w + b.r * (1 - w),
        a.g * w + b.g * (1 - w),
        a.b * w + b.b * (1 - w),
    );
}

/**
 * 从单一强调色（如 #c084fc）自动合成一套高对比度日/夜双模 6 槽位完整色组
 */
export function synthesizePaletteFromAccent(id, name, accentHex, lightAccentHex = null) {
    const accDark = accentHex || '#94a3b8';
    const accLight = lightAccentHex || mixHex(accDark, '#1e293b', 0.65);

    const darkBg = mixHex(accDark, '#12141d', 0.16);
    const darkBg2 = mixHex(accDark, '#0b0d14', 0.10);
    const darkBorder = mixHex(accDark, '#1e2433', 0.56);
    const darkAccent = mixHex(accDark, '#ffffff', 0.72);
    const darkAvatarBg = mixHex(accDark, '#ffffff', 0.48);
    const darkAvatarText = mixHex(accDark, '#0b0d14', 0.22);

    const lightBg = mixHex(accLight, '#ffffff', 0.08);
    const lightBg2 = mixHex(accLight, '#ffffff', 0.14);
    const lightBorder = mixHex(accLight, '#ffffff', 0.42);
    const lightText = mixHex(accLight, '#0f172a', 0.22);
    const lightAvatarBg = mixHex(accLight, '#ffffff', 0.26);
    const lightAvatarText = mixHex(accLight, '#0f172a', 0.20);

    return normalizeImportedPalette({
        id,
        name,
        enabled: true,
        dark: {
            bg: darkBg,
            bg2: darkBg2,
            text: '#f1f5f9',
            border: darkBorder,
            accent: darkAccent,
            avatarBg: darkAvatarBg,
            avatarText: darkAvatarText,
        },
        light: {
            bg: lightBg,
            bg2: lightBg2,
            text: lightText,
            border: lightBorder,
            accent: relativeLuminance(parseColor(accLight)) > 0.35 ? mixHex(accLight, '#0f172a', 0.55) : accLight,
            avatarBg: lightAvatarBg,
            avatarText: lightAvatarText,
        },
    });
}

/**
 * 自动识别并转换各类开源色卡 JSON 为 ST-BubbleSkin 色组列表
 */
export function adaptRemotePalettes(raw) {
    if (!raw || typeof raw !== 'object') return [];

    // 1. ST-BubbleSkin 原生格式
    if (Array.isArray(raw.characterPalettes)) {
        return raw.characterPalettes
            .map((item) => normalizeImportedPalette(item))
            .filter((p) => validatePalette(p).valid);
    }

    // 2. Catppuccin 官方 palette.json 格式（mocha + latte）
    if (raw.mocha?.colors && raw.latte?.colors) {
        const accentMap = [
            ['rosewater', '粉雪蔷薇'], ['flamingo', '火烈鸟粉'], ['pink', '樱花糖粉'],
            ['mauve', '淡紫丁香'], ['red', '覆盆子红'], ['maroon', '枣红酒渍'],
            ['peach', '蜜桃晚霞'], ['yellow', '奶酪暖黄'], ['green', '青苹果绿'],
            ['teal', '海风青绿'], ['sky', '晴空浅蓝'], ['sapphire', '蓝宝石青'],
            ['blue', '矢车菊蓝'], ['lavender', '薰衣草雾'],
        ];
        const mocha = raw.mocha.colors;
        const latte = raw.latte.colors;
        const list = [];
        for (const [key, cn] of accentMap) {
            if (!mocha[key]?.hex || !latte[key]?.hex) continue;
            list.push(synthesizePaletteFromAccent(`ctp-${key}`, `Catppuccin · ${cn}`, mocha[key].hex, latte[key].hex));
        }
        return list;
    }

    // 3. Open Color 官方 open-color.json 格式（每色系 0..9 十级数组）
    if (Array.isArray(raw.red) && raw.red.length >= 10 && Array.isArray(raw.blue)) {
        const cnMap = {
            gray: '冷雾灰', red: '绯红', pink: '樱粉', grape: '葡萄紫', violet: '紫罗兰',
            indigo: '靛青', blue: '晴蓝', cyan: '天青', teal: '松石绿', green: '翠绿',
            lime: '青柠', yellow: '向日葵黄', orange: '柑橘橙',
        };
        const list = [];
        for (const [key, scale] of Object.entries(raw)) {
            if (!Array.isArray(scale) || scale.length < 10) continue;
            list.push(normalizeImportedPalette({
                id: `oc-${key}`,
                name: `OpenColor · ${cnMap[key] || key}`,
                enabled: true,
                dark: {
                    bg: mixHex(scale[9], '#12151f', 0.34),
                    bg2: mixHex(scale[9], '#0a0c12', 0.24),
                    text: scale[0],
                    border: scale[7],
                    accent: scale[3],
                    avatarBg: scale[2],
                    avatarText: scale[9],
                },
                light: {
                    bg: scale[0],
                    bg2: scale[1],
                    text: mixHex(scale[9], '#0f172a', 0.55),
                    border: scale[3],
                    accent: scale[8],
                    avatarBg: scale[2],
                    avatarText: scale[9],
                },
            }));
        }
        return list;
    }

    // 4. 通用数组格式（直接是 ST 色组数组、Coolors 4色数组、或 [{name, hex/color/colors/1..4}]）
    const pickBestAccentFromList = (hexArr) => {
        let best = null;
        let bestSat = -1;
        for (const rawC of hexArr) {
            const c = String(rawC || '').trim();
            const hex = /^[0-9a-f]{6}$/i.test(c) ? `#${c}` : c;
            const rgb = parseColor(hex);
            if (!rgb) continue;
            const mx = Math.max(rgb.r, rgb.g, rgb.b);
            const mn = Math.min(rgb.r, rgb.g, rgb.b);
            const sat = (mx - mn) / (mx || 1);
            if (sat > bestSat) {
                bestSat = sat;
                best = hex;
            }
        }
        return best;
    };

    const arrayPayload = Array.isArray(raw)
        ? raw
        : (Array.isArray(raw.palettes) ? raw.palettes : (Array.isArray(raw.data) ? raw.data : null));

    if (arrayPayload) {
        const out = [];
        arrayPayload.slice(0, 60).forEach((item, idx) => {
            if (!item) return;
            if (Array.isArray(item)) {
                const best = pickBestAccentFromList(item);
                if (best) out.push(synthesizePaletteFromAccent(`band-${idx}`, `色带配色 #${idx + 1}`, best));
                return;
            }
            if (typeof item !== 'object') return;
            if (item.dark || item.light) {
                const p = normalizeImportedPalette(item);
                if (validatePalette(p).valid) out.push(p);
                return;
            }
            const band = [];
            for (const k of ['1', '2', '3', '4', '5', 'color1', 'color2', 'color3', 'color4']) {
                if (item[k]) band.push(item[k]);
            }
            if (Array.isArray(item.colors)) band.push(...item.colors);
            if (item.hex) band.push(item.hex);
            if (item.color) band.push(item.color);
            const best = pickBestAccentFromList(band);
            if (best) {
                out.push(synthesizePaletteFromAccent(
                    item.id || `remote-${idx}`,
                    item.name || item.label || `开源色卡 #${idx + 1}`,
                    best,
                ));
            }
        });
        return out;
    }

    // 5. 键值字典格式 { "黛蓝": "#345678", ... }
    const dictOut = [];
    for (const [k, v] of Object.entries(raw)) {
        if (typeof v === 'string' && parseColor(v)) {
            dictOut.push(synthesizePaletteFromAccent(`dict-${k.toLowerCase().replace(/[^a-z0-9]/g, '') || dictOut.length}`, k, v));
        }
    }
    return dictOut;
}

async function fetchJsonWithMirrors(urls, localFallback = null) {
    let lastErr = null;
    for (const u of urls) {
        if (!u) continue;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
            const res = await fetch(u, { cache: 'no-cache', signal: controller.signal });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return await res.json();
        } catch (err) {
            lastErr = err;
        } finally {
            clearTimeout(timer);
        }
    }
    if (localFallback) {
        const fallbackUrl = new URL(localFallback, import.meta.url);
        const res2 = await fetch(fallbackUrl.href, { cache: 'no-cache' });
        if (res2.ok) return await res2.json();
    }
    throw lastErr || new Error('拉取远程 JSON 失败');
}

/**
 * 拉取远程（支持多镜像自动故障转移与本地回退）色卡源
 */
export async function fetchPaletteSource(url, localFallback = null, mirrors = []) {
    const target = String(url || '').trim();
    if (!target) throw new Error('请输入有效的色卡 JSON 地址');

    const matchedBuiltin = BUILTIN_PALETTE_SOURCES.find((s) => s.url === target);
    const tryUrls = [target, ...(mirrors || []), ...(matchedBuiltin?.mirrors || [])];
    const fb = localFallback || matchedBuiltin?.localFallback || null;

    const data = await fetchJsonWithMirrors(Array.from(new Set(tryUrls)), fb);
    const palettes = adaptRemotePalettes(data);
    if (palettes.length === 0) {
        throw new Error('该 JSON 地址未解析出可用色组，请确认格式为色卡 JSON');
    }
    return palettes;
}

/**
 * 拉取远程（支持多镜像自动故障转移与本地回退）样式包
 */
export async function fetchStyleSource(url, localFallback = null, mirrors = []) {
    const target = String(url || '').trim();
    if (!target) throw new Error('请输入有效的样式 JSON 地址');

    const matchedBuiltin = BUILTIN_STYLE_SOURCES.find((s) => s.url === target);
    const tryUrls = [target, ...(mirrors || []), ...(matchedBuiltin?.mirrors || [])];
    const fb = localFallback || matchedBuiltin?.localFallback || null;

    const data = await fetchJsonWithMirrors(Array.from(new Set(tryUrls)), fb);
    const arr = Array.isArray(data) ? data : (Array.isArray(data?.styles) ? data.styles : [data]);
    const styles = arr.map(normalizeStyleRecipe).filter(Boolean);
    if (styles.length === 0) {
        throw new Error('该 JSON 地址未解析出可用气泡样式');
    }
    return styles;
}
