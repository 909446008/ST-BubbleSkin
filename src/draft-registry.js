/**
 * ST-BubbleSkin · 草稿注册表（按 instanceKey 存放 style / palettes / format 草稿）
 */

import { emit } from './view-bus.js';

export const DRAFT_KINDS = Object.freeze(['style', 'palettes', 'format']);

/** 草稿种类与工具窗 id 的对应关系（draft:changed 事件负载用） */
export const DRAFT_TOOL_IDS = Object.freeze({
    style: 'ai-style',
    palettes: 'ai-palette',
    format: 'ai-format',
});

/** 旧内联卡片沿用宿主 App 的实例键，保证旧面板与手机端行为不变 */
export const LEGACY_DRAFT_KEYS = Object.freeze({
    style: 'app:styles',
    palettes: 'app:palettes',
    format: 'app:rules',
});

const drafts = new Map();

function isDraftKind(kind) {
    return DRAFT_KINDS.includes(kind);
}

function isActiveValue(value) {
    if (value === null || value === undefined) return false;
    if (Array.isArray(value)) return value.length > 0;
    return true;
}

function emitDraftChanged(instanceKey, kind, active) {
    emit('draft:changed', { instanceKey, toolId: DRAFT_TOOL_IDS[kind], active });
}

export function getDraft(instanceKey, kind) {
    if (typeof instanceKey !== 'string' || !instanceKey || !isDraftKind(kind)) return null;
    const bucket = drafts.get(instanceKey);
    if (!bucket) return null;
    const value = bucket[kind];
    return value === undefined ? null : value;
}

export function hasDraft(instanceKey, kind) {
    return isActiveValue(getDraft(instanceKey, kind));
}

/**
 * 写入草稿并发出 draft:changed（active=true）；值为 null / 空数组时视为清除。
 */
export function setDraft(instanceKey, kind, value) {
    if (typeof instanceKey !== 'string' || !instanceKey || !isDraftKind(kind)) return false;
    if (!isActiveValue(value)) return clearDraft(instanceKey, kind);
    let bucket = drafts.get(instanceKey);
    if (!bucket) {
        bucket = {};
        drafts.set(instanceKey, bucket);
    }
    bucket[kind] = value;
    emitDraftChanged(instanceKey, kind, true);
    return true;
}

/**
 * 清除指定种类草稿；不传 kind 时清除该实例的全部草稿。实际清除过返回 true。
 */
export function clearDraft(instanceKey, kind) {
    if (typeof instanceKey !== 'string' || !instanceKey) return false;
    if (kind !== undefined && !isDraftKind(kind)) return false;
    const bucket = drafts.get(instanceKey);
    if (!bucket) return false;
    const targets = kind === undefined
        ? DRAFT_KINDS.filter((k) => isActiveValue(bucket[k]))
        : (isActiveValue(bucket[kind]) ? [kind] : []);
    if (targets.length === 0) return false;
    for (const k of targets) {
        delete bucket[k];
        emitDraftChanged(instanceKey, k, false);
    }
    if (Object.keys(bucket).length === 0) drafts.delete(instanceKey);
    return true;
}

/**
 * 兼容旧调用：读取 AI 样式草稿，缺省读取旧面板样式页的实例键。
 */
export function getAiStyleDraft(instanceKey = LEGACY_DRAFT_KEYS.style) {
    return getDraft(instanceKey, 'style');
}
