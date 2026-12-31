/**
 * ST-BubbleSkin · IndexedDB 头像图片压缩存储库
 * - 上传/生成图片统一居中裁方并压缩为 256x256 WebP/JPEG（单张 15~30KB），不占 localStorage 配额
 * - 配置中只保存轻量索引键 "idb://<key>"，内存维护 ObjectURL 缓存实现同步零闪动渲染
 */

const DB_NAME = 'st_bubble_skin_avatars';
const STORE_NAME = 'images';
const DB_VERSION = 1;

const urlCache = new Map();
const inflightLoads = new Map(); // key -> Array<Function>
let dbPromise = null;

/**
 * 从云端镜像回源并回填本地 IndexedDB（换设备恢复）
 */
async function backfillFromCloud(key) {
    try {
        const mod = await import('./cloud-mirror.js');
        const blob = await mod.fetchFromCloud(key);
        if (!blob) return null;
        const db = await openDb();
        await new Promise((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).put(blob, key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
        return blob;
    } catch {
        return null;
    }
}

function openDb() {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') {
        return Promise.reject(new Error('当前环境不支持 IndexedDB'));
    }
    dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
    });
    return dbPromise;
}

export function isIdbRef(url) {
    return typeof url === 'string' && url.startsWith('idb://');
}

export function idbRefToKey(ref) {
    return isIdbRef(ref) ? ref.slice(6) : '';
}

/**
 * 将任意 File / Blob 居中裁切为正方形并压缩（默认 256x256）
 */
export async function compressAvatarBlob(fileOrBlob, size = 256, quality = 0.86) {
    if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
        return fileOrBlob;
    }
    try {
        const bmp = await createImageBitmap(fileOrBlob);
        const side = Math.min(bmp.width, bmp.height);
        const sx = Math.floor((bmp.width - side) / 2);
        const sy = Math.floor((bmp.height - side) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
        bmp.close?.();
        const blob = await new Promise((resolve) => {
            canvas.toBlob((b) => {
                if (b) resolve(b);
                else canvas.toBlob((jb) => resolve(jb || fileOrBlob), 'image/jpeg', quality);
            }, 'image/webp', quality);
        });
        return blob || fileOrBlob;
    } catch {
        return fileOrBlob;
    }
}

/**
 * 保存透明底小贴纸到 IndexedDB（默认压缩至 64x64 PNG 保留透明通道），返回 "idb://<key>"
 */
export async function saveStickerBlob(key, fileOrBlob) {
    const cleanKey = String(key || `mico_${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_:\-.\u4e00-\u9fff]/g, '_');
    let outBlob = fileOrBlob;
    if (typeof document !== 'undefined' && typeof createImageBitmap === 'function') {
        try {
            const bmp = await createImageBitmap(fileOrBlob);
            const canvas = document.createElement('canvas');
            canvas.width = 64;
            canvas.height = 64;
            const ctx = canvas.getContext('2d');
            const scale = Math.min(64 / bmp.width, 64 / bmp.height);
            const dw = Math.round(bmp.width * scale);
            const dh = Math.round(bmp.height * scale);
            ctx.drawImage(bmp, Math.floor((64 - dw) / 2), Math.floor((64 - dh) / 2), dw, dh);
            bmp.close?.();
            const png = await new Promise((resolve) => canvas.toBlob((b) => resolve(b || fileOrBlob), 'image/png'));
            if (png) outBlob = png;
        } catch { /* keep original */ }
    }
    const db = await openDb();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(outBlob, cleanKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('写入图标失败'));
    });
    import('./cloud-mirror.js').then((m) => m.mirrorToCloud(cleanKey, outBlob)).catch(() => {});
    const prev = urlCache.get(cleanKey);
    if (prev && typeof URL !== 'undefined' && URL.revokeObjectURL) {
        try { URL.revokeObjectURL(prev); } catch { /* ignore */ }
    }
    if (typeof URL !== 'undefined' && URL.createObjectURL) {
        urlCache.set(cleanKey, URL.createObjectURL(outBlob));
    }
    return `idb://${cleanKey}`;
}

/**
 * 保存头像到 IndexedDB，返回 "idb://<key>"
 */
export async function saveAvatarBlob(key, fileOrBlob) {
    const cleanKey = String(key || `av-${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_:\-.\u4e00-\u9fff]/g, '_');
    const compressed = await compressAvatarBlob(fileOrBlob);
    const db = await openDb();
    await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(compressed, cleanKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('写入头像失败'));
    });
    import('./cloud-mirror.js').then((m) => m.mirrorToCloud(cleanKey, compressed)).catch(() => {});
    const prev = urlCache.get(cleanKey);
    if (prev && typeof URL !== 'undefined' && URL.revokeObjectURL) {
        try { URL.revokeObjectURL(prev); } catch { /* ignore */ }
    }
    if (typeof URL !== 'undefined' && URL.createObjectURL) {
        urlCache.set(cleanKey, URL.createObjectURL(compressed));
    }
    return `idb://${cleanKey}`;
}

/**
 * 同步获取已缓存的 ObjectURL；若尚未加载则异步从 IndexedDB 读取并触发回调
 */
export function resolveIdbAvatarUrl(ref, onReady) {
    if (!isIdbRef(ref)) return ref || '';
    const key = idbRefToKey(ref);
    if (!key) return '';
    if (urlCache.has(key)) return urlCache.get(key);

    if (inflightLoads.has(key)) {
        if (typeof onReady === 'function') inflightLoads.get(key).push(onReady);
        return '';
    }
    const callbacks = typeof onReady === 'function' ? [onReady] : [];
    inflightLoads.set(key, callbacks);

    openDb().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
    })).then(async (blob) => {
        let finalBlob = blob;
        if (!finalBlob) finalBlob = await backfillFromCloud(key);
        const waiting = inflightLoads.get(key) || [];
        inflightLoads.delete(key);
        if (!finalBlob || typeof URL === 'undefined' || !URL.createObjectURL) return;
        let objUrl = urlCache.get(key);
        if (!objUrl) {
            objUrl = URL.createObjectURL(finalBlob);
            urlCache.set(key, objUrl);
        }
        for (const cb of waiting) { try { cb(objUrl); } catch { /* ignore */ } }
    }).catch(() => { inflightLoads.delete(key); });

    return '';
}

/**
 * 删除指定 IndexedDB 头像
 */
export async function deleteAvatarBlob(ref) {
    if (!isIdbRef(ref)) return;
    const key = idbRefToKey(ref);
    if (!key) return;
    const prev = urlCache.get(key);
    if (prev && typeof URL !== 'undefined' && URL.revokeObjectURL) {
        try { URL.revokeObjectURL(prev); } catch { /* ignore */ }
    }
    urlCache.delete(key);
    inflightLoads.delete(key);
    try {
        const db = await openDb();
        await new Promise((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).delete(key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
    } catch { /* ignore */ }
    import('./cloud-mirror.js').then((m) => m.deleteFromCloud(key)).catch(() => {});
}

/**
 * 列出 IndexedDB 中所有已存头像条目（含 key、ref 与字节体积）
 */
export async function listAllStoredAvatars() {
    try {
        const db = await openDb();
        const items = [];
        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const req = tx.objectStore(STORE_NAME).openCursor();
            req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor) { resolve(); return; }
                const key = String(cursor.key);
                const val = cursor.value;
                items.push({
                    key,
                    ref: `idb://${key}`,
                    size: val && typeof val.size === 'number' ? val.size : 0,
                    type: val && val.type ? val.type : 'image/webp',
                });
                cursor.continue();
            };
            req.onerror = () => reject(req.error);
        });
        // 本地缺失但云端存在的头像也纳入列表（换设备后头像库仍可见，点开时自动回源）
        try {
            const mod = await import('./cloud-mirror.js');
            const cloud = await mod.listCloudEntries();
            const localKeys = new Set(items.map((x) => x.key));
            const parseKey = (name) => {
                const m = String(name).match(/^stbs_(.+)_([a-z0-9]+)\.[a-z0-9]+$/);
                return m ? m[1] : '';
            };
            for (const entry of cloud) {
                const k = entry.key || parseKey(entry.name);
                if (!k || localKeys.has(k)) continue;
                items.push({ key: k, ref: `idb://${k}`, size: 0, type: 'image/webp', cloudOnly: true });
                localKeys.add(k);
            }
        } catch { /* ignore */ }
        return items;
    } catch {
        return [];
    }
}

/**
 * 读取指定 IndexedDB 头像原始 Blob
 */
export async function getAvatarBlob(ref) {
    if (!isIdbRef(ref)) return null;
    const key = idbRefToKey(ref);
    if (!key) return null;
    try {
        const db = await openDb();
        const local = await new Promise((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const req = tx.objectStore(STORE_NAME).get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        });
        if (local) return local;
        return await backfillFromCloud(key);
    } catch {
        return null;
    }
}

/**
 * 将头像（idb:// 或图片 URL）保存到本地文件
 */
export async function downloadAvatarByRef(ref, baseName = 'avatar') {
    if (!ref || typeof document === 'undefined') return false;
    const safeName = String(baseName || 'avatar').replace(/[\\/:*?"<>|]/g, '_').slice(0, 48) || 'avatar';
    let blob = null;
    if (isIdbRef(ref)) {
        blob = await getAvatarBlob(ref);
    } else {
        try {
            const res = await fetch(ref);
            if (res.ok) blob = await res.blob();
        } catch { /* fallback open */ }
    }
    if (blob && typeof URL !== 'undefined' && URL.createObjectURL) {
        const ext = blob.type.includes('png') ? 'png' : (blob.type.includes('jpeg') || blob.type.includes('jpg') ? 'jpg' : 'webp');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName}.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 1500);
        return true;
    }
    if (!isIdbRef(ref)) {
        window.open(ref, '_blank', 'noopener');
        return true;
    }
    return false;
}

/**
 * 收集当前配置中所有仍被引用的 idb:// 头像引用集合
 */
export function collectUsedAvatarRefs(settings) {
    const used = new Set();
    const scanObj = (ov) => {
        if (!ov || typeof ov !== 'object') return;
        if (isIdbRef(ov.avatarUrl)) used.add(ov.avatarUrl);
        if (ov.moodAvatars && typeof ov.moodAvatars === 'object') {
            for (const u of Object.values(ov.moodAvatars)) {
                if (isIdbRef(u)) used.add(u);
            }
        }
    };
    scanObj(settings?.demoProfile);
    scanObj(settings?.demoProfile2);
    for (const ov of Object.values(settings?.characterOverrides || {})) scanObj(ov);
    for (const p of (settings?.characterProfiles || [])) scanObj(p);
    for (const p of (settings?.userProfiles || [])) scanObj(p);
    for (const u of Object.values(settings?.moodBucketIcons || {})) {
        if (isIdbRef(u)) used.add(u);
    }
    for (const u of Object.values(settings?.moodWordIcons || {})) {
        if (isIdbRef(u)) used.add(u);
    }
    // 套系条目与「恢复自动」快照里的图同样属于用户资产，不能被清理当成孤儿
    for (const set of (settings?.avatarSets || [])) {
        for (const e of (set?.entries || [])) {
            if (isIdbRef(e?.ref)) used.add(e.ref);
        }
    }
    for (const snap of Object.values(settings?.avatarSetMeta?.restoreByName || {})) {
        for (const slot of Object.values(snap?.slots || {})) {
            if (isIdbRef(slot?.original)) used.add(slot.original);
        }
    }
    return used;
}

/**
 * 清理未被任何角色引用且未加锁保护的孤儿头像
 */
export async function pruneUnusedAvatars(usedRefsSet, lockedKeysArr = []) {
    const all = await listAllStoredAvatars();
    const locked = new Set(Array.isArray(lockedKeysArr) ? lockedKeysArr : []);
    let removed = 0;
    let kept = 0;
    let freedBytes = 0;
    for (const item of all) {
        if (usedRefsSet.has(item.ref) || locked.has(item.key)) {
            kept += 1;
            continue;
        }
        await deleteAvatarBlob(item.ref);
        removed += 1;
        freedBytes += item.size || 0;
    }
    return { removed, kept, freedBytes };
}

/**
 * 从 IndexedDB key 与配置引用反推头像所属角色名与时间戳，用于头像库按角色分组与历史上限轮换
 */
export function inferAvatarOwner(item, settings) {
    const ref = item?.ref || '';
    const key = String(item?.key || '');
    const allProfiles = [
        ...(settings?.characterProfiles || []),
        ...(settings?.userProfiles || []),
    ];
    for (const p of allProfiles) {
        if (!p) continue;
        if (p.avatarUrl === ref || Object.values(p.moodAvatars || {}).includes(ref)) {
            return p.name || '未归类';
        }
    }
    if (settings?.demoProfile && (settings.demoProfile.avatarUrl === ref || Object.values(settings.demoProfile.moodAvatars || {}).includes(ref))) {
        return settings.demoProfile.displayName || '演示角色';
    }
    if (settings?.demoProfile2 && (settings.demoProfile2.avatarUrl === ref || Object.values(settings.demoProfile2.moodAvatars || {}).includes(ref))) {
        return settings.demoProfile2.displayName || '演示角色2';
    }
    // 解析队列生成 key：main_<norm>_<ts36> 或 mood_<slotId>_<norm>_<ts36>（兼容 slotId 自带 mood_ 前缀）
    const mMain = key.match(/^main_(.+)_[a-z0-9]{6,10}$/i);
    const mMood = key.match(/^mood_(?:mood_)?[^_]+_(.+)_[a-z0-9]{6,10}$/i);
    const mCustom = key.match(/^(?:char|user)_(.+?)_(?:[a-z0-9]{6,10}|main|mood)$/i);
    const rawNorm = (mMain?.[1] || mMood?.[1] || mCustom?.[1] || '').trim();
    if (rawNorm) {
        const hit = allProfiles.find((p) => p?.name && p.name.toLowerCase() === rawNorm.toLowerCase());
        return hit ? hit.name : rawNorm;
    }
    return '未归类';
}

function parseKeyTimestamp(key) {
    const m = String(key || '').match(/_([a-z0-9]{6,10})$/i);
    if (!m) return 0;
    const n = parseInt(m[1], 36);
    return Number.isFinite(n) ? n : 0;
}

/**
 * 按自定义单角色上限轮换清理超出配额的未引用且未加锁旧图（0 表示不限制）
 */
export async function pruneCharacterAvatarHistory(ownerName, maxPerChar, settings) {
    const limit = Number(maxPerChar);
    if (!ownerName || !Number.isFinite(limit) || limit <= 0) return { removed: 0, freedBytes: 0 };
    const all = await listAllStoredAvatars();
    const used = collectUsedAvatarRefs(settings);
    const locked = new Set(Array.isArray(settings?.lockedAvatarKeys) ? settings.lockedAvatarKeys : []);
    const targetLow = String(ownerName).trim().toLowerCase();

    const group = all.filter((it) => inferAvatarOwner(it, settings).toLowerCase() === targetLow);
    if (group.length <= limit) return { removed: 0, freedBytes: 0 };

    const removable = group
        .filter((it) => !used.has(it.ref) && !locked.has(it.key))
        .sort((a, b) => parseKeyTimestamp(a.key) - parseKeyTimestamp(b.key));

    let excess = group.length - limit;
    let removed = 0;
    let freedBytes = 0;
    for (const it of removable) {
        if (excess <= 0) break;
        await deleteAvatarBlob(it.ref);
        removed += 1;
        freedBytes += it.size || 0;
        excess -= 1;
    }
    return { removed, freedBytes };
}
