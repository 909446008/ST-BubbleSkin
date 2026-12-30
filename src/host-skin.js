/**
 * ST-BubbleSkin · 面板皮肤跟随酒馆主题引擎（日/夜双模同色系衍生 + WCAG 对比度安全校正）
 * - panelSkinMode = 'host'（默认）：采样酒馆真实聊天卡片底色/字色/边框色/字体，
 *   当与酒馆原明暗同向时直接使用真实底色；当用户切换至反向模式（如米色主题切夜间、或深色主题切日间）时，
 *   完整保留酒馆主题色相基因，自动合成专属深色/浅色同色系面板，绝不偷懒回退默认冷灰皮肤。
 * - panelSkinMode = 'builtin'：清除宿主覆盖变量，回退至内置极简深/浅皮肤。
 */

import { sampleHostChatSurface, parseColor, contrastRatio } from './utils.js';

const HOST_VARS = [
    '--stbs-host-bg',
    '--stbs-host-sub',
    '--stbs-host-card',
    '--stbs-host-input',
    '--stbs-host-border',
    '--stbs-host-border-soft',
    '--stbs-host-text',
    '--stbs-host-title',
    '--stbs-host-muted',
    '--stbs-host-btn',
    '--stbs-host-btn-hover',
    '--stbs-host-font',
];

function mixRgb(a, b, t) {
    return {
        r: Math.round(a.r * (1 - t) + b.r * t),
        g: Math.round(a.g * (1 - t) + b.g * t),
        b: Math.round(a.b * (1 - t) + b.b * t),
        a: 1,
    };
}

function rgbToHsl({ r, g, b }) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        h /= 6;
    }
    return { h: h * 360, s, l };
}

function hslToRgb(h, s, l) {
    const hn = (((h % 360) + 360) % 360) / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t) => {
        let x = t;
        if (x < 0) x += 1;
        if (x > 1) x -= 1;
        if (x < 1 / 6) return p + (q - p) * 6 * x;
        if (x < 1 / 2) return q;
        if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
        return p;
    };
    return {
        r: Math.round((s === 0 ? l : hue2rgb(hn + 1 / 3)) * 255),
        g: Math.round((s === 0 ? l : hue2rgb(hn)) * 255),
        b: Math.round((s === 0 ? l : hue2rgb(hn - 1 / 3)) * 255),
        a: 1,
    };
}

function toRgbCss(c, alpha = 1) {
    if (alpha >= 0.999) return `rgb(${c.r}, ${c.g}, ${c.b})`;
    return `rgba(${c.r}, ${c.g}, ${c.b}, ${Number(alpha.toFixed(2))})`;
}

export function clearHostPanelSkin() {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    html.classList.remove('stbs-panel-host-skin');
    for (const k of HOST_VARS) html.style.removeProperty(k);
}

/**
 * 同步面板整体皮肤（同时作用于设置面板、悬浮球、快捷浮层和全部子浮层）
 */
export function syncPanelSkin({ panelSkinMode = 'host', effMode = 'dark' } = {}) {
    if (typeof document === 'undefined') return { active: false, mode: effMode };
    if (panelSkinMode === 'builtin') {
        clearHostPanelSkin();
        return { active: false, mode: effMode };
    }

    const surf = sampleHostChatSurface();
    const seedRgb = (surf.hasBg && surf.bgRgba && surf.bgRgba.a >= 0.35)
        ? surf.bgRgba
        : (surf.accentColor ? parseColor(surf.accentColor) : (surf.textRgba || null));
    if (!seedRgb) {
        clearHostPanelSkin();
        return { active: false, mode: effMode };
    }

    const targetLight = effMode === 'light';
    const white = { r: 255, g: 255, b: 255 };
    const darkInk = { r: 24, g: 22, b: 28 };
    const pureDark = { r: 14, g: 16, b: 22 };
    const pureLight = { r: 244, g: 244, b: 248 };

    const seedHsl = rgbToHsl(seedRgb);
    const samePolarity = surf.hasBg && surf.bgRgba && surf.bgRgba.a >= 0.45 && surf.mode === effMode;

    let base;
    if (samePolarity) {
        base = surf.bgRgba.a >= 0.92
            ? { r: surf.bgRgba.r, g: surf.bgRgba.g, b: surf.bgRgba.b }
            : mixRgb(targetLight ? pureLight : pureDark, surf.bgRgba, surf.bgRgba.a);
    } else if (targetLight) {
        // 深色酒馆主题切日间：保留原主题色相基因，衍生雅致同色系浅纸底
        base = hslToRgb(seedHsl.h, Math.min(0.28, Math.max(0.08, seedHsl.s * 0.55)), 0.945);
    } else {
        // 浅色酒馆主题（如暖米纸）切夜间：保留原主题暖/冷色相基因，衍生高质感暗夜底
        const darkSat = Math.min(0.26, Math.max(0.08, seedHsl.s * 0.48));
        base = hslToRgb(seedHsl.h, darkSat, 0.125);
    }

    const card = targetLight
        ? mixRgb(base, white, 0.46)
        : hslToRgb(seedHsl.h, Math.min(0.24, Math.max(0.07, seedHsl.s * 0.45)), samePolarity ? Math.min(0.22, rgbToHsl(base).l + 0.045) : 0.165);
    const sub = targetLight ? mixRgb(base, darkInk, 0.045) : mixRgb(base, pureDark, 0.34);
    const input = targetLight ? mixRgb(base, white, 0.66) : mixRgb(base, pureDark, 0.44);
    const btn = targetLight ? mixRgb(base, white, 0.54) : mixRgb(card, white, 0.06);
    const btnHover = targetLight ? mixRgb(base, darkInk, 0.06) : mixRgb(card, white, 0.12);

    // 文字色：同向优先用宿主字色，反向按同色系合成高对比暖/冷字色，并强制 WCAG >= 5.5
    let fg = (samePolarity && surf.textRgba)
        ? { r: surf.textRgba.r, g: surf.textRgba.g, b: surf.textRgba.b }
        : (targetLight
            ? hslToRgb(seedHsl.h, Math.min(0.25, seedHsl.s * 0.45), 0.18)
            : hslToRgb(seedHsl.h, Math.min(0.32, Math.max(0.10, seedHsl.s * 0.5)), 0.90));
    if ((contrastRatio(base, fg) || 0) < 5.5) {
        fg = targetLight ? { r: 30, g: 28, b: 34 } : { r: 238, g: 236, b: 232 };
    }
    const title = targetLight ? mixRgb(fg, pureDark, 0.28) : mixRgb(fg, white, 0.32);
    const muted = mixRgb(fg, base, 0.34);

    const rawBd = surf.borderColor ? parseColor(surf.borderColor) : null;
    const bdBase = rawBd
        ? (samePolarity ? rawBd : hslToRgb(rgbToHsl(rawBd).h, Math.min(0.35, rgbToHsl(rawBd).s), targetLight ? 0.38 : 0.72))
        : fg;

    const html = document.documentElement;
    html.style.setProperty('--stbs-host-bg', toRgbCss(base));
    html.style.setProperty('--stbs-host-sub', toRgbCss(sub));
    html.style.setProperty('--stbs-host-card', toRgbCss(card));
    html.style.setProperty('--stbs-host-input', toRgbCss(input));
    html.style.setProperty('--stbs-host-border', toRgbCss(bdBase, targetLight ? 0.32 : 0.28));
    html.style.setProperty('--stbs-host-border-soft', toRgbCss(bdBase, targetLight ? 0.18 : 0.16));
    html.style.setProperty('--stbs-host-text', toRgbCss(fg));
    html.style.setProperty('--stbs-host-title', toRgbCss(title));
    html.style.setProperty('--stbs-host-muted', toRgbCss(muted));
    html.style.setProperty('--stbs-host-btn', toRgbCss(btn));
    html.style.setProperty('--stbs-host-btn-hover', toRgbCss(btnHover));
    if (surf.fontFamily) html.style.setProperty('--stbs-host-font', surf.fontFamily);
    else html.style.removeProperty('--stbs-host-font');
    html.classList.add('stbs-panel-host-skin');
    return { active: true, mode: effMode, derived: !samePolarity };
}
