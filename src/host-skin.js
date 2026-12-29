/**
 * ST-BubbleSkin · 面板皮肤跟随酒馆主题引擎（带 WCAG 对比度安全校正）
 * - panelSkinMode = 'host'（默认）：采样酒馆真实聊天卡片底色/字色/边框色/字体，自动合成高对比完整 UI 色板
 * - panelSkinMode = 'builtin'：清除宿主覆盖变量，回退至内置极简深/浅皮肤
 * - 防翻车兜底：当酒馆底色透明/不可读、或与用户手动切换的日/夜模式相反时，自动安全回退内置对应日/夜皮肤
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
    const r = Math.round(a.r * (1 - t) + b.r * t);
    const g = Math.round(a.g * (1 - t) + b.g * t);
    const bl = Math.round(a.b * (1 - t) + b.b * t);
    return { r, g, b: bl, a: 1 };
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
 * @returns {{ active: boolean, mode: 'light' | 'dark' }}
 */
export function syncPanelSkin({ panelSkinMode = 'host', effMode = 'dark' } = {}) {
    if (typeof document === 'undefined') return { active: false, mode: effMode };
    if (panelSkinMode === 'builtin') {
        clearHostPanelSkin();
        return { active: false, mode: effMode };
    }

    const surf = sampleHostChatSurface();
    // 未采到可靠底色，或用户手动切到了与酒馆底色相反的日/夜模式 -> 安全回退内置对应日/夜皮肤
    if (!surf.hasBg || !surf.bgRgba || surf.bgRgba.a < 0.45 || surf.mode !== effMode) {
        clearHostPanelSkin();
        return { active: false, mode: effMode };
    }

    const isLight = surf.mode === 'light';
    const white = { r: 255, g: 255, b: 255 };
    const darkInk = { r: 26, g: 28, b: 36 };
    const pureDark = { r: 14, g: 16, b: 24 };
    const pureLight = { r: 242, g: 244, b: 248 };

    // 将可能略半透的底色与对应基色合成实色，防止面板过透发花
    const base = surf.bgRgba.a >= 0.92
        ? { r: surf.bgRgba.r, g: surf.bgRgba.g, b: surf.bgRgba.b }
        : mixRgb(isLight ? pureLight : pureDark, surf.bgRgba, surf.bgRgba.a);

    const card = isLight ? mixRgb(base, white, 0.42) : mixRgb(base, white, 0.055);
    const sub = isLight ? mixRgb(base, darkInk, 0.045) : mixRgb(base, pureDark, 0.30);
    const input = isLight ? mixRgb(base, white, 0.62) : mixRgb(base, pureDark, 0.42);
    const btn = isLight ? mixRgb(base, white, 0.50) : mixRgb(base, white, 0.08);
    const btnHover = isLight ? mixRgb(base, darkInk, 0.06) : mixRgb(base, white, 0.14);

    // 文字对比度自检（WCAG >= 5.0，防止奇葩主题字色太淡看不清）
    let fg = surf.textRgba ? { r: surf.textRgba.r, g: surf.textRgba.g, b: surf.textRgba.b } : (isLight ? darkInk : pureLight);
    if ((contrastRatio(base, fg) || 0) < 5.0) {
        fg = isLight ? { r: 30, g: 34, b: 44 } : { r: 235, g: 240, b: 248 };
    }
    const title = isLight ? mixRgb(fg, pureDark, 0.25) : mixRgb(fg, white, 0.25);
    const muted = mixRgb(fg, base, 0.36);

    const rawBd = surf.borderColor ? parseColor(surf.borderColor) : null;
    const bdBase = rawBd ? { r: rawBd.r, g: rawBd.g, b: rawBd.b } : fg;

    const html = document.documentElement;
    html.style.setProperty('--stbs-host-bg', toRgbCss(base));
    html.style.setProperty('--stbs-host-sub', toRgbCss(sub));
    html.style.setProperty('--stbs-host-card', toRgbCss(card));
    html.style.setProperty('--stbs-host-input', toRgbCss(input));
    html.style.setProperty('--stbs-host-border', toRgbCss(bdBase, isLight ? 0.32 : 0.26));
    html.style.setProperty('--stbs-host-border-soft', toRgbCss(bdBase, isLight ? 0.18 : 0.15));
    html.style.setProperty('--stbs-host-text', toRgbCss(fg));
    html.style.setProperty('--stbs-host-title', toRgbCss(title));
    html.style.setProperty('--stbs-host-muted', toRgbCss(muted));
    html.style.setProperty('--stbs-host-btn', toRgbCss(btn));
    html.style.setProperty('--stbs-host-btn-hover', toRgbCss(btnHover));
    if (surf.fontFamily) html.style.setProperty('--stbs-host-font', surf.fontFamily);
    else html.style.removeProperty('--stbs-host-font');
    html.classList.add('stbs-panel-host-skin');
    return { active: true, mode: surf.mode };
}
