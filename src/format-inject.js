/**
 * ST-BubbleSkin · 一键注入格式提示词
 * - 世界书：新建独立的「BubbleSkin」全局世界书，只含一条常驻条目，自动挂到全局；绝不读写其他世界书
 * - 作者注释：以独立标记块写入，不覆盖用户自己写的备注
 * - 预设：仅复制到剪贴板，由用户自行粘贴
 */

import { getSettings, saveSettings, getSTContext } from './settings.js';

export const MANAGED_BOOK_NAME = 'BubbleSkin';
const ENTRY_COMMENT = 'BubbleSkin · 对话格式';
const MARK_START = '<!-- BubbleSkin Format Start -->';
const MARK_END = '<!-- BubbleSkin Format End -->';

function getInjectState() {
    const s = getSettings();
    if (!s.formatInject || typeof s.formatInject !== 'object') s.formatInject = {};
    return s.formatInject;
}

function getCharKey(ctx) {
    const ch = Array.isArray(ctx?.characters) ? ctx.characters[ctx.characterId] : null;
    return String(ch?.avatar || ch?.name || 'global');
}

function hashText(text) {
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    return String(h);
}

function extractManagedBlock(note) {
    const raw = String(note || '');
    const a = raw.indexOf(MARK_START);
    const b = raw.indexOf(MARK_END);
    if (a < 0 || b < a) return null;
    return raw.slice(a, b + MARK_END.length);
}

function supportsWorldInfo(ctx) {
    return Boolean(ctx?.loadWorldInfo && ctx?.saveWorldInfo && ctx?.worldInfoEntry?.create && ctx?.worldInfoEntry?.setGlobalSelection);
}

/**
 * 注入到独立全局世界书「BubbleSkin」
 * @returns {Promise<{ok:boolean, action?:'created'|'updated', message?:string}>}
 */
export async function injectFormatPromptToWorldInfo(text) {
    const content = String(text || '').trim();
    if (!content) return { ok: false, message: '提示词为空' };
    const ctx = getSTContext();
    if (!supportsWorldInfo(ctx)) return { ok: false, message: '当前环境不支持世界书接口' };
    try {
        let data = null;
        try { data = await ctx.loadWorldInfo(MANAGED_BOOK_NAME); } catch { data = null; }
        if (data && typeof data === 'object' && data.entries) {
            // 已存在同名书：只有包含插件条目时才允许更新，否则视为用户自有书，绝不覆盖
            const hasManaged = Object.values(data.entries).some((e) => e && e.comment === ENTRY_COMMENT);
            if (!hasManaged && Object.keys(data.entries).length > 0) {
                return { ok: false, message: `已存在名为「${MANAGED_BOOK_NAME}」的世界书，且不是插件创建的，请先改名或删除后再注入` };
            }
        }
        if (!data || typeof data !== 'object' || !data.entries) {
            if (typeof ctx.createWorldBook !== 'function') return { ok: false, message: '当前环境不支持新建世界书' };
            const created = await ctx.createWorldBook(MANAGED_BOOK_NAME);
            if (!created) return { ok: false, message: '新建世界书失败' };
            data = { entries: {} };
        }
        const entries = Object.values(data.entries || {});
        let entry = entries.find((e) => e && e.comment === ENTRY_COMMENT);
        let action = 'updated';
        if (!entry) {
            entry = ctx.worldInfoEntry.create(MANAGED_BOOK_NAME, data);
            if (!entry) return { ok: false, message: '创建世界书条目失败' };
            entry.comment = ENTRY_COMMENT;
            entry.key = [];
            entry.constant = true;
            entry.disable = false;
            entry.order = 95;
            entry.position = 0;
            entry.role = 0;
            entry.depth = 4;
            entry.probability = 100;
            entry.excludeRecursion = true;
            entry.preventRecursion = true;
            action = 'created';
        }
        entry.content = content;
        await ctx.saveWorldInfo(MANAGED_BOOK_NAME, data, true);
        try { await ctx.worldInfoEntry.setGlobalSelection(MANAGED_BOOK_NAME, true); } catch { /* 某些分支不支持全局勾选 */ }
        if (typeof ctx.updateWorldInfoList === 'function') {
            try { await ctx.updateWorldInfoList(); } catch { /* ignore */ }
        }
        const st = getInjectState();
        st.world = { book: MANAGED_BOOK_NAME, hash: hashText(content), at: Date.now(), charKey: getCharKey(ctx) };
        saveSettings();
        return { ok: true, action };
    } catch (err) {
        return { ok: false, message: err?.message || String(err) };
    }
}

/** 移除插件创建的独立世界书（只删这一本，不触碰其他世界书） */
export async function removeFormatPromptFromWorldInfo() {
    const ctx = getSTContext();
    const st = getInjectState();
    if (!ctx?.loadWorldInfo) { st.world = null; saveSettings(); return { ok: true, action: 'absent' }; }
    try {
        const data = await ctx.loadWorldInfo(MANAGED_BOOK_NAME).catch(() => null);
        if (!data?.entries) { st.world = null; saveSettings(); return { ok: true, action: 'absent' }; }
        const hasManaged = Object.values(data.entries).some((e) => e && e.comment === ENTRY_COMMENT);
        if (hasManaged && typeof ctx.deleteWorldBook === 'function') {
            try { await ctx.worldInfoEntry.setGlobalSelection(MANAGED_BOOK_NAME, false); } catch { /* ignore */ }
            await ctx.deleteWorldBook(MANAGED_BOOK_NAME);
        }
        st.world = null;
        saveSettings();
        return { ok: true, action: hasManaged ? 'removed' : 'absent' };
    } catch (err) {
        return { ok: false, message: err?.message || String(err) };
    }
}

/**
 * 注入到作者注释：以独立标记块写入，不覆盖用户自己写的备注
 */
export async function injectFormatPromptToAuthorNote(text) {
    const content = String(text || '').trim();
    if (!content) return { ok: false, message: '提示词为空' };
    const ctx = getSTContext();
    const meta = ctx?.chatMetadata;
    if (!meta || typeof meta !== 'object') return { ok: false, message: '当前环境不支持作者注释' };
    try {
        const block = `${MARK_START}\n${content}\n${MARK_END}`;
        const cur = String(meta.note_prompt || '');
        const prevBlock = extractManagedBlock(cur);
        const next = prevBlock ? cur.replace(prevBlock, block) : `${cur.trimEnd()}${cur.trim() ? '\n\n' : ''}${block}`;
        meta.note_prompt = next;
        meta.note_interval = Math.max(1, Number(meta.note_interval) || 1);
        meta.note_position = Number(meta.note_position) || 1;
        meta.note_depth = Number.isFinite(Number(meta.note_depth)) ? Number(meta.note_depth) : 4;
        try { ctx.chatMetadata = meta; } catch { /* setter 可能不存在，直接引用已生效 */ }
        const st = getInjectState();
        st.note = { hash: hashText(content), at: Date.now(), charKey: getCharKey(ctx) };
        saveSettings();
        return { ok: true };
    } catch (err) {
        return { ok: false, message: err?.message || String(err) };
    }
}

/** 从作者注释移除插件写入的标记块 */
export async function removeFormatPromptFromAuthorNote() {
    const ctx = getSTContext();
    const meta = ctx?.chatMetadata;
    const st = getInjectState();
    if (meta && typeof meta === 'object') {
        const cur = String(meta.note_prompt || '');
        const block = extractManagedBlock(cur);
        if (block) {
            meta.note_prompt = cur.replace(block, '').trim();
            try { ctx.chatMetadata = meta; } catch { /* ignore */ }
        }
    }
    st.note = null;
    saveSettings();
    return { ok: true };
}

/**
 * 当前注入状态与是否有未同步的更新
 */
export function getFormatInjectStatus(currentText = '') {
    const st = getInjectState();
    const h = currentText ? hashText(currentText) : '';
    const ctx = getSTContext();
    const ck = getCharKey(ctx);
    const world = st.world && st.world.charKey === ck ? st.world : null;
    const note = st.note && st.note.charKey === ck ? st.note : null;
    return {
        world,
        note,
        worldOutdated: Boolean(world && h && world.hash !== h),
        noteOutdated: Boolean(note && h && note.hash !== h),
    };
}
