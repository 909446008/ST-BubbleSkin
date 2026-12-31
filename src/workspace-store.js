/**
 * ST-BubbleSkin · 工作台视图状态存储（独立 localStorage 键，不进 extensionSettings）
 */

import { isValidInstanceKey, makeInstanceKey } from './instance-key.js';

export const WORKSPACE_STORAGE_KEY = 'ST_BubbleSkin_Workspace_v1';
export const WORKSPACE_VERSION = 1;
export const WORKSPACE_WRITE_DEBOUNCE_MS = 200;
export const SIDE_WIDTH_DEFAULT = 236;
export const SIDE_WIDTH_MIN = 168;
export const SIDE_WIDTH_MAX = 480;
export const GALLERY_NAV_WIDTH_DEFAULT = 100;
export const GALLERY_NAV_WIDTH_MIN = 88;
export const GALLERY_NAV_WIDTH_MAX = 260;
export const WORKSPACE_DOCK_ORDER = Object.freeze([
    'visual', 'styles', 'palettes', 'chars', 'mood', 'rules',
    'gallery', 'image', 'models', 'tts', 'prompts', 'settings',
]);

const TIERS = new Set(['compact', 'regular', 'large']);
const DEVICE_MODES = new Set(['auto', 'desktop', 'tablet', 'mobile']);
const APP_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const PROFILE_ID_FORBIDDEN = /[\s:]/;

let cache = null;
let writeTimer = null;

function getStorage() {
    try {
        const ls = globalThis.localStorage;
        if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') return ls;
    } catch { /* 隐私模式等场景下访问 storage 本身可能抛错 */ }
    return null;
}

function clampNumber(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
}

function sanitizeProfileId(value) {
    if (typeof value !== 'string' || !value || value.length > 120) return '';
    if (PROFILE_ID_FORBIDDEN.test(value)) return '';
    return value;
}

function sanitizeWindow(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const appId = typeof raw.appId === 'string' ? raw.appId.trim() : '';
    if (!appId || appId.length > 64 || !APP_ID_PATTERN.test(appId)) return null;
    const profileId = sanitizeProfileId(raw.profileId);
    const key = makeInstanceKey('app', appId, profileId);
    if (!key) return null;
    return {
        key,
        appId,
        profileId,
        x: clampNumber(raw.x, 80, -10000, 10000),
        y: clampNumber(raw.y, 70, -10000, 10000),
        w: clampNumber(raw.w, 720, 200, 8000),
        h: clampNumber(raw.h, 540, 160, 8000),
        tier: TIERS.has(raw.tier) ? raw.tier : 'regular',
        minimized: raw.minimized === true,
        z: clampNumber(raw.z, 12, 1, 90),
    };
}

function sanitizeDockOrder(raw) {
    const out = [];
    if (Array.isArray(raw)) {
        for (const id of raw) {
            if (typeof id === 'string' && WORKSPACE_DOCK_ORDER.includes(id) && !out.includes(id)) out.push(id);
        }
    }
    for (const id of WORKSPACE_DOCK_ORDER) {
        if (!out.includes(id)) out.push(id);
    }
    return out;
}

function sanitizeWallpaper(raw) {
    const mode = raw && typeof raw.mode === 'string' && raw.mode.trim() ? raw.mode.trim().slice(0, 24) : 'auto';
    return { mode, collapsed: Boolean(raw && raw.collapsed === true) };
}

export function createDefaultWorkspace() {
    return {
        v: WORKSPACE_VERSION,
        dockOrder: [...WORKSPACE_DOCK_ORDER],
        windows: [],
        focused: null,
        wallpaper: { mode: 'auto', collapsed: false },
        queue: { collapsed: true },
        deviceMode: 'auto',
        layoutPreset: 'default',
        sideWidth: SIDE_WIDTH_DEFAULT,
        galleryNavWidth: GALLERY_NAV_WIDTH_DEFAULT,
        winGeom: {},
    };
}

function sanitizeWinGeom(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
        if (!isValidInstanceKey(k) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
        out[k] = {
            x: clampNumber(v.x, 80, -10000, 10000),
            y: clampNumber(v.y, 70, -10000, 10000),
            w: clampNumber(v.w, 720, 200, 8000),
            h: clampNumber(v.h, 540, 160, 8000),
            tier: TIERS.has(v.tier) ? v.tier : 'regular',
        };
    }
    return out;
}

/**
 * 规范化任意输入：非对象或版本不符整体回退默认值；版本正确时逐字段补齐缺省并丢弃非法项。
 */
export function normalizeWorkspace(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return createDefaultWorkspace();
    if (raw.v !== WORKSPACE_VERSION) return createDefaultWorkspace();
    const defaults = createDefaultWorkspace();
    const windows = [];
    const seen = new Set();
    if (Array.isArray(raw.windows)) {
        for (const item of raw.windows) {
            const win = sanitizeWindow(item);
            if (!win || seen.has(win.key)) continue;
            seen.add(win.key);
            windows.push(win);
        }
    }
    const focused = isValidInstanceKey(raw.focused) && seen.has(raw.focused) ? raw.focused : null;
    const layoutPreset = typeof raw.layoutPreset === 'string' && raw.layoutPreset.trim()
        ? raw.layoutPreset.trim().slice(0, 32)
        : defaults.layoutPreset;
    return {
        v: WORKSPACE_VERSION,
        dockOrder: sanitizeDockOrder(raw.dockOrder),
        windows,
        focused,
        wallpaper: sanitizeWallpaper(raw.wallpaper),
        queue: { collapsed: !(raw.queue && raw.queue.collapsed === false) },
        deviceMode: DEVICE_MODES.has(raw.deviceMode) ? raw.deviceMode : defaults.deviceMode,
        layoutPreset,
        sideWidth: clampNumber(raw.sideWidth, defaults.sideWidth, SIDE_WIDTH_MIN, SIDE_WIDTH_MAX),
        galleryNavWidth: clampNumber(raw.galleryNavWidth, defaults.galleryNavWidth, GALLERY_NAV_WIDTH_MIN, GALLERY_NAV_WIDTH_MAX),
        winGeom: sanitizeWinGeom(raw.winGeom),
    };
}

/**
 * 从 localStorage 读取并校验；无数据、损坏 JSON、版本不符均回退默认值。
 */
export function loadWorkspace() {
    const fallback = createDefaultWorkspace();
    const ls = getStorage();
    if (!ls) {
        cache = fallback;
        return cache;
    }
    let rawText = null;
    try {
        rawText = ls.getItem(WORKSPACE_STORAGE_KEY);
    } catch {
        rawText = null;
    }
    if (typeof rawText !== 'string' || !rawText) {
        cache = fallback;
        return cache;
    }
    let parsed = null;
    try {
        parsed = JSON.parse(rawText);
    } catch {
        parsed = null;
    }
    cache = parsed ? normalizeWorkspace(parsed) : fallback;
    return cache;
}

export function getWorkspace() {
    if (cache) return cache;
    return loadWorkspace();
}

function scheduleWrite() {
    if (writeTimer) clearTimeout(writeTimer);
    writeTimer = setTimeout(() => {
        writeTimer = null;
        writeNow();
    }, WORKSPACE_WRITE_DEBOUNCE_MS);
}

function writeNow() {
    if (!cache) return false;
    const ls = getStorage();
    if (!ls) return false;
    try {
        ls.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(cache));
        return true;
    } catch {
        return false;
    }
}

export function saveWorkspace(workspace) {
    cache = normalizeWorkspace(workspace);
    scheduleWrite();
    return cache;
}

/**
 * 按补丁更新：传函数时以当前值为入参；传对象时浅合并顶层，wallpaper / queue 再做一层合并。
 */
export function updateWorkspace(patch) {
    const current = getWorkspace();
    let next = current;
    if (typeof patch === 'function') {
        next = patch(current) ?? current;
    } else if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
        next = { ...current, ...patch };
        if (patch.wallpaper && typeof patch.wallpaper === 'object') {
            next.wallpaper = { ...current.wallpaper, ...patch.wallpaper };
        }
        if (patch.queue && typeof patch.queue === 'object') {
            next.queue = { ...current.queue, ...patch.queue };
        }
    }
    return saveWorkspace(next);
}

export function flushWorkspace() {
    if (writeTimer) {
        clearTimeout(writeTimer);
        writeTimer = null;
    }
    return writeNow();
}

/**
 * 清空布局：取消待写入的防抖任务、移除存储键、内存回到默认值。
 */
export function resetLayout() {
    if (writeTimer) {
        clearTimeout(writeTimer);
        writeTimer = null;
    }
    cache = createDefaultWorkspace();
    const ls = getStorage();
    try {
        if (ls && typeof ls.removeItem === 'function') ls.removeItem(WORKSPACE_STORAGE_KEY);
    } catch { /* ignore */ }
    return cache;
}
