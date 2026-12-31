/**
 * ST-BubbleSkin · 本地 Blob 云端镜像层（跨设备同步）
 * - 头像 / 表情贴纸 / 情绪图标等 IndexedDB 二进制，保存时静默上传到酒馆用户目录 user/files/stbs/
 * - 读取时本地命中优先；本地缺失则按 key 回源拉取，实现换设备自动恢复
 * - 删除时按登记表精确文件名删除；上传失败静默，下次保存同 key 会重新入队补传
 * - 文件名只允许 [A-Za-z0-9_-]，key 中的非法字符映射为 "_"，不可逆的 key 用 hash 保底
 */

const CLOUD_DIR = 'stbs';
const LIST_PREFIX = 'stbs_';
const EXTS = ['webp', 'png', 'jpg', 'jpeg', 'webm', 'mp3', 'ogg', 'wav'];
const MAX_CONCURRENT = 2;
const inflight = new Map();
const queue = [];
let running = 0;
let syncedKeys = null;
let syncedAt = 0;
const SYNC_TTL = 12 * 60 * 60 * 1000;

const ALLOWED_TYPES = ['image/', 'audio/', 'video/', 'application/octet-stream'];
const FETCH_TIMEOUT_MS = 30000;

/** 带超时的 fetch：避免单个请求挂死永久占用上传并发槽（MAX_CONCURRENT = 2） */
async function fetchWithTimeout(url, options = {}) {
    if (typeof AbortController !== 'function') return fetch(url, options);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

function ctx() {
    const c = (typeof globalThis !== 'undefined' ? globalThis.SillyTavern?.getContext?.() : null)
        || (typeof window !== 'undefined' ? window.SillyTavern?.getContext?.() : null);
    return c || null;
}

function headers(json = true) {
    const c = ctx();
    const h = c?.getRequestHeaders ? c.getRequestHeaders() : {};
    if (!json) { delete h['Content-Type']; delete h['content-type']; }
    return h;
}

async function registry() {
    return import('./mirror-registry.js');
}

export function isCloudSyncAvailable() {
    const c = ctx();
    return Boolean(c?.getRequestHeaders);
}

/** 把任意 key 编成安全且唯一的云端文件名 */
export function cloudFileNameFor(key, ext = 'webp') {
    const safe = String(key || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 96);
    let h = 0;
    const raw = String(key || '');
    for (let i = 0; i < raw.length; i++) h = ((h * 31) + raw.charCodeAt(i)) >>> 0;
    return `${LIST_PREFIX}${safe}_${h.toString(36)}.${ext}`;
}

function extOf(blob) {
    const t = String(blob?.type || '').toLowerCase();
    if (t.includes('png')) return 'png';
    if (t.includes('jpeg') || t.includes('jpg')) return 'jpg';
    if (t.includes('webm')) return 'webm';
    if (t.includes('mpeg')) return 'mp3';
    if (t.includes('ogg')) return 'ogg';
    if (t.includes('wav')) return 'wav';
    return 'webp';
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
        r.onerror = () => reject(r.error || new Error('read blob failed'));
        r.readAsDataURL(blob);
    });
}

async function uploadOne(key, blob) {
    const name = cloudFileNameFor(key, extOf(blob));
    const data = await blobToBase64(blob);
    if (!data) return null;
    const res = await fetchWithTimeout('/api/files/upload', {
        method: 'POST',
        headers: headers(true),
        body: JSON.stringify({ name: `${CLOUD_DIR}/${name}`, data }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return name;
}

function pump() {
    while (running < MAX_CONCURRENT && queue.length > 0) {
        const job = queue.shift();
        running += 1;
        job().catch(() => { /* 失败静默，下次保存同 key 会重新入队补传 */ }).finally(() => { running -= 1; pump(); });
    }
}

/**
 * 保存后调用：本地写完立即入队上传，不阻塞调用方
 * @returns {Promise<boolean>} 是否已入队（云端不可用时返回 false）
 */
export function mirrorToCloud(key, blob) {
    if (!key || !blob || !isCloudSyncAvailable()) return Promise.resolve(false);
    if (inflight.has(key)) inflight.get(key).push(blob);
    else inflight.set(key, [blob]);
    queue.push(async () => {
        const pending = inflight.get(key) || [];
        inflight.delete(key);
        const latest = pending[pending.length - 1];
        const name = await uploadOne(key, latest);
        if (!name) return false;
        const reg = await registry();
        reg.markMirrored(key, name);
        if (syncedKeys) syncedKeys.add(name);
        return true;
    });
    pump();
    return Promise.resolve(true);
}

/** 两种服务端路径约定：官方 /api/files/delete 基于 root，部分魔改版基于 files */
function candidatePaths(name) {
    return [`files/${CLOUD_DIR}/${name}`, `${CLOUD_DIR}/${name}`];
}

async function verifyExisting(paths) {
    if (!paths.length) return [];
    try {
        const res = await fetchWithTimeout('/api/files/verify', {
            method: 'POST',
            headers: headers(true),
            body: JSON.stringify({ urls: paths }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (!data || typeof data !== 'object') return null;
        return paths.filter((p) => data[p] === true);
    } catch {
        return null;
    }
}

async function deletePath(path) {
    try {
        const res = await fetchWithTimeout('/api/files/delete', {
            method: 'POST',
            headers: headers(true),
            body: JSON.stringify({ path }),
        });
        return res.ok;
    } catch {
        return false;
    }
}

async function deleteByName(name) {
    const paths = candidatePaths(name);
    const existing = await verifyExisting(paths);
    const targets = existing === null ? paths : existing;
    let ok = false;
    for (const p of targets) {
        if (await deletePath(p)) ok = true;
    }
    if (ok && syncedKeys) syncedKeys.delete(name);
    return ok;
}

export async function deleteFromCloud(key) {
    if (!key || !isCloudSyncAvailable()) return false;
    const reg = await registry();
    const names = reg.getMirroredEntries().filter((e) => e.key === key).map((e) => e.name);
    if (names.length) {
        let ok = false;
        for (const name of names) {
            if (await deleteByName(name)) {
                reg.unmarkMirrorByName(name);
                ok = true;
            }
        }
        return ok;
    }
    // 历史未登记文件：一次 verify 批量探测候选扩展名，只删真实存在的
    const allPaths = EXTS.flatMap((ext) => candidatePaths(cloudFileNameFor(key, ext)));
    const existing = await verifyExisting(allPaths);
    if (existing !== null) {
        let ok = false;
        for (const p of existing) if (await deletePath(p)) ok = true;
        return ok;
    }
    for (const ext of EXTS) {
        if (await deleteByName(cloudFileNameFor(key, ext))) return true;
    }
    return false;
}

/** 列出云端已有文件名：登记表为主，不递归的 /api/files/list 仅作补充 */
export async function listCloudKeys() {
    if (syncedKeys && Date.now() - syncedAt < SYNC_TTL) return Array.from(syncedKeys);
    let set = new Set((await registry()).getMirroredFileNames());
    try {
        const res = await fetchWithTimeout('/api/files/list', {
            method: 'POST',
            headers: headers(true),
            body: JSON.stringify({ prefix: '' }),
        });
        if (res.ok) {
            const all = await res.json();
            for (const n of (Array.isArray(all) ? all : [])) {
                if (n.startsWith(LIST_PREFIX)) set.add(n);
            }
        }
    } catch { /* 登记表仍可用 */ }
    syncedKeys = set;
    syncedAt = Date.now();
    return Array.from(set);
}

function isAllowedBlob(blob) {
    if (!blob || blob.size <= 24) return false;
    const type = String(blob.type || '').toLowerCase();
    if (!type) return true;
    return ALLOWED_TYPES.some((prefix) => type.startsWith(prefix));
}

/**
 * 本地未命中时按 key 回源拉取
 * @returns {Promise<Blob|null>}
 */
export async function fetchFromCloud(key) {
    if (!key || !isCloudSyncAvailable()) return null;
    const reg = await registry();
    const known = reg.getMirroredEntries().filter((e) => e.key === key).map((e) => e.name);
    const names = [...new Set([...known, ...EXTS.map((ext) => cloudFileNameFor(key, ext))])];
    for (const name of names) {
        try {
            const res = await fetchWithTimeout(`/user/files/${CLOUD_DIR}/${name}`, { cache: 'no-store' });
            if (!res.ok) continue;
            const blob = await res.blob();
            if (isAllowedBlob(blob)) return blob;
        } catch (err) { /* try next */
            if (err?.name === 'AbortError') break; // 当前回源请求已超时，不再逐个扩展名空等
        }
    }
    return null;
}

export function cloudUrlFor(key, ext = 'webp') {
    return `/user/files/${CLOUD_DIR}/${cloudFileNameFor(key, ext)}`;
}

/** 返回云端文件名与原始 key 的精确映射（换设备头像库回显用） */
export async function listCloudEntries() {
    const entries = (await registry()).getMirroredEntries();
    try {
        const res = await fetchWithTimeout('/api/files/list', {
            method: 'POST',
            headers: headers(true),
            body: JSON.stringify({ prefix: '' }),
        });
        if (res.ok) {
            const all = await res.json();
            const known = new Set(entries.map((e) => e.name));
            for (const n of (Array.isArray(all) ? all : [])) {
                if (n.startsWith(LIST_PREFIX) && !known.has(n)) {
                    const m = String(n).match(/^stbs_(.+)_([a-z0-9]+)\.[a-z0-9]+$/);
                    if (m) entries.push({ name: n, key: m[1] });
                }
            }
        }
    } catch { /* 登记表仍可用 */ }
    return entries;
}

/** 供设置页展示的同步状态 */
export async function getCloudSyncStatus() {
    const available = isCloudSyncAvailable();
    if (!available) return { available: false, count: 0 };
    const list = await listCloudKeys();
    return { available: true, count: list.length };
}
