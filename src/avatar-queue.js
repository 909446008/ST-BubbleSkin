/**
 * ST-BubbleSkin · 全局后台头像生图队列调度器（脱离 DOM 生命周期、串行防爆显存、AbortController 真中断）
 */

import { saveAvatarBlob } from './avatar-store.js';
import { getImageProfileById } from './image-profiles.js';
import { buildAvatarPromptWithAI, composeAvatarImagePrompts, generateAvatarImage } from './image-gen.js';
import {
    MAX_QUEUE_HISTORY,
    classifyImageError,
    loadQueueRecords,
    saveQueueRecords,
    applyGeneratedAvatarToTarget,
} from './avatar-queue-store.js';

let records = loadQueueRecords();
let processing = false;
let activeTaskId = '';
let activeController = null;
let batchTotal = 0;
let batchDone = 0;
let batchHasError = false;
let lastBatchFinishedAt = 0;
let lastBatchSucceeded = 0;
const listeners = new Set();
let hooks = { onAvatarApplied: null, onBatchComplete: null };

function uid() {
    return `aq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function emit(eventType = 'update') {
    saveQueueRecords(records);
    const snap = getAvatarQueueSnapshot();
    listeners.forEach((fn) => { try { fn(snap, eventType); } catch { /* ignore */ } });
}

/**
 * 仅用于自动化测试：触发一次与真实进度完全相同的订阅通知，验证 UI 原地更新而不重建 DOM。
 */
export function __emitQueueForTest(eventType = 'progress') {
    emit(eventType);
}

export function bindAvatarQueueHooks(next = {}) {
    hooks = { ...hooks, ...next };
}

export function subscribeAvatarQueue(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

export function getAvatarQueueSnapshot() {
    const running = records.find((r) => r.status === 'running') || null;
    const queuedCount = records.filter((r) => r.status === 'queued').length;
    const activeCount = (running ? 1 : 0) + queuedCount;
    const curFrac = running ? Math.max(0.08, Math.min(0.95, (Number(running.progressPct) || 18) / 100)) : 0;
    const total = Math.max(batchTotal, activeCount);
    const done = Math.max(0, total - activeCount);
    const fillPercent = activeCount > 0 && total > 0
        ? Math.max(6, Math.min(98, Math.round(((done + curFrac) / total) * 100)))
        : 0;
    return {
        records: records.slice(),
        running,
        queuedCount,
        activeCount,
        batchTotal: total,
        batchDone: done,
        fillPercent,
        batchHasError,
        lastBatchFinishedAt,
        lastBatchSucceeded,
    };
}

export function enqueueAvatarTasks(items = []) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const now = Date.now();
    const activeBefore = records.filter((r) => r.status === 'queued' || r.status === 'running').length;
    if (activeBefore === 0) {
        batchTotal = 0;
        batchDone = 0;
        batchHasError = false;
    }
    const created = [];
    // 同一目标（角色 + 槽位）已有排队/运行中的任务时，跳过重复入队，防止连点生成同一张。
    const activeKeys = new Set(
        records
            .filter((r) => r.status === 'queued' || r.status === 'running')
            .map((r) => `${r.targetKind || 'character'}|${r.targetNorm || ''}|${r.slotId || '__main__'}`),
    );
    // 新入队任务按添加顺序依次执行，显示时最新在前
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const taskKey = `${it.targetKind || 'character'}|${it.targetNorm || ''}|${it.slotId || '__main__'}`;
        if (activeKeys.has(taskKey)) continue;
        activeKeys.add(taskKey);
        const prof = getImageProfileById(it.profileId || '');
        const task = {
            id: uid(),
            createdAt: now + i,
            startedAt: 0,
            finishedAt: 0,
            status: 'queued', // queued | running | success | aborted | error
            targetKind: it.targetKind || 'character',
            targetProfileId: it.targetProfileId || '',
            targetNorm: it.targetNorm || '',
            targetName: it.targetName || '角色',
            slotId: it.slotId || '__main__',
            slotLabel: it.slotLabel || '主头像',
            autoPlace: it.autoPlace !== false,
            alsoSetMain: Boolean(it.alsoSetMain),
            profileId: prof.id,
            engineName: prof.name || prof.engine || '默认引擎',
            rawPrompt: String(it.prompt || '').trim(),
            prompt: String(it.prompt || '').trim(),
            negativePrompt: String(it.negativePrompt || '').trim(),
            skipHead: Boolean(it.skipHead),
            aiWriteIfEmpty: Boolean(it.aiWriteIfEmpty),
            customInfo: String(it.customInfo || ''),
            autoReadContext: it.autoReadContext !== false,
            moodName: String(it.moodName || it.slotLabel || '平静自然'),
            // 重 Roll 时保留旧头像：归位不删除旧图，使其继续留在本地头像库可换回
            keepOldImage: Boolean(it.keepOldImage),
            // 套系编辑器发起的任务：生成完成后写回套系条目
            avatarSetId: String(it.avatarSetId || ''),
            progressPct: null,
            progressText: '',
            resultRef: '',
            errorCode: '',
            errorMessage: '',
        };
        created.push(task);
    }
    // 队列里最新的排在列表顶部，执行时按队列中最早的 queued 取
    records = [...created.slice().reverse(), ...records].slice(0, MAX_QUEUE_HISTORY);
    batchTotal += created.length;
    emit('enqueue');
    if (!processing) processLoop();
    return created;
}

async function processLoop() {
    if (processing) return;
    processing = true;
    try {
        while (true) {
            const next = [...records].reverse().find((r) => r.status === 'queued');
            if (!next) break;
            activeTaskId = next.id;
            activeController = new AbortController();
            next.status = 'running';
            next.startedAt = Date.now();
            next.progressPct = 8;
            next.progressText = '准备中…';
            emit('start');

            try {
                let promptToUse = next.rawPrompt;
                if (!promptToUse && next.aiWriteIfEmpty) {
                    next.progressText = 'AI 写词中…';
                    emit('progress');
                    promptToUse = await buildAvatarPromptWithAI({
                        norm: next.targetNorm,
                        displayName: next.targetName,
                        moodName: next.moodName,
                        profileId: next.profileId,
                        customInfo: next.customInfo,
                        autoReadContext: next.autoReadContext,
                    });
                    if (activeController.signal.aborted) {
                        const ab = new Error('已手动终止'); ab.name = 'AbortError'; throw ab;
                    }
                    next.rawPrompt = promptToUse;
                }
                const composed = composeAvatarImagePrompts({
                    profileId: next.profileId,
                    prompt: promptToUse,
                    negativePrompt: next.negativePrompt,
                    skipHead: next.skipHead,
                });
                next.prompt = composed.fullPrompt;
                next.negativePrompt = composed.fullNeg;
                next.engineName = composed.profile.name || next.engineName;

                const blob = await generateAvatarImage({
                    profileId: next.profileId,
                    prompt: promptToUse,
                    negativePrompt: next.negativePrompt,
                    skipHead: next.skipHead,
                    signal: activeController.signal,
                    onProgress: (msg, pct) => {
                        if (next.status !== 'running') return;
                        next.progressText = String(msg || '生成中…');
                        if (pct != null && Number.isFinite(pct)) next.progressPct = Math.max(10, Math.min(96, pct));
                        else if ((next.progressPct || 0) < 60) next.progressPct = (next.progressPct || 15) + 12;
                        emit('progress');
                    },
                });
                if (activeController.signal.aborted || next.status !== 'running') {
                    const ab = new Error('已手动终止'); ab.name = 'AbortError'; throw ab;
                }
                const key = `${next.slotId === '__main__' ? 'main' : `mood_${next.slotId}`}_${next.targetNorm || 'ch'}_${Date.now().toString(36)}`;
                const ref = await saveAvatarBlob(key, blob);
                next.resultRef = ref;
                next.status = 'success';
                next.finishedAt = Date.now();
                next.progressPct = 100;
                next.progressText = '';
                next.errorCode = '';
                next.errorMessage = '';
                if (next.autoPlace) {
                    await applyGeneratedAvatarToTarget(next, ref, { keepOldImage: Boolean(next.keepOldImage) });
                    try { hooks.onAvatarApplied?.(next, ref); } catch { /* ignore */ }
                }
                batchDone += 1;
                lastBatchSucceeded += 1;
            } catch (err) {
                const info = classifyImageError(err);
                next.status = info.status;
                next.errorCode = info.code;
                next.errorMessage = info.message;
                next.finishedAt = Date.now();
                next.progressPct = null;
                next.progressText = '';
                batchDone += 1;
                if (info.status === 'error') batchHasError = true;
            } finally {
                activeTaskId = '';
                activeController = null;
                emit('item-done');
            }
        }
    } finally {
        processing = false;
        const stillActive = records.some((r) => r.status === 'queued' || r.status === 'running');
        if (!stillActive && batchTotal > 0) {
            lastBatchFinishedAt = Date.now();
            const summary = { total: batchTotal, succeeded: lastBatchSucceeded, hasError: batchHasError };
            batchTotal = 0;
            batchDone = 0;
            lastBatchSucceeded = 0;
            emit('batch-complete');
            try { hooks.onBatchComplete?.(summary); } catch { /* ignore */ }
        }
    }
}

export function cancelAvatarTask(taskId) {
    const t = records.find((r) => r.id === taskId);
    if (!t) return false;
    if (t.status === 'queued') {
        t.status = 'aborted';
        t.errorCode = '已取消';
        t.errorMessage = '已从队列取消';
        t.finishedAt = Date.now();
        batchDone += 1;
        emit('cancel');
        return true;
    }
    if (t.status === 'running' && activeTaskId === taskId && activeController) {
        t.errorCode = '已终止';
        t.errorMessage = '已手动终止当前任务';
        activeController.abort();
        emit('cancel');
        return true;
    }
    return false;
}

export function skipCurrentAvatarTask() {
    if (!activeTaskId) return false;
    return cancelAvatarTask(activeTaskId);
}

export function abortAllAvatarTasks() {
    let count = 0;
    for (const r of records) {
        if (r.status === 'queued') {
            r.status = 'aborted';
            r.errorCode = '已终止';
            r.errorMessage = '已一键终止全部任务';
            r.finishedAt = Date.now();
            count += 1;
        }
    }
    if (activeController) {
        activeController.abort();
        count += 1;
    }
    if (count > 0) emit('abort-all');
    return count;
}

export function retryAvatarTask(taskId, { keepImage = false } = {}) {
    const src = records.find((r) => r.id === taskId);
    if (!src) return null;
    const retried = enqueueAvatarTasks([{
        targetKind: src.targetKind,
        targetProfileId: src.targetProfileId,
        targetNorm: src.targetNorm,
        targetName: src.targetName,
        slotId: src.slotId,
        slotLabel: src.slotLabel,
        autoPlace: src.autoPlace,
        alsoSetMain: src.alsoSetMain,
        profileId: src.profileId,
        prompt: src.rawPrompt || src.prompt,
        negativePrompt: src.negativePrompt,
        skipHead: src.rawPrompt ? src.skipHead : true,
        aiWriteIfEmpty: !src.rawPrompt && !src.prompt,
        customInfo: src.customInfo,
        autoReadContext: src.autoReadContext,
        moodName: src.moodName,
        // 重 Roll 保留原图：归位时不删除旧头像，使其继续留在本地头像库中可随时换回
        keepOldImage: keepImage,
    }])[0] || null;
    // 重试成功入队后，移除原失败/终止记录，避免同一条一直留在列表里被反复点击重试，
    // 导致同一情绪被重复生成多次。
    if (retried) {
        const idx = records.findIndex((r) => r.id === taskId);
        if (idx >= 0) records.splice(idx, 1);
        saveQueueRecords(records);
        emit('retry-replaced');
    }
    return retried;
}

export function removeAvatarTask(taskId) {
    const idx = records.findIndex((r) => r.id === taskId);
    if (idx < 0) return false;
    const t = records[idx];
    if (t.status === 'running' || t.status === 'queued') cancelAvatarTask(taskId);
    records.splice(idx, 1);
    emit('remove');
    return true;
}

export function clearCompletedAvatarTasks() {
    records = records.filter((r) => r.status === 'running' || r.status === 'queued');
    emit('clear');
}

export function clearAllAvatarTasks() {
    abortAllAvatarTasks();
    records = [];
    batchTotal = 0;
    batchDone = 0;
    emit('clear');
}
