/**
 * ST-BubbleSkin · 第 3 正交维度：气泡动效引擎 (Motion Layer)
 *
 * 特点：
 * - 完全解耦于色组 (Palette) 与样式 (Style)，零侵占 .stbs-body::before/::after
 * - 7 款动效：对白/通用 4 款 + 心声/内敛 3 款（也可跨池自由指定）
 * - 支持对白/心声独立开关、独立全局统一/按人稳定随机模式、三档强度（soft / normal / vivid）
 * - 按角色哈希生成固定相位偏移（防全屏齐步走广播体操）与周期微调
 * - 支持样式气质自动调制（纸质/古风克制微光、玻璃/霓虹通透流光、圆泡轻弹）及 AI 样式 preferredMotion 软加权
 */

import { hashString, normalizeName } from './utils.js';
import { getSettings } from './settings.js';

export const MOTION_PRESETS = [
    {
        id: 'breathe',
        name: '匀净呼吸',
        group: 'dialogue',
        baseDur: 3.2,
        desc: '柔和缩放与边缘微光',
    },
    {
        id: 'sheen',
        name: '斜向掠光',
        group: 'dialogue',
        baseDur: 4.8,
        desc: '斜向高光周期性扫过表面',
    },
    {
        id: 'halo',
        name: '边线光晕',
        group: 'dialogue',
        baseDur: 3.6,
        desc: '气泡静止，仅外框光晕起伏',
    },
    {
        id: 'float',
        name: '轻微浮沉',
        group: 'dialogue',
        baseDur: 3.8,
        desc: '低幅度上下浮动',
    },
    {
        id: 'undercurrent',
        name: '暗波涌动',
        group: 'thought',
        baseDur: 4.4,
        desc: '双峰节律与外缘柔雾呼吸',
    },
    {
        id: 'mist',
        name: '薄雾微漾',
        group: 'thought',
        baseDur: 5.0,
        desc: '缓慢明暗过渡与轻微漂浮',
    },
    {
        id: 'ripple',
        name: '边缘涟漪',
        group: 'thought',
        baseDur: 4.6,
        desc: '虚线光波自边缘扩散消散',
    },
];

const DIALOGUE_POOL = MOTION_PRESETS.filter((m) => m.group === 'dialogue').map((m) => m.id);
const THOUGHT_POOL = MOTION_PRESETS.filter((m) => m.group === 'thought').map((m) => m.id);
const ALL_MOTION_IDS = new Set(MOTION_PRESETS.map((m) => m.id));

/** 纸感/古风克制样式（自动降低缩放振幅，突出光影质感） */
const PAPER_STYLES = new Set([
    'folded', 'stamp', 'scroll', 'letter-center', 'rail-left', 'minimal-line', 'scroll-ornate',
    'xuan-seal', 'sticky-note', 'washi-tape', 'ink-margin',
]);
/** 玻璃/霓虹通透样式（微增光晕通透感） */
const LUMINOUS_STYLES = new Set(['glass', 'neon', 'gradient', 'edge-rider', 'terminal-cli', 'star-crest']);

export function getAllMotions() {
    return MOTION_PRESETS;
}

export function isValidMotionId(id) {
    return typeof id === 'string' && ALL_MOTION_IDS.has(id);
}

/**
 * 同步根元素上的全局动效开关与强度类（关闭瞬间生效，零重渲染）
 */
export function syncMotionRootClasses() {
    if (typeof document === 'undefined') return;
    const m = getSettings().motion || {};
    const html = document.documentElement;
    html.classList.toggle('stbs-motion-dlg-on', m.dialogueEnabled !== false);
    html.classList.toggle('stbs-motion-tht-on', m.thoughtEnabled !== false);

    html.classList.remove('stbs-motion-int-soft', 'stbs-motion-int-normal', 'stbs-motion-int-vivid');
    const intensity = (m.intensity === 'normal' || m.intensity === 'vivid') ? m.intensity : 'soft';
    html.classList.add(`stbs-motion-int-${intensity}`);
}

/**
 * 为指定气泡解析最终动效 ID、错峰相位、微调周期及样式气质修饰符
 */
export function resolveBubbleMotion({
    type = 'dialogue',
    rawName = '',
    isUnknown = false,
    unknownIndex = 0,
    styleId = 'pill',
    preferredMotion = '',
    messageSeed = '',
    profileOverride = null,
}) {
    const s = getSettings();
    const m = s.motion || {};
    const isThought = type === 'thought';
    const norm = isUnknown ? '' : normalizeName(rawName);
    const ov = profileOverride || ((!isUnknown && norm)
        ? (norm === '__stbs_demo__' ? (s.demoProfile || {}) : (s.characterOverrides?.[norm] || {}))
        : {});

    const mode = isThought ? (m.thoughtMode || 'global') : (m.dialogueMode || 'global');
    const globalPick = isThought ? (m.thoughtMotion || 'undercurrent') : (m.dialogueMotion || 'breathe');
    const pool = isThought ? THOUGHT_POOL : DIALOGUE_POOL;

    let motionId = globalPick;

    // 1. 角色手动锁定动效最高优先（支持 'none' 单独静音，支持 'random' 单人随机不跟全局）
    const manualMotion = isThought ? ov.thoughtMotion : ov.dialogueMotion;
    if (manualMotion === 'none' || isValidMotionId(manualMotion)) {
        motionId = manualMotion;
    } else if (manualMotion === 'random' || mode === 'per_character') {
        // 2. 按人稳定随机（未知角色按消息内顺序错开；已知角色跨会话稳定，随 globalSeedSalt / rerollSalt 一起重摇）
        const globalSalt = s.globalSeedSalt ? `::g${s.globalSeedSalt}` : '';
        const salt = `${globalSalt}${ov.rerollSalt ? `::r${ov.rerollSalt}` : ''}`;
        const h = isUnknown
            ? hashString(`m-unk::${type}::${messageSeed}::${unknownIndex}`, 0x6b43a9b5)
            : hashString(`m-char::${type}::${norm}${salt}`, 0x9e3779b1);

        // 若该气泡样式声明了 preferredMotion 且属于当前大类，以 45% 概率软加权倾向搭配
        if (preferredMotion && pool.includes(preferredMotion) && (h % 100) < 45) {
            motionId = preferredMotion;
        } else {
            motionId = pool[h % pool.length];
        }
    }

    const preset = MOTION_PRESETS.find((x) => x.id === motionId) || MOTION_PRESETS[0];

    // 3. 角色专属错峰相位 & 微调周期（彻底消除全屏齐步走广播体操感）
    const phaseHash = isUnknown
        ? hashString(`phase::${messageSeed}::${unknownIndex}`, 0x45d9f3b)
        : hashString(`phase::${norm}::${type}`, 0x45d9f3b);
    const durJitter = 0.88 + ((phaseHash % 25) / 100); // 0.88x ~ 1.12x
    const durationSec = Number((preset.baseDur * durJitter).toFixed(2));
    // 使用负延迟让页面刚打开时已处于自然错落态
    const delaySec = Number((-((phaseHash >>> 6) % 360) / 100).toFixed(2));

    // 4. 样式气质自动调制类
    let feel = 'default';
    if (PAPER_STYLES.has(styleId)) feel = 'paper';
    else if (LUMINOUS_STYLES.has(styleId)) feel = 'luminous';

    return {
        id: motionId,
        durationSec,
        delaySec,
        feel,
    };
}
