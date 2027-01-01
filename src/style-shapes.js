/**
 * ST-BubbleSkin · 气泡样式形状预设（形状真理源）
 * 供 resolveBubbleStyleTokens 输出 shape 字段，生态扩展（ST-LifeLink 等）按 shape 注入
 * CSS 变量呈现差异化轮廓；宿主完整视觉仍以 style.css 的 stbs-style-* 规则为准。
 * 每项参数：radius 气泡圆角（可四值）/ tailRadius 尾巴角 / borderWidth+borderStyle 边框 /
 * shadow 完整 box-shadow 值 / sideBorder accent 色侧边（素线、卷轴类）。
 */

export const STYLE_SHAPE_PRESETS = Object.freeze({
    'pill': { radius: '14px', tailRadius: '4px', borderWidth: '1px', borderStyle: 'solid', shadow: '0 2px 10px rgba(0, 0, 0, 0.14)', sideBorder: null },
    'card': { radius: '3px', tailRadius: '0px', borderWidth: '1px', borderStyle: 'solid', shadow: '0 1px 4px rgba(0, 0, 0, 0.10)', sideBorder: null },
    'glass': { radius: '12px', tailRadius: '4px', borderWidth: '1px', borderStyle: 'solid', shadow: '0 6px 18px rgba(0, 0, 0, 0.22)', sideBorder: null },
    'double': { radius: '10px', tailRadius: '3px', borderWidth: '3px', borderStyle: 'double', shadow: '0 1px 5px rgba(0, 0, 0, 0.10)', sideBorder: null },
    'gradient': { radius: '12px 12px 4px 12px', tailRadius: '4px', borderWidth: '0px', borderStyle: 'solid', shadow: '0 2px 10px rgba(0, 0, 0, 0.14)', sideBorder: null },
    'stamp': { radius: '4px', tailRadius: '0px', borderWidth: '1px', borderStyle: 'dashed', shadow: 'none', sideBorder: null },
    'folded': { radius: '10px 4px 10px 10px', tailRadius: '4px', borderWidth: '1px', borderStyle: 'solid', shadow: '0 1px 5px rgba(0, 0, 0, 0.10)', sideBorder: null },
    'neon': { radius: '8px', tailRadius: '3px', borderWidth: '2px', borderStyle: 'solid', shadow: '0 0 8px var(--ll-bs-accent, rgba(0, 0, 0, 0.2))', sideBorder: null },
    'scroll': { radius: '10px', tailRadius: '4px', borderWidth: '1px', borderStyle: 'solid', shadow: '0 2px 8px rgba(0, 0, 0, 0.12)', sideBorder: { width: '4px' } },
    'letter-center': { radius: '6px', tailRadius: '4px', borderWidth: '1px', borderStyle: 'solid', shadow: '0 1px 5px rgba(0, 0, 0, 0.10)', sideBorder: null },
    'rail-left': { radius: '6px', tailRadius: '4px', borderWidth: '1px', borderStyle: 'solid', shadow: '0 1px 5px rgba(0, 0, 0, 0.10)', sideBorder: { width: '4px' } },
    'edge-rider': { radius: '6px', tailRadius: '4px', borderWidth: '1px', borderStyle: 'solid', shadow: '0 2px 8px rgba(0, 0, 0, 0.12)', sideBorder: { width: '3px' } },
    'minimal-line': { radius: '2px', tailRadius: '0px', borderWidth: '0px', borderStyle: 'solid', shadow: 'none', sideBorder: { width: '2px' } },
    'scroll-ornate': { radius: '12px', tailRadius: '4px', borderWidth: '2px', borderStyle: 'double', shadow: '0 2px 8px rgba(0, 0, 0, 0.12)', sideBorder: null },
});

export const DEFAULT_SHAPE = STYLE_SHAPE_PRESETS.pill;

/** 解析样式形状：内置样式按预设，社区导入 / AI 生成的自定义样式与未知 id 走圆润气泡骨架 */
export function resolveStyleShape(styleId, isCustom = false) {
    if (!isCustom) {
        const hit = STYLE_SHAPE_PRESETS[String(styleId || '')];
        if (hit) return { ...hit };
    }
    return { ...DEFAULT_SHAPE };
}
