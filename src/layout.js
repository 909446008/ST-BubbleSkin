/**
 * ST-BubbleSkin · 气泡左右站位布局引擎
 * 支持 3 种全局模式：
 * - left          : 全部居左
 * - alternate     : 交替左右（同人连续同侧，换人自动翻边，跨楼层顺延）
 * - fixed_speaker : 按人定边（当前会话内按首次出场顺序交替锁左/锁右，换会话不串）
 * 独立叠加优先级：
 *   1. 角色个人显式锁边 (ov.alignSide = 'left' | 'right')
 *   2. 顶层独立开关「自己靠右对齐」(alignUserRight = true 时 {{user}} 永远靠右)
 *   3. 全局对齐模式 (bubbleAlignMode)
 */

import { normalizeName } from './utils.js';
import { getSettings, getSTContext, DEMO_CHAR_KEY, DEMO_CHAR_2_KEY } from './settings.js';
import { getCurrentChatKey } from './gender.js';

const sessionSpeakerSides = new Map(); // chatKey -> Map(norm -> 'left' | 'right')

function getSessionSideMap(chatKey) {
    const k = chatKey || '__default__';
    if (!sessionSpeakerSides.has(k)) sessionSpeakerSides.set(k, new Map());
    return sessionSpeakerSides.get(k);
}

export function resetSessionSpeakerSides(chatKey = null) {
    if (chatKey) sessionSpeakerSides.delete(chatKey);
    else sessionSpeakerSides.clear();
}

export function isUserSpeaker(canonicalNorm, rawName = '', overrideKey = '') {
    if (overrideKey === DEMO_CHAR_KEY || overrideKey === DEMO_CHAR_2_KEY) return false;
    const ctx = getSTContext();
    const userNorm = normalizeName(ctx?.name1 || '');
    if (!userNorm) return false;
    const norm = canonicalNorm || normalizeName(rawName);
    return Boolean(norm && norm === userNorm);
}

/**
 * 创建一个顺序追踪器，用于遍历整段聊天楼层或预览画布时统一计算每条气泡的左右归属
 */
export function createAlignTracker({ isPreview = false, chatKey = '', initialSpeaker = '', initialSide = 'left' } = {}) {
    const s = getSettings();
    const mode = s.bubbleAlignMode || 'left';
    const userRight = Boolean(s.alignUserRight);
    const fixedMap = isPreview ? new Map() : getSessionSideMap(chatKey || getCurrentChatKey());

    let lastSpeaker = initialSpeaker || '';
    let lastSide = initialSide === 'right' ? 'right' : 'left'; // 'left' | 'right'

    return {
        /**
         * 计算下一条气泡是否靠右
         * @returns {boolean} true 表示靠右 (.stbs-align-right)
         */
        next({ canonicalNorm = '', rawName = '', overrideKey = '', unknown = false, unknownIndex = 0, profileOverride = null, isUser = null }) {
            const speakerKey = unknown
                ? `__unk_${unknownIndex}__`
                : (overrideKey || canonicalNorm || normalizeName(rawName) || '__anon__');

            // 1) 角色/用户个人显式锁边最高优先
            const ov = profileOverride || (overrideKey === DEMO_CHAR_KEY
                ? s.demoProfile
                : (overrideKey === DEMO_CHAR_2_KEY ? null : s.characterOverrides?.[canonicalNorm]));
            if (ov?.alignSide === 'left' || ov?.alignSide === 'right') {
                lastSpeaker = speakerKey;
                lastSide = ov.alignSide;
                return ov.alignSide === 'right';
            }

            // 2) 独立开关：自己永远靠右（预览与正文完全一致，支持用户映射、Persona 与 我/你）
            const userFlag = isUser !== null ? Boolean(isUser) : isUserSpeaker(canonicalNorm, rawName, overrideKey);
            if (userRight && userFlag) {
                lastSpeaker = speakerKey;
                lastSide = 'right';
                return true;
            }

            // 3) 全局三种对齐模式
            let side = 'left';
            if (mode === 'alternate') {
                if (!lastSpeaker) {
                    side = 'left';
                } else if (speakerKey === lastSpeaker) {
                    side = lastSide;
                } else {
                    side = lastSide === 'left' ? 'right' : 'left';
                }
            } else if (mode === 'fixed_speaker') {
                if (!fixedMap.has(speakerKey)) {
                    fixedMap.set(speakerKey, fixedMap.size % 2 === 0 ? 'left' : 'right');
                }
                side = fixedMap.get(speakerKey);
            }

            lastSpeaker = speakerKey;
            lastSide = side;
            return side === 'right';
        },
    };
}
