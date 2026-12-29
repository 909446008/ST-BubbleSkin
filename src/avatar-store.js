/**
 * ST-BubbleSkin · IndexedDB 头像图片压缩存储库
 * - 上传/生成图片统一居中裁方并压缩为 256x256 WebP/JPEG（单张 15~30KB），不占 localStorage 配额
 * - 配置中只保存轻量索引键 "idb://<key>"，内存维护 ObjectURL 缓存实现同步零闪动渲染
 */

const DB_NAME = 'st_bubble_skin_avatars';
const STORE_NAME = 'images';
const DB_VERSION = 1;

const urlCache = new Map();
let dbPromise = null;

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

    openDb().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
    })).then((blob) => {
        if (!blob || typeof URL === 'undefined' || !URL.createObjectURL) return;
        const objUrl = URL.createObjectURL(blob);
        urlCache.set(key, objUrl);
        if (typeof onReady === 'function') onReady(objUrl);
    }).catch(() => { /* ignore */ });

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
    try {
        const db = await openDb();
        await new Promise((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).delete(key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
    } catch { /* ignore */ }
}
