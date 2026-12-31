/**
 * ST-BubbleSkin · 视图事件总线（零依赖）
 * 事件：config:changed / draft:changed / focus:changed / workspace:changed / queue:changed
 * D20：config:changed 在同一微任务周期内按 domains 合并去重后分发一次；其余事件同步分发。
 */

const listeners = new Map();

let configBatch = null;
let configFlushScheduled = false;

function isEventName(event) {
    return typeof event === 'string' && event.length > 0;
}

function normalizeConfigDomains(raw) {
    if (raw === undefined || raw === null) return ['all'];
    const list = Array.isArray(raw) ? raw : [raw];
    const out = [];
    for (const item of list) {
        if (typeof item !== 'string') continue;
        const name = item.trim();
        if (name && !out.includes(name)) out.push(name);
    }
    return out.length ? out : ['all'];
}

function mergeConfigDomains(target, incoming) {
    if (target.includes('all')) return;
    if (incoming.includes('all')) {
        target.length = 0;
        target.push('all');
        return;
    }
    for (const name of incoming) {
        if (!target.includes(name)) target.push(name);
    }
}

function scheduleConfigFlush() {
    if (configFlushScheduled) return;
    configFlushScheduled = true;
    const run = () => {
        configFlushScheduled = false;
        flushConfigBatch();
    };
    if (typeof queueMicrotask === 'function') queueMicrotask(run);
    else Promise.resolve().then(run);
}

function flushConfigBatch() {
    const batch = configBatch;
    configBatch = null;
    if (!batch) return 0;
    const payload = { domains: batch.domains };
    if (batch.source !== undefined) payload.source = batch.source;
    return dispatch('config:changed', payload);
}

function dispatch(event, payload) {
    const bucket = listeners.get(event);
    if (!bucket || bucket.size === 0) return 0;
    const snapshot = Array.from(bucket);
    let delivered = 0;
    for (const handler of snapshot) {
        if (!listeners.get(event)?.has(handler)) continue;
        delivered++;
        try {
            handler(payload);
        } catch (err) {
            try { console.error(`[stbs view-bus] ${event} 监听器异常`, err); } catch { /* ignore */ }
        }
    }
    return delivered;
}

/**
 * 订阅事件；同一事件重复订阅同一回调只保留一次。返回取消订阅函数。
 */
export function on(event, handler) {
    if (!isEventName(event) || typeof handler !== 'function') return () => {};
    let bucket = listeners.get(event);
    if (!bucket) {
        bucket = new Set();
        listeners.set(event, bucket);
    }
    bucket.add(handler);
    return () => off(event, handler);
}

/**
 * 取消订阅指定回调；成功移除返回 true。
 */
export function off(event, handler) {
    if (!isEventName(event) || typeof handler !== 'function') return false;
    const bucket = listeners.get(event);
    if (!bucket || !bucket.has(handler)) return false;
    bucket.delete(handler);
    if (bucket.size === 0) listeners.delete(event);
    return true;
}

/**
 * 派发事件：config:changed 入队并按 D20 合并，返回 0；其余事件按注册顺序同步派发，返回实际送达数。
 * 单个监听器抛错不影响其余监听器与调用方。
 */
export function emit(event, payload) {
    if (!isEventName(event)) return 0;
    if (event === 'config:changed') {
        const source = payload && typeof payload === 'object' ? payload : {};
        if (!configBatch) configBatch = { domains: [], source: undefined };
        mergeConfigDomains(configBatch.domains, normalizeConfigDomains(source.domains));
        if (source.source !== undefined) configBatch.source = source.source;
        scheduleConfigFlush();
        return 0;
    }
    return dispatch(event, payload);
}

/**
 * 立即同步分发待处理的 config:changed 批次（测试与页面卸载前可用）。
 */
export function flushViewBus() {
    return flushConfigBatch();
}

export function listenerCount(event) {
    if (!isEventName(event)) return 0;
    return listeners.get(event)?.size || 0;
}
