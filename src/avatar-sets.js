/**
 * ST-BubbleSkin · 头像套系引擎
 * - 套系是独立于角色档案的实体：只存「角色名 + 槽位 id → 图片引用」的映射，不存图片本体
 * - scope: 'card'（绑定当前角色卡）| 'global'（所有角色卡共享）
 * - 槽位数量任意，跟随情绪色系动态变化；应用时按名字匹配当前卡里有的角色，缺失角色保留原头像
 */

import { getSettings, saveSettings } from './settings.js';
import { normalizeName as baseNormalizeName } from './utils.js';
import { getProfilesList } from './profiles.js';
import { getMoodBuckets } from './palettes.js';
import { getCurrentChatKey } from './gender.js';

/** 套系内部名字键：去空白 + 小写，用于角色名/别名/带空格写法的宽松匹配 */
function normalizeName(raw) {
    return baseNormalizeName(raw).replace(/\s+/g, '').toLowerCase();
}

export { normalizeName };

export const PRESET_STYLE_TAGS = ['现代', '古风', '民国', '二次元', '写实', '赛博', '奇幻', '可爱'];
const MAIN_SLOT = '__main__';

function store() {
    const s = getSettings();
    if (!Array.isArray(s.avatarSets)) s.avatarSets = [];
    if (!s.avatarSetMeta || typeof s.avatarSetMeta !== 'object') s.avatarSetMeta = { activeByName: {}, restoreByName: {} };
    if (!s.avatarSetMeta.activeByName || typeof s.avatarSetMeta.activeByName !== 'object') s.avatarSetMeta.activeByName = {};
    if (!s.avatarSetMeta.restoreByName || typeof s.avatarSetMeta.restoreByName !== 'object') s.avatarSetMeta.restoreByName = {};
    return s.avatarSets;
}

function meta() {
    store();
    return getSettings().avatarSetMeta;
}

function uid36() {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function cardKey() {
    // 角色卡标识优先用头像文件名（跨设备稳定），其次角色名，最后退回会话键
    const ctx = (typeof globalThis !== 'undefined' ? globalThis.SillyTavern?.getContext?.() : null)
        || (typeof window !== 'undefined' ? window.SillyTavern?.getContext?.() : null);
    const ch = Array.isArray(ctx?.characters) ? ctx.characters[ctx.characterId] : null;
    return String(ch?.avatar || ch?.name || getCurrentChatKey() || 'global');
}

export function listAvatarSets({ scope = 'all', style = '', keyword = '' } = {}) {
    const ck = cardKey();
    const q = String(keyword || '').trim().toLowerCase();
    return store().filter((set) => {
        if (!set || typeof set !== 'object') return false;
        // 「全部」= 本卡的套系 + 全局套系；换卡后别的卡的套系不显示
        if (scope !== 'global' && set.scope === 'card' && set.cardKey !== ck) return false;
        if (scope === 'card' && !(set.scope === 'card' && set.cardKey === ck)) return false;
        if (scope === 'global' && set.scope !== 'global') return false;
        if (style && !(set.tags || []).includes(style)) return false;
        if (q && !String(set.name || '').toLowerCase().includes(q)) return false;
        return true;
    }).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/** 含有某个角色的套系（名字归一化比对） */
export function listAvatarSetsFor(name) {
    const nm = normalizeName(name);
    if (!nm) return [];
    return listAvatarSets().filter((s) => (s.entries || []).some((e) => normalizeName(e?.name) === nm));
}

export function getAvatarSet(id) {
    return store().find((x) => x && x.id === id) || null;
}

function readCurrentSnapshot(names, { includeMain = true } = {}) {
    const buckets = getMoodBuckets();
    const slotIds = buckets.map((b) => b.id);
    const entries = [];
    // 默认只收角色档案；用户头像属于「全局层」，不混入角色套系
    const list = getProfilesList('character');
    const wanted = names && names.length ? names.map(normalizeName) : null;
    const targets = list.filter((p) => p && (wanted ? wanted.includes(normalizeName(p.name)) : p.enabled !== false));
    for (const p of targets) {
        if (!p?.name) continue;
        if (includeMain && p.avatarUrl) entries.push({ name: p.name, slotId: MAIN_SLOT, ref: p.avatarUrl });
        for (const sid of slotIds) {
            const ref = p.moodAvatars?.[sid];
            if (ref) entries.push({ name: p.name, slotId: sid, ref });
        }
    }
    return entries;
}

/**
 * 把当前头像配置保存为一套套系
 * @param {object} opts
 * @param {string} opts.name 套系名称
 * @param {string[]} [opts.tags] 风格标签
 * @param {'card'|'global'} [opts.scope='card']
 * @param {string[]} [opts.names] 只保存这些角色；为空则保存全部已启用角色
 */
export function saveAsAvatarSet({ name, tags = [], scope = 'card', names = null, source = 'local' } = {}) {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('请填写套系名称');
    const entries = readCurrentSnapshot(names);
    if (entries.length === 0) throw new Error('当前没有可保存的头像');
    const set = {
        id: `set_${uid36()}`,
        name: clean.slice(0, 24),
        tags: (Array.isArray(tags) ? tags : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 6),
        scope: scope === 'global' ? 'global' : 'card',
        cardKey: scope === 'global' ? '' : cardKey(),
        source,
        author: '',
        entries,
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
    store().unshift(set);
    saveSettings();
    return set;
}

export function renameAvatarSet(id, name) {
    const set = getAvatarSet(id);
    const clean = String(name || '').trim();
    if (!set || !clean) return false;
    set.name = clean.slice(0, 24);
    set.updatedAt = Date.now();
    saveSettings();
    return true;
}

export function updateAvatarSetTags(id, tags) {
    const set = getAvatarSet(id);
    if (!set) return false;
    set.tags = (Array.isArray(tags) ? tags : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 6);
    set.updatedAt = Date.now();
    saveSettings();
    return true;
}

export function duplicateAvatarSet(id, newName = '') {
    const set = getAvatarSet(id);
    if (!set) return null;
    const copy = {
        ...set,
        id: `set_${uid36()}`,
        name: (String(newName || '').trim() || `${set.name} 副本`).slice(0, 24),
        source: 'local',
        entries: set.entries.map((e) => ({ ...e })),
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
    store().unshift(copy);
    saveSettings();
    return copy;
}

export function deleteAvatarSet(id) {
    const list = store();
    const i = list.findIndex((x) => x && x.id === id);
    if (i < 0) return false;
    list.splice(i, 1);
    const m = meta();
    for (const [nm, sid] of Object.entries(m.activeByName || {})) {
        if (sid === id) {
            delete m.activeByName[nm];
            delete m.restoreByName?.[nm];
        }
    }
    saveSettings();
    return true;
}

/** 增量更新套系中某个角色某个槽位的引用 */
export function setAvatarSetEntry(id, name, slotId, ref) {
    const set = getAvatarSet(id);
    if (!set || !name) return false;
    if (!Array.isArray(set.entries)) set.entries = [];
    const nm = normalizeName(name);
    const i = set.entries.findIndex((e) => normalizeName(e.name) === nm && e.slotId === slotId);
    if (ref) {
        if (i >= 0) set.entries[i].ref = ref;
        else set.entries.push({ name, slotId, ref });
    } else if (i >= 0) {
        set.entries.splice(i, 1);
    }
    set.updatedAt = Date.now();
    saveSettings();
    return true;
}

/**
 * 应用套系到角色档案
 * @param {object} opts
 * @param {string} [opts.onlyName] 只应用这一个角色
 * @returns {{applied:number, skipped:string[]}}
 */
export function applyAvatarSet(id, { onlyName = '', onlyKind = '' } = {}) {
    const set = getAvatarSet(id);
    if (!set) return { applied: 0, skipped: [] };
    // 套系只存角色档案，不触碰用户自设
    const list = onlyKind === 'user' ? getProfilesList('user') : getProfilesList('character');
    const byNorm = new Map();
    for (const p of list) if (p?.name) byNorm.set(normalizeName(p.name), p);
    const only = onlyName ? normalizeName(onlyName) : '';
    const wanted = new Set();
    const writes = new Map();
    const m = meta();
    let applied = 0;
    for (const e of set.entries || []) {
        if (!e?.name || !e.ref) continue;
        const nm = normalizeName(e.name);
        if (only && nm !== only) continue;
        wanted.add(nm);
        const p = byNorm.get(nm);
        if (!p) continue;
        const prevSlot = m.restoreByName?.[nm]?.slots?.[e.slotId];
        const cur = e.slotId === MAIN_SLOT ? p.avatarUrl : p.moodAvatars?.[e.slotId];
        // 当前图仍是上次套系写入的图 → 保留最早的自动原值，避免重复应用把套系值当原值
        const original = (prevSlot && cur === prevSlot.written) ? prevSlot.original : (cur || null);
        if (e.slotId === MAIN_SLOT) p.avatarUrl = e.ref;
        else {
            if (!p.moodAvatars || typeof p.moodAvatars !== 'object') p.moodAvatars = {};
            p.moodAvatars[e.slotId] = e.ref;
        }
        if (!writes.has(nm)) writes.set(nm, {});
        writes.get(nm)[e.slotId] = { original, written: e.ref };
        applied += 1;
    }
    // 「使用中」按角色记：同一张卡里不同角色可各用一套；同时记录可还原的快照
    for (const [nm, slots] of writes) {
        const prev = m.restoreByName[nm]?.slots || {};
        m.restoreByName[nm] = { slots: { ...prev, ...slots } };
        m.activeByName[nm] = set.id;
    }
    saveSettings();
    return { applied, skipped: Array.from(wanted).filter((n) => !writes.has(n)) };
}

/** 某个角色当前使用的套系 id */
export function getActiveAvatarSetIdFor(name) {
    if (!name) return '';
    const id = meta().activeByName?.[normalizeName(name)] || '';
    return id && getAvatarSet(id) ? id : '';
}

/** 某个角色当前在用的套系数量（用于卡片展示「N 个角色在用」） */
export function getActiveAvatarSetUserCount(id) {
    const active = meta().activeByName || {};
    let n = 0;
    for (const [nm, sid] of Object.entries(active)) {
        if (sid === id && getAvatarSet(id)) n += 1;
    }
    return n;
}

/** 让一个角色脱离套系，按快照还原到自动外观；用户手动改过的图保持不动 */
export function detachAvatarSetFor(name) {
    const nm = normalizeName(name);
    if (!nm) return false;
    const m = meta();
    const snap = m.restoreByName?.[nm];
    if (!(nm in m.activeByName) && !snap) return false;
    if (snap?.slots) {
        const list = [...getProfilesList('character'), ...getProfilesList('user')];
        const p = list.find((x) => x?.name && normalizeName(x.name) === nm);
        if (p) {
            for (const [sid, slot] of Object.entries(snap.slots)) {
                if (!slot?.written) continue;
                const cur = sid === MAIN_SLOT ? p.avatarUrl : p.moodAvatars?.[sid];
                if (cur !== slot.written) continue;
                if (sid === MAIN_SLOT) {
                    if (slot.original) p.avatarUrl = slot.original;
                    else delete p.avatarUrl;
                } else {
                    if (!p.moodAvatars || typeof p.moodAvatars !== 'object') p.moodAvatars = {};
                    if (slot.original) p.moodAvatars[sid] = slot.original;
                    else delete p.moodAvatars[sid];
                }
            }
        }
    }
    delete m.activeByName[nm];
    delete m.restoreByName[nm];
    saveSettings();
    return true;
}

/** 兼容旧调用：使用状态改为按角色记，此函数不再返回有效值 */
export function getActiveAvatarSetId() {
    return '';
}

/** 当前卡里所有角色在用的套系 id 集合，供列表页标记 */
export function getActiveAvatarSetIds() {
    const ids = new Set();
    for (const id of Object.values(meta().activeByName || {})) {
        if (getAvatarSet(id)) ids.add(id);
    }
    return ids;
}
/** 套系对当前卡的覆盖情况：缺哪些角色、缺哪些槽位（名字归一化比对） */
export function getAvatarSetCoverage(set) {
    const buckets = getMoodBuckets();
    const slotCount = buckets.length + 1;
    const names = new Set((set?.entries || []).map((e) => normalizeName(e?.name)).filter(Boolean));
    const current = getProfilesList('character').filter((p) => p && p.enabled !== false).map((p) => p.name);
    const missingChars = current.filter((n) => !names.has(normalizeName(n)));
    const missingSlots = {};
    for (const n of names) {
        const got = new Set((set.entries || []).filter((e) => normalizeName(e.name) === normalizeName(n)).map((e) => e.slotId));
        const miss = [MAIN_SLOT, ...buckets.map((b) => b.id)].filter((sid) => !got.has(sid)).length;
        if (miss > 0) missingSlots[n] = miss;
    }
    return { charCount: names.size, slotCount, missingChars, missingSlots };
}

/** 套系封面：取第一条主头像引用，否则第一条任意引用 */
export function getAvatarSetCoverRef(set) {
    const main = (set?.entries || []).find((e) => e.slotId === MAIN_SLOT && e.ref);
    return main?.ref || set?.entries?.[0]?.ref || '';
}

/* ============ 导出 / 导入（含图片打包） ============ */

function blobToB64(blob) {
    return new Promise((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
        r.onerror = () => resolve('');
        r.readAsDataURL(blob);
    });
}

function b64ToBlob(b64, type = 'image/webp') {
    const clean = String(b64 || '').replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/=]+$/.test(clean)) throw new Error('图片数据格式无效');
    let bin;
    try { bin = atob(clean); } catch { throw new Error('图片数据解码失败'); }
    if (bin.length > 2 * 1024 * 1024) throw new Error('单张图片超过 2 MB');
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type });
}

/**
 * 导出套系为可分享文件（图片内嵌 base64）
 * @returns {Promise<object>} 可 JSON.stringify 的对象
 */
export async function exportAvatarSetBundle(id, { withImages = true } = {}) {
    const set = getAvatarSet(id);
    if (!set) throw new Error('套系不存在');
    const avatarStore = await import('./avatar-store.js');
    const refs = Array.from(new Set((set.entries || []).map((e) => e.ref).filter(Boolean)));
    const images = {};
    let skippedRemote = 0;
    let missingLocal = 0;
    if (withImages) {
        for (const ref of refs) {
            if (!avatarStore.isIdbRef(ref)) { skippedRemote += 1; continue; }
            const blob = await avatarStore.getAvatarBlob(ref).catch(() => null);
            if (!blob) { missingLocal += 1; continue; }
            images[avatarStore.idbRefToKey(ref)] = { type: blob.type || 'image/webp', data: await blobToB64(blob) };
        }
    }
    return {
        format: 'ST-BubbleSkin-AvatarSet',
        version: 1,
        exportedAt: new Date().toISOString(),
        name: set.name,
        tags: set.tags || [],
        author: set.author || '',
        entries: set.entries || [],
        images,
        skippedRemote,
        missingLocal,
    };
}

/**
 * 从文件导入套系；内嵌图片写回本地 IndexedDB 并镜像到云端
 * @returns {Promise<object>} 新建的套系
 */
export async function importAvatarSetBundle(raw, { scope = 'global' } = {}) {
    if (!raw || typeof raw !== 'object' || raw.format !== 'ST-BubbleSkin-AvatarSet') {
        throw new Error('不是有效的头像套系文件');
    }
    if (!Array.isArray(raw.entries) || raw.entries.length === 0) throw new Error('套系内没有头像');
    if (raw.entries.length > 2000) throw new Error('套系条目过多');
    const images = raw.images && typeof raw.images === 'object' ? raw.images : {};
    // 先全部校验并解码，任何一步失败都不触碰存储，避免留下孤儿图片
    let total = 0;
    const decoded = [];
    for (const [key, img] of Object.entries(images)) {
        if (!img?.data) continue;
        const blob = b64ToBlob(img.data, img.type || 'image/webp');
        total += blob.size;
        if (total > 30 * 1024 * 1024) throw new Error('图片总量超过 30 MB');
        decoded.push([key, blob]);
    }
    const avatarStore = await import('./avatar-store.js');
    const keyMap = {};
    const written = [];
    try {
        for (const [key, blob] of decoded) {
            const newKey = `${key}_imp_${Date.now().toString(36)}`;
            await avatarStore.saveAvatarBlob(newKey, blob);
            written.push(newKey);
            keyMap[key] = `idb://${newKey}`;
        }
    } catch (err) {
        for (const k of written) await avatarStore.deleteAvatarBlob(`idb://${k}`).catch(() => {});
        throw new Error(`写入图片失败：${err?.message || err}`);
    }
    const entries = raw.entries.map((e) => {
        let ref = e.ref || '';
        if (avatarStore.isIdbRef(ref)) {
            const k = avatarStore.idbRefToKey(ref);
            if (keyMap[k]) ref = keyMap[k];
            else return null;
        }
        return { name: String(e.name || '').trim(), slotId: String(e.slotId || ''), ref };
    }).filter((e) => e.name && e.ref);
    if (entries.length === 0) {
        for (const k of written) await avatarStore.deleteAvatarBlob(`idb://${k}`).catch(() => {});
        throw new Error('套系内没有可用的头像');
    }
    const set = {
        id: `set_${uid36()}`,
        name: String(raw.name || '导入套系').slice(0, 24),
        tags: (Array.isArray(raw.tags) ? raw.tags : []).map((t) => String(t)).slice(0, 6),
        scope: scope === 'card' ? 'card' : 'global',
        cardKey: scope === 'card' ? cardKey() : '',
        source: 'imported',
        author: String(raw.author || '').slice(0, 24),
        entries,
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
    try {
        store().unshift(set);
        saveSettings();
    } catch (err) {
        try {
            const list = store();
            const idx = list.indexOf(set);
            if (idx >= 0) list.splice(idx, 1);
        } catch { /* ignore */ }
        for (const k of written) await avatarStore.deleteAvatarBlob(`idb://${k}`).catch(() => {});
        throw new Error(`写入套系失败：${err?.message || err}`);
    }
    return set;
}
