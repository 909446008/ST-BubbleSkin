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
    '--stbs-host-panel-bg',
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
    '--stbs-host-accent',
    '--stbs-host-accent-2',
    '--stbs-host-accent-soft',
    '--stbs-host-accent-border',
    '--stbs-host-accent-text',
    '--stbs-host-backdrop',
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
export function syncPanelSkin({ panelSkinMode = 'host', effMode = 'dark', force = false } = {}) {
    if (typeof document === 'undefined') return { active: false, mode: effMode };
    if (panelSkinMode === 'builtin') {
        clearHostPanelSkin();
        return { active: false, mode: effMode };
    }

    const surf = sampleHostChatSurface({ force });
    const rawBg = (surf.drawerBgRgba && surf.drawerBgRgba.a >= 0.42)
        ? surf.drawerBgRgba
        : ((surf.hasBg && surf.bgRgba && surf.bgRgba.a >= 0.15) ? surf.bgRgba : null);
    const seedRgb = rawBg || surf.accentRgba || (surf.accentColor ? parseColor(surf.accentColor) : (surf.textRgba || null));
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
    const accentRgb = surf.accentRgba || (surf.accentColor ? parseColor(surf.accentColor) : null);
    const hueSeed = (seedHsl.s < 0.08 && accentRgb) ? rgbToHsl(accentRgb).h : seedHsl.h;
    const samePolarity = Boolean(rawBg && surf.mode === effMode);

    let base;
    if (samePolarity) {
        base = rawBg.a >= 0.90
            ? { r: rawBg.r, g: rawBg.g, b: rawBg.b }
            : mixRgb(targetLight ? pureLight : pureDark, rawBg, Math.max(0.55, rawBg.a));
    } else if (targetLight) {
        base = hslToRgb(hueSeed, Math.min(0.26, Math.max(0.08, (accentRgb ? 0.22 : seedHsl.s * 0.55))), 0.955);
    } else {
        const darkSat = Math.min(0.24, Math.max(0.08, (accentRgb ? 0.20 : seedHsl.s * 0.48)));
        base = hslToRgb(hueSeed, darkSat, 0.125);
    }

    const isGlassHost = Boolean(samePolarity && surf.backdropBlur && rawBg && rawBg.a < 0.94);
    const panelBgCss = isGlassHost ? toRgbCss(base, Math.max(0.80, Math.min(0.90, rawBg.a))) : toRgbCss(base);
    const card = targetLight
        ? mixRgb(base, white, 0.46)
        : hslToRgb(hueSeed, Math.min(0.22, Math.max(0.06, seedHsl.s * 0.45)), samePolarity ? Math.min(0.22, rgbToHsl(base).l + 0.045) : 0.165);
    const sub = targetLight ? mixRgb(base, darkInk, 0.045) : mixRgb(base, pureDark, 0.34);
    const input = targetLight ? mixRgb(base, white, 0.66) : mixRgb(base, pureDark, 0.44);
    const btn = targetLight ? mixRgb(base, white, 0.54) : mixRgb(card, white, 0.06);
    const btnHover = targetLight ? mixRgb(base, darkInk, 0.06) : mixRgb(card, white, 0.12);

    let fg = (samePolarity && surf.textRgba)
        ? { r: surf.textRgba.r, g: surf.textRgba.g, b: surf.textRgba.b }
        : (targetLight
            ? hslToRgb(hueSeed, Math.min(0.25, seedHsl.s * 0.45), 0.18)
            : hslToRgb(hueSeed, Math.min(0.28, Math.max(0.08, seedHsl.s * 0.5)), 0.90));
    if ((contrastRatio(base, fg) || 0) < 5.5) {
        fg = targetLight ? { r: 30, g: 28, b: 34 } : { r: 238, g: 236, b: 232 };
    }
    const title = targetLight ? mixRgb(fg, pureDark, 0.28) : mixRgb(fg, white, 0.32);
    const muted = mixRgb(fg, base, 0.34);

    const rawBd = surf.borderColor ? parseColor(surf.borderColor) : null;
    const bdBase = accentRgb
        ? (samePolarity ? accentRgb : hslToRgb(rgbToHsl(accentRgb).h, Math.min(0.55, rgbToHsl(accentRgb).s), targetLight ? 0.45 : 0.70))
        : (rawBd
            ? (samePolarity ? rawBd : hslToRgb(rgbToHsl(rawBd).h, Math.min(0.35, rgbToHsl(rawBd).s), targetLight ? 0.38 : 0.72))
            : fg);

    // 宿主主题强调色（如薄暮的樱花粉 #eb6a9f）：用于高亮主按钮、选中页签、开启开关与胶囊
    const acHsl = accentRgb ? rgbToHsl(accentRgb) : { h: hueSeed, s: 0.52, l: 0.58 };
    const acMain = accentRgb
        ? hslToRgb(acHsl.h, Math.max(0.45, Math.min(0.82, acHsl.s)), targetLight ? Math.min(0.50, Math.max(0.38, acHsl.l)) : Math.max(0.58, Math.min(0.72, acHsl.l)))
        : null;
    const acPair = acMain ? hslToRgb((acHsl.h + 12) % 360, Math.min(0.85, acHsl.s + 0.06), targetLight ? 0.44 : 0.54) : null;

    const html = document.documentElement;
    html.style.setProperty('--stbs-host-bg', toRgbCss(base));
    html.style.setProperty('--stbs-host-panel-bg', panelBgCss);
    html.style.setProperty('--stbs-host-sub', toRgbCss(sub));
    html.style.setProperty('--stbs-host-card', isGlassHost ? toRgbCss(card, 0.72) : toRgbCss(card));
    html.style.setProperty('--stbs-host-input', isGlassHost ? toRgbCss(input, 0.78) : toRgbCss(input));
    html.style.setProperty('--stbs-host-border', toRgbCss(bdBase, targetLight ? 0.38 : 0.42));
    html.style.setProperty('--stbs-host-border-soft', toRgbCss(bdBase, targetLight ? 0.22 : 0.22));
    html.style.setProperty('--stbs-host-text', toRgbCss(fg));
    html.style.setProperty('--stbs-host-title', toRgbCss(title));
    html.style.setProperty('--stbs-host-muted', toRgbCss(muted));
    html.style.setProperty('--stbs-host-btn', toRgbCss(btn));
    html.style.setProperty('--stbs-host-btn-hover', toRgbCss(btnHover));
    if (acMain) {
        html.style.setProperty('--stbs-host-accent', toRgbCss(acMain));
        html.style.setProperty('--stbs-host-accent-2', toRgbCss(acPair));
        html.style.setProperty('--stbs-host-accent-soft', toRgbCss(acMain, targetLight ? 0.14 : 0.20));
        html.style.setProperty('--stbs-host-accent-border', toRgbCss(acMain, targetLight ? 0.46 : 0.56));
        html.style.setProperty('--stbs-host-accent-text', targetLight ? toRgbCss(hslToRgb(acHsl.h, Math.min(0.75, acHsl.s), 0.34)) : toRgbCss(hslToRgb(acHsl.h, Math.min(0.85, acHsl.s), 0.84)));
    } else {
        for (const k of ['--stbs-host-accent', '--stbs-host-accent-2', '--stbs-host-accent-soft', '--stbs-host-accent-border', '--stbs-host-accent-text']) html.style.removeProperty(k);
    }
    if (isGlassHost) html.style.setProperty('--stbs-host-backdrop', surf.backdropBlur || 'blur(12px)');
    else html.style.removeProperty('--stbs-host-backdrop');
    if (surf.fontFamily) html.style.setProperty('--stbs-host-font', surf.fontFamily);
    else html.style.removeProperty('--stbs-host-font');
    html.classList.add('stbs-panel-host-skin');
    return { active: true, mode: effMode, derived: !samePolarity, hasAccent: Boolean(acMain), glass: isGlassHost };
}

/**
 * 同步预览画布的宿主酒馆背景/壁纸/文字与字体（保持与实时正文视觉一致）
 */
export function syncPreviewCanvasHostTheme(canvasBody, { followHost = true, effMode = 'dark', hostBtn = null, force = false } = {}) {
    if (hostBtn) hostBtn.classList.toggle('stbs-btn-primary', followHost);
    if (!canvasBody) return { applied: false, mode: effMode };

    canvasBody.style.background = '';
    canvasBody.style.backgroundColor = '';
    canvasBody.style.backgroundImage = '';
    canvasBody.style.backgroundSize = '';
    canvasBody.style.backgroundPosition = '';
    canvasBody.style.color = '';
    canvasBody.style.fontFamily = '';
    canvasBody.style.fontSize = '';
    canvasBody.style.removeProperty('--stbs-heart-ring');
    if (!followHost || typeof getComputedStyle !== 'function') {
        const neutralBg = effMode === 'light' ? '#eef2f8' : '#0e1018';
        canvasBody.style.backgroundColor = neutralBg;
        canvasBody.style.setProperty('--stbs-heart-ring', neutralBg);
        return { applied: false, mode: effMode };
    }

    const surf = sampleHostChatSurface({ force });
    let applied = false;
    const mesOpaque = Boolean(surf.bgRgba && surf.bgRgba.a >= 0.88);
    const mesTranslucent = Boolean(surf.bgRgba && surf.bgRgba.a >= 0.08 && surf.bgRgba.a < 0.88);
    const baseWallCss = surf.wallBgCss
        || ((surf.drawerBgRgba && surf.drawerBgRgba.a >= 0.42) ? toRgbCss(surf.drawerBgRgba) : '')
        || (mesOpaque ? surf.bgCss : '');
    const solidBgCss = mesOpaque ? surf.bgCss : (baseWallCss || surf.bgCss || '');

    if (surf.wallImage || surf.wallBgImage) {
        const layers = [];
        if (surf.bgImage) layers.push(surf.bgImage);
        else if (surf.bgCss) layers.push(`linear-gradient(${surf.bgCss}, ${surf.bgCss})`);
        else if (baseWallCss && surf.wallImage) layers.push(`linear-gradient(${baseWallCss}, ${baseWallCss})`);
        else if (surf.wallImage) {
            const tint = surf.mode === 'light' ? 'rgba(246, 247, 251, 0.68)' : 'rgba(14, 16, 24, 0.62)';
            layers.push(`linear-gradient(${tint}, ${tint})`);
        }
        layers.push(surf.wallImage || surf.wallBgImage);
        canvasBody.style.backgroundImage = layers.join(', ');
        if (baseWallCss) canvasBody.style.backgroundColor = baseWallCss;
        canvasBody.style.backgroundSize = 'cover';
        canvasBody.style.backgroundPosition = 'center';
        if (solidBgCss) canvasBody.style.setProperty('--stbs-heart-ring', solidBgCss);
        applied = true;
    } else if (mesTranslucent && baseWallCss) {
        canvasBody.style.backgroundColor = baseWallCss;
        canvasBody.style.backgroundImage = surf.bgImage || `linear-gradient(${surf.bgCss}, ${surf.bgCss})`;
        canvasBody.style.setProperty('--stbs-heart-ring', baseWallCss);
        applied = true;
    } else if (solidBgCss) {
        canvasBody.style.backgroundColor = solidBgCss;
        if (surf.bgImage) canvasBody.style.backgroundImage = surf.bgImage;
        canvasBody.style.setProperty('--stbs-heart-ring', solidBgCss);
        applied = true;
    }

    if (surf.textColor) {
        canvasBody.style.color = surf.textColor;
    } else if (applied) {
        canvasBody.style.color = surf.mode === 'light' ? '#1e293b' : '#e6ebf5';
    }
    if (surf.fontFamily) canvasBody.style.fontFamily = surf.fontFamily;
    if (surf.fontSize) canvasBody.style.fontSize = surf.fontSize;
    return { applied, mode: applied ? surf.mode : effMode };
}
