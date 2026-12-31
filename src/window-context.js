/**
 * ST-BubbleSkin · 窗口上下文
 * legacy=true 走旧整块刷新回调；窗口模式只向订阅方发语义化刷新通知。
 */

import { makeInstanceKey } from './instance-key.js';

export function normalizeRefreshDomains(domains) {
    if (domains === undefined || domains === null || domains === '') return ['all'];
    const list = Array.isArray(domains) ? domains : [domains];
    const out = [];
    for (const item of list) {
        if (typeof item !== 'string') continue;
        const name = item.trim();
        if (name && !out.includes(name)) out.push(name);
    }
    return out.length ? out : ['all'];
}

function resolveLegacyRefresh(legacy, options) {
    if (typeof legacy === 'function') return legacy;
    if (legacy && typeof legacy === 'object' && typeof legacy.refresh === 'function') return legacy.refresh;
    if (typeof options.legacyRefresh === 'function') return options.legacyRefresh;
    if (typeof options.onLegacyRefresh === 'function') return options.onLegacyRefresh;
    return null;
}

export function createWindowContext(options = {}) {
    const kind = options.kind === 'tool' ? 'tool' : 'app';
    const appId = typeof options.appId === 'string' ? options.appId : '';
    const toolId = typeof options.toolId === 'string' ? options.toolId : '';
    const profileId = typeof options.profileId === 'string' ? options.profileId : '';
    const target = typeof options.target === 'string' ? options.target : '';
    const legacyOpt = options.legacy;
    const legacyRefresh = resolveLegacyRefresh(legacyOpt, options);
    const legacy = Boolean(legacyOpt) || typeof options.legacyRefresh === 'function' || typeof options.onLegacyRefresh === 'function';
    const instanceKey = kind === 'tool'
        ? makeInstanceKey('tool', toolId, target)
        : makeInstanceKey('app', appId, profileId);
    const refreshListeners = new Set();
    if (typeof options.onRefresh === 'function') refreshListeners.add(options.onRefresh);

    const context = {
        kind,
        appId,
        toolId,
        profileId,
        target,
        instanceKey,
        legacy,
        isLegacy() {
            return legacy;
        },
        onRefresh(handler) {
            if (typeof handler !== 'function') return () => {};
            refreshListeners.add(handler);
            return () => refreshListeners.delete(handler);
        },
        refresh(domains) {
            const list = normalizeRefreshDomains(domains);
            if (legacy) {
                if (!legacyRefresh) return { mode: 'legacy', domains: list, instanceKey, handled: false };
                legacyRefresh(list, context);
                return { mode: 'legacy', domains: list, instanceKey, handled: true };
            }
            let handled = 0;
            for (const handler of Array.from(refreshListeners)) {
                if (!refreshListeners.has(handler)) continue;
                handled++;
                try {
                    handler(list, context);
                } catch (err) {
                    try { console.error('[stbs window-context] 刷新监听器异常', err); } catch { /* ignore */ }
                }
            }
            return { mode: 'window', domains: list, instanceKey, handled };
        },
        dispose() {
            refreshListeners.clear();
        },
    };
    return context;
}
