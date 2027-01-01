/**
 * ST-BubbleSkin · 12 个 App 的窗口元数据注册表
 * 本模块不静态依赖 ui.js 或任何 ui-*.js；mount 为适配器，由调用方注册实际渲染函数。
 */

const mountProviders = new Map();

/**
 * 注册某个 App 的挂载实现（P1 由工作台壳注入现有 render* 函数）。
 */
export function registerAppMount(appId, mountFn) {
    if (typeof appId !== 'string' || !appId.trim()) return false;
    if (typeof mountFn !== 'function') return false;
    mountProviders.set(appId, mountFn);
    return true;
}

export function unregisterAppMount(appId) {
    return mountProviders.delete(appId);
}

export function getAppMount(appId) {
    return mountProviders.get(appId) || null;
}

function createMount(appId) {
    return function mount(host, deps) {
        const fn = mountProviders.get(appId);
        if (typeof fn !== 'function') return null;
        return fn(host, deps);
    };
}

const APP_DEFINITIONS = [
    { id: 'visual', title: '外观', singleton: true, multiInstanceByProfile: false, domains: ['visual', 'layout'], groups: ['general', 'typography', 'motion'] },
    { id: 'styles', title: '样式', singleton: true, multiInstanceByProfile: false, domains: ['styles'], groups: [] },
    { id: 'palettes', title: '配色', singleton: true, multiInstanceByProfile: false, domains: ['palettes'], groups: [] },
    { id: 'chars', title: '角色', singleton: false, multiInstanceByProfile: true, domains: ['chars', 'users'], groups: ['chars', 'users'] },
    { id: 'mood', title: '心情', singleton: true, multiInstanceByProfile: false, domains: ['mood', 'chars'], groups: ['buckets', 'pills'] },
    { id: 'rules', title: '规则', singleton: true, multiInstanceByProfile: false, domains: ['rules'], groups: ['parse', 'format'] },
    { id: 'gallery', title: '图库', singleton: true, multiInstanceByProfile: false, domains: ['gallery', 'sets'], groups: ['all', 'albums', 'recent', 'unused'] },
    { id: 'image', title: '生图', singleton: false, multiInstanceByProfile: true, domains: ['image'], groups: [] },
    { id: 'models', title: '模型', singleton: false, multiInstanceByProfile: true, domains: ['models'], groups: [] },
    { id: 'tts', title: '语音', singleton: true, multiInstanceByProfile: false, domains: ['tts'], groups: [] },
    { id: 'prompts', title: '提示词', singleton: true, multiInstanceByProfile: false, domains: ['prompts'], groups: [] },
    { id: 'settings', title: '设置', singleton: true, multiInstanceByProfile: false, domains: ['theme', 'skin', 'layout', 'queue'], groups: ['general', 'import-export', 'diagnostics'] },
    { id: 'ailog', title: '日志', singleton: true, multiInstanceByProfile: false, domains: ['ai', 'log'], groups: [] },
];

export const APP_REGISTRY = Object.freeze(APP_DEFINITIONS.map((def) => Object.freeze({
    ...def,
    domains: Object.freeze([...def.domains]),
    groups: Object.freeze([...def.groups]),
    mount: createMount(def.id),
})));

export const APP_IDS = Object.freeze(APP_REGISTRY.map((app) => app.id));

export function getAppMeta(appId) {
    return APP_REGISTRY.find((app) => app.id === appId) || null;
}

export function listApps() {
    return APP_REGISTRY.slice();
}
