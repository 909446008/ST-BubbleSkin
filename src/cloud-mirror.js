/**
 * ST-BubbleSkin · 本地 Blob 云端镜像层（跨设备同步）
 * - 头像 / 表情贴纸 / 情绪图标等 IndexedDB 二进制，保存时静默上传到酒馆用户目录 user/files/stbs/
 * - 读取时本地命中优先；本地缺失则按 key 回源拉取，实现换设备自动恢复
 * - 删除时同步删除云端文件；上传失败不阻塞本地使用，后台队列自动重试
 * - 文件名只允许 [A-Za-z0-9_-]，key 中的非法字符映射为 "_"，不可逆的 key 用 hash 保底
 */

const CLOUD_DIR = 'stbs';
const LIST_PREFIX = 'stbs_';
const MAX_CONCURRENT = 2;
const inflight = new Map();
const queue = [];
let running = 0;
let syncedKeys = null;
let syncedAt = 0;
const SYNC_TTL = 12 * 60 * 60 * 1000;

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
    if (!data) return false;
    const res = await fetch('/api/files/upload', {
        method: 'POST',
        headers: headers(true),
        body: JSON.stringify({ name: `${CLOUD_DIR}/${name}`, data }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return true;
}

function pump() {
    while (running < MAX_CONCURRENT && queue.length > 0) {
        const job = queue.shift();
        running += 1;
        job().catch(() => { /* 失败静默，下次保存会再补 */ }).finally(() => { running -= 1; pump(); });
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
        const ok = await uploadOne(key, latest);
        if (ok && syncedKeys) syncedKeys.add(cloudFileNameFor(key, extOf(latest)));
        return ok;
    });
    pump();
    return Promise.resolve(true);
}

export async function deleteFromCloud(key) {
    if (!key || !isCloudSyncAvailable()) return false;
    // 不依赖 /api/files/list（酒馆只列根目录，不递归子目录），按确定性文件名逐扩展名删除
    let ok = false;
    for (const ext of ['webp', 'png', 'jpg', 'jpeg']) {
        const name = cloudFileNameFor(key, ext);
        try {
            const res = await fetch('/api/files/delete', {
                method: 'POST',
                headers: headers(true),
                body: JSON.stringify({ path: `${CLOUD_DIR}/${name}` }),
            });
            if (res.ok) { ok = true; if (syncedKeys) syncedKeys.delete(name); }
        } catch { /* ignore */ }
    }
    return ok;
}

/** 拉取云端已有文件名集合（12 小时缓存） */
export async function listCloudKeys() {
    if (syncedKeys && Date.now() - syncedAt < SYNC_TTL) return Array.from(syncedKeys);
    try {
        const res = await fetch('/api/files/list', {
            method: 'POST',
            headers: headers(true),
            body: JSON.stringify({ prefix: '' }),
        });
        if (!res.ok) return syncedKeys ? Array.from(syncedKeys) : [];
        const all = await res.json();
        const set = new Set((Array.isArray(all) ? all : []).filter((n) => n.startsWith(LIST_PREFIX)));
        syncedKeys = set;
        syncedAt = Date.now();
        return Array.from(set);
    } catch {
        return syncedKeys ? Array.from(syncedKeys) : [];
    }
}

/**
 * 本地未命中时按 key 回源拉取
 * @returns {Promise<Blob|null>}
 */
export async function fetchFromCloud(key) {
    if (!key || !isCloudSyncAvailable()) return null;
    for (const ext of ['webp', 'png', 'jpg', 'jpeg']) {
        const name = cloudFileNameFor(key, ext);
        try {
            const res = await fetch(`/user/files/${CLOUD_DIR}/${name}`, { cache: 'force-cache' });
            if (res.ok) {
                const blob = await res.blob();
                if (blob && blob.size > 24) return blob;
            }
        } catch { /* try next ext */ }
    }
    return null;
}
export function cloudUrlFor(key, ext = 'webp') {
    return `/user/files/${CLOUD_DIR}/${cloudFileNameFor(key, ext)}`;
}

/** 供设置页展示的同步状态 */
export async function getCloudSyncStatus() {
    const available = isCloudSyncAvailable();
    if (!available) return { available: false, count: 0 };
    const list = await listCloudKeys();
    return { available: true, count: list.length };
}
