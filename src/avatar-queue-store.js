/**
 * ST-BubbleSkin · 头像队列纯浏览器本地持久化、错误短码分类与精准归位
 * - 队列记录仅存浏览器 localStorage（不写入 SillyTavern 服务器配置），滚动保留最近 80 条
 * - 错误短码省略“失败”二字，仅保留最直观的 2-4 字状态码（429 / 504 / 鉴权 / 断连 / 超时 / 异常）
 */

import { getSettings, saveSettings, DEMO_CHAR_KEY, DEMO_CHAR_2_KEY } from './settings.js';
import { getProfilesList, createIdentityProfile } from './profiles.js';
import { getCurrentChatKey } from './gender.js';
import { deleteAvatarBlob, isIdbRef, idbRefToKey, collectUsedAvatarRefs, pruneCharacterAvatarHistory } from './avatar-store.js';

export const QUEUE_STORAGE_KEY = 'stbs_avatar_queue_v1';
export const MAX_QUEUE_HISTORY = 80;

export function classifyImageError(err) {
    const raw = String(err?.message || err || '').trim();
    const low = raw.toLowerCase();
    if (err?.name === 'AbortError' || low.includes('aborted') || low.includes('abort')) {
        return { status: 'aborted', code: '已终止', message: raw || '已手动终止' };
    }
    const httpMatch = raw.match(/\bHTTP\s*(\d{3})\b/i) || raw.match(/\b(400|401|402|403|404|408|413|422|429|500|502|503|504)\b/);
    if (httpMatch) {
        const code = httpMatch[1];
        if (code === '401' || code === '403') return { status: 'error', code: '鉴权', message: raw };
        if (code === '408') return { status: 'error', code: '超时', message: raw };
        return { status: 'error', code, message: raw };
    }
    if (low.includes('timeout') || raw.includes('超时')) return { status: 'error', code: '超时', message: raw };
    if (low.includes('failed to fetch') || low.includes('network') || low.includes('cors') || low.includes('econn') || raw.includes('网络')) {
        return { status: 'error', code: '断连', message: raw };
    }
    if (raw.includes('未检测到') || raw.includes('请先填写') || raw.includes('未就绪') || raw.includes('不能为空')) {
        return { status: 'error', code: '未配置', message: raw };
    }
    return { status: 'error', code: '异常', message: raw || '未知错误' };
}

export function loadQueueRecords() {
    try {
        const raw = globalThis.localStorage?.getItem(QUEUE_STORAGE_KEY);
        if (!raw) return [];
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return [];
        let patched = false;
        const list = arr.slice(0, MAX_QUEUE_HISTORY).map((it) => {
            if (it && (it.status === 'queued' || it.status === 'running')) {
                patched = true;
                return {
                    ...it,
                    status: 'aborted',
                    errorCode: '已中断',
                    errorMessage: '页面刷新或关闭导致任务中断',
                    finishedAt: it.finishedAt || Date.now(),
                    progressPct: null,
                    progressText: '',
                };
            }
            return it;
        });
        if (patched) saveQueueRecords(list);
        return list;
    } catch {
        return [];
    }
}

export function saveQueueRecords(records) {
    try {
        const trimmed = Array.isArray(records) ? records.slice(0, MAX_QUEUE_HISTORY) : [];
        globalThis.localStorage?.setItem(QUEUE_STORAGE_KEY, JSON.stringify(trimmed));
    } catch { /* ignore quota errors */ }
}

async function safeDeleteUnusedAvatar(ref) {
    if (!isIdbRef(ref)) return;
    const locked = new Set(getSettings().lockedAvatarKeys || []);
    if (locked.has(idbRefToKey(ref))) return;
    const used = collectUsedAvatarRefs(getSettings());
    if (used.has(ref)) return;
    await deleteAvatarBlob(ref);
}

/**
 * 精准定位目标方案并写入新头像（兼容演示角色、用户映射、同名多方案角色与旧覆盖）
 */
export async function applyGeneratedAvatarToTarget(task, ref, { keepOldImage = false } = {}) {
    const s = getSettings();
    let target = null;
    if (task.targetNorm === DEMO_CHAR_KEY) {
        if (!s.demoProfile) s.demoProfile = {};
        target = s.demoProfile;
    } else if (task.targetNorm === DEMO_CHAR_2_KEY) {
        if (!s.demoProfile2) s.demoProfile2 = {};
        target = s.demoProfile2;
    } else if (task.targetProfileId) {
        const kind = task.targetKind === 'user' ? 'user' : 'character';
        target = getProfilesList(kind).find((p) => p.id === task.targetProfileId) || null;
    }
    if (!target && task.targetNorm) {
        const kind = task.targetKind === 'user' ? 'user' : 'character';
        target = getProfilesList(kind).find((p) => p.name === task.targetName) || null;
        if (!target && task.targetKind !== 'demo') {
            target = createIdentityProfile(kind, {
                name: task.targetName || task.targetNorm,
                isGlobal: kind === 'user',
                chatKey: getCurrentChatKey(),
            });
        }
    }
    if (!target) return false;

    const oldRefs = [];
    if (task.slotId === '__main__') {
        if (target.avatarUrl) oldRefs.push(target.avatarUrl);
        target.avatarUrl = ref;
    } else {
        if (!target.moodAvatars) target.moodAvatars = {};
        if (target.moodAvatars[task.slotId]) oldRefs.push(target.moodAvatars[task.slotId]);
        target.moodAvatars[task.slotId] = ref;
        if (task.alsoSetMain || (!target.avatarUrl && task.slotId === 'warm-affection')) {
            if (target.avatarUrl && target.avatarUrl !== ref) oldRefs.push(target.avatarUrl);
            target.avatarUrl = ref;
        }
    }
    saveSettings();
    // 重 Roll 保留原图：不删除被替换的旧头像，但按用户自定义的单角色历史上限自动轮换最老的未加锁闲置图
    if (keepOldImage) {
        const lim = Number(s.avatarHistoryLimitPerChar ?? 20);
        if (lim > 0) {
            await pruneCharacterAvatarHistory(task.targetName || task.targetNorm, lim, s).catch(() => {});
        }
        return true;
    }
    for (const oldRef of oldRefs) {
        if (oldRef && oldRef !== ref) await safeDeleteUnusedAvatar(oldRef);
    }
    return true;
}
