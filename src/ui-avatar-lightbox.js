/**
 * ST-BubbleSkin · 256×256 原图头像预览浮层与 IndexedDB 头像库管理弹窗
 */

import { escapeHtml, shouldIgnoreEscClose, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { openToolWindow } from './ui-workbench-tools.js';
import { resolveAssetOrAvatarUrl } from './aliases.js';
import { getOverlayRoot } from './overlay-root.js';
import {
    isIdbRef, idbRefToKey, resolveIdbAvatarUrl,
    listAllStoredAvatars, downloadAvatarByRef,
    collectUsedAvatarRefs, pruneUnusedAvatars,
    inferAvatarOwner, pruneCharacterAvatarHistory,
} from './avatar-store.js';

function isKeyLocked(key) {
    return Array.isArray(getSettings().lockedAvatarKeys) && getSettings().lockedAvatarKeys.includes(key);
}

function toggleKeyLock(key) {
    const s = getSettings();
    if (!Array.isArray(s.lockedAvatarKeys)) s.lockedAvatarKeys = [];
    const idx = s.lockedAvatarKeys.indexOf(key);
    if (idx >= 0) {
        s.lockedAvatarKeys.splice(idx, 1);
        saveSettings();
        return false;
    }
    s.lockedAvatarKeys.push(key);
    saveSettings();
    return true;
}

/**
 * 居中弹出 256×256 原尺寸头像预览，支持下载保存与锁定保护
 */
export function openAvatarLightbox({ ref, title = '头像预览', notify, onLockChanged } = {}) {
    if (!ref || typeof document === 'undefined') return;
    document.getElementById('stbs-av-lightbox')?.remove();

    const idbKey = isIdbRef(ref) ? idbRefToKey(ref) : '';
    const mask = document.createElement('div');
    mask.id = 'stbs-av-lightbox';
    mask.className = 'stbs-av-lightbox-mask';
    const card = document.createElement('div');
    card.className = 'stbs-av-lightbox-card';
    card.innerHTML = `
        <div class="stbs-row">
            <strong style="font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(title)}</strong>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-lb-close">关闭</button>
        </div>
        <img class="stbs-av-lightbox-img" alt="${escapeHtml(title)}" />
        <div class="stbs-row" style="justify-content:center; gap:8px;">
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-lb-dl">下载保存</button>
            ${idbKey ? `<button type="button" class="stbs-btn stbs-btn-sm stbs-lb-lock">${isKeyLocked(idbKey) ? '已锁定' : '锁定保护'}</button>` : ''}
        </div>
    `;
    mask.appendChild(card);
    getOverlayRoot().appendChild(mask);

    const img = card.querySelector('.stbs-av-lightbox-img');
    const resolvedRef = isIdbRef(ref) ? ref : resolveAssetOrAvatarUrl(ref);
    if (isIdbRef(resolvedRef)) {
        const cached = resolveIdbAvatarUrl(resolvedRef, (u) => { img.src = u; });
        if (cached) img.src = cached;
    } else {
        img.src = resolvedRef;
    }

    const close = () => {
        mask.remove();
        document.removeEventListener('keydown', onEsc);
    };
    const onEsc = (e) => { if (!shouldIgnoreEscClose(e)) close(); };
    document.addEventListener('keydown', onEsc);
    mask.onclick = (e) => { if (e.target === mask) close(); };
    card.querySelector('.stbs-lb-close').onclick = close;

    card.querySelector('.stbs-lb-dl').onclick = async () => {
        const ok = await downloadAvatarByRef(resolvedRef, title);
        if (notify) notify(ok ? '已开始下载' : '下载失败', ok ? 'success' : 'error');
    };

    const lockBtn = card.querySelector('.stbs-lb-lock');
    if (lockBtn && idbKey) {
        lockBtn.onclick = () => {
            const locked = toggleKeyLock(idbKey);
            lockBtn.textContent = locked ? '已锁定' : '锁定保护';
            if (notify) notify(locked ? '已锁定，清理时保留' : '已解除锁定', 'info');
            if (typeof onLockChanged === 'function') onLockChanged(locked);
        };
    }
}

/**
 * 打开本地 IndexedDB 头像库弹窗：查看统计、一键清理未引用、锁定保护、下载、选用复用
 */
export async function openAvatarLibraryDialog({ onPick, notify } = {}) {
    if (typeof document === 'undefined') return;
    const wbRoot = document.getElementById('stbs-workbench-root');
    if (onPick && wbRoot) {
        openToolWindow({
            root: wbRoot,
            notify,
            toolId: 'avatar-library',
            target: 'pick',
            title: '从头像库选用',
            width: 560,
            height: 600,
            mount: (body, ctx) => {
                body.classList.add('stbs-avlib-tool');
                renderAvatarLibraryPanel(body, { notify, onPick: (ref) => { try { onPick(ref); } finally { ctx.close(); } } });
            },
        });
        return;
    }
    document.getElementById('stbs-avlib-mask')?.remove();

    const mask = document.createElement('div');
    mask.id = 'stbs-avlib-mask';
    mask.className = 'stbs-av-lightbox-mask';
    const card = document.createElement('div');
    card.className = 'stbs-avlib-card';
    mask.appendChild(card);
    getOverlayRoot().appendChild(mask);

    const onEsc = (e) => { if (!shouldIgnoreEscClose(e)) close(); };
    const close = () => { document.removeEventListener('keydown', onEsc); mask.remove(); };
    document.addEventListener('keydown', onEsc);
    mask.onclick = (e) => { if (e.target === mask) close(); };
    let activeOwner = '__all__';

    async function render() {
        const s = getSettings();
        const items = await listAllStoredAvatars();
        const usedSet = collectUsedAvatarRefs(s);
        const totalKb = Math.round(items.reduce((acc, x) => acc + (x.size || 0), 0) / 1024);
        const unusedCount = items.filter((x) => !usedSet.has(x.ref) && !isKeyLocked(x.key)).length;
        const limitVal = Number.isFinite(Number(s.avatarHistoryLimitPerChar)) ? Number(s.avatarHistoryLimitPerChar) : 20;

        // 按角色分组统计
        const ownerCounts = new Map();
        const enriched = items.map((it) => {
            const owner = inferAvatarOwner(it, s);
            ownerCounts.set(owner, (ownerCounts.get(owner) || 0) + 1);
            return { ...it, owner };
        });
        const owners = Array.from(ownerCounts.keys()).sort((a, b) => (a === '未归类' ? 1 : (b === '未归类' ? -1 : a.localeCompare(b, 'zh-CN'))));
        if (activeOwner !== '__all__' && !ownerCounts.has(activeOwner)) activeOwner = '__all__';
        const shownItems = activeOwner === '__all__' ? enriched : enriched.filter((x) => x.owner === activeOwner);

        card.innerHTML = `
            <div class="stbs-row">
                <div>
                    <strong style="font-size:14px;">头像库</strong>
                    <span class="stbs-muted" style="margin-left:8px;">共 ${items.length} 张 · ${totalKb} KB · 已云端同步</span>
                </div>
                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                    <label style="display:inline-flex; align-items:center; gap:4px; font-size:11.5px; color:var(--stbs-ui-muted);" title="单角色重 Roll 保留历史上限，填 0 表示不限制">
                        <span>单角色上限</span>
                        <input type="number" min="0" max="500" class="stbs-input stbs-al-limit" value="${limitVal}" style="width:58px; padding:3px 6px; font-size:12px; text-align:center;" />
                    </label>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-al-prune" ${unusedCount ? '' : 'disabled'}>清理未引用 (${unusedCount})</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-al-close">关闭</button>
                </div>
            </div>
            ${owners.length > 0 ? `
                <div class="stbs-pills stbs-al-owners" style="flex-wrap:wrap;">
                    <button type="button" class="stbs-pill ${activeOwner === '__all__' ? 'active' : ''}" data-ow="__all__">全部 (${items.length})</button>
                    ${owners.map((ow) => `<button type="button" class="stbs-pill ${activeOwner === ow ? 'active' : ''}" data-ow="${escapeHtml(ow)}">${escapeHtml(ow)} (${ownerCounts.get(ow)})</button>`).join('')}
                </div>
            ` : ''}
            <div class="stbs-avlib-grid"></div>
        `;
        card.querySelector('.stbs-al-close').onclick = close;
        const limInp = card.querySelector('.stbs-al-limit');
        limInp.onchange = async () => {
            const v = Math.max(0, Math.min(500, Math.floor(Number(limInp.value) || 0)));
            limInp.value = String(v);
            s.avatarHistoryLimitPerChar = v;
            saveSettings();
            if (v > 0) {
                let totalRm = 0;
                for (const ow of owners) {
                    const r = await pruneCharacterAvatarHistory(ow, v, s);
                    totalRm += r.removed;
                }
                if (notify) notify(totalRm > 0 ? `单角色上限已设为 ${v} 张，已轮换清理 ${totalRm} 张旧图` : `单角色历史上限已设为 ${v} 张`, 'success');
                if (totalRm > 0) render();
            } else if (notify) {
                notify('单角色历史上限已设为不限制', 'success');
            }
        };
        card.querySelectorAll('.stbs-al-owners [data-ow]').forEach((b) => {
            b.onclick = () => { activeOwner = b.dataset.ow; render(); };
        });
        bindSoftConfirm(card.querySelector('.stbs-al-prune'), async () => {
            const res = await pruneUnusedAvatars(collectUsedAvatarRefs(getSettings()), getSettings().lockedAvatarKeys || []);
            if (notify) notify(`已清理 ${res.removed} 张，释放 ${Math.round(res.freedBytes / 1024)} KB`, 'success');
            render();
        }, { confirmText: '确认清理？' });

        const grid = card.querySelector('.stbs-avlib-grid');
        if (!shownItems.length) {
            grid.innerHTML = '<div class="stbs-muted" style="padding:20px 4px;">暂无头像</div>';
            return;
        }
        shownItems.forEach((it) => {
            const used = usedSet.has(it.ref);
            const locked = isKeyLocked(it.key);
            const cell = document.createElement('div');
            cell.className = 'stbs-avlib-item';
            cell.innerHTML = `
                <div class="stbs-avlib-thumb" title="点击查看 256×256 原图">
                    <span class="stbs-avlib-badge">${locked ? '锁' : (used ? '在用' : '闲置')}</span>
                </div>
                <div style="display:flex; gap:4px; flex-wrap:wrap;">
                    ${onPick ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-al-pick" style="flex:1;">选用</button>' : ''}
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-al-lock">${locked ? '解锁' : '锁定'}</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-al-dl">下载</button>
                </div>
            `;
            const thumb = cell.querySelector('.stbs-avlib-thumb');
            const applyUrl = (u) => { if (u) thumb.style.backgroundImage = `url("${u.replace(/"/g, '\\"')}")`; };
            const cached = resolveIdbAvatarUrl(it.ref, applyUrl);
            if (cached) applyUrl(cached);

            thumb.onclick = () => openAvatarLightbox({ ref: it.ref, title: it.key, notify, onLockChanged: render });
            cell.querySelector('.stbs-al-lock').onclick = () => { toggleKeyLock(it.key); render(); };
            cell.querySelector('.stbs-al-dl').onclick = () => downloadAvatarByRef(it.ref, it.key);
            const pickBtn = cell.querySelector('.stbs-al-pick');
            if (pickBtn) {
                pickBtn.onclick = () => { onPick(it.ref); close(); };
            }
            grid.appendChild(cell);
        });
    }
    await render();
}

/**
 * 统一头像来源选择弹层：本地文件 / 粘贴图片链接 / 从本地头像库选用
 */
let openSrcPop = null;

export function openAvatarSourceDialog({ title = '设置头像', currentUrl = '', onFile, onUrl, onLibrary, anchor = null } = {}) {
    if (typeof document === 'undefined') return;
    if (anchor && openSrcPop && openSrcPop.anchor === anchor) { try { openSrcPop.close(); } catch { /* ignore */ } return; }
    if (openSrcPop) { try { openSrcPop.close(); } catch { /* ignore */ } }
    document.getElementById('stbs-avsrc-mask')?.remove();

    const usePop = Boolean(anchor && anchor.getBoundingClientRect);
    const mask = document.createElement('div');
    mask.id = usePop ? '' : 'stbs-avsrc-mask';
    mask.className = usePop ? 'stbs-avset-dlg-pop stbs-avsrc-pop' : 'stbs-av-lightbox-mask';
    const card = document.createElement('div');
    card.className = 'stbs-av-lightbox-card';
    card.style.width = usePop ? '100%' : 'min(340px, calc(100vw - 28px))';
    const initialUrl = (currentUrl && !isIdbRef(currentUrl)) ? currentUrl : '';
    card.innerHTML = `
        <div class="stbs-row">
            <strong style="font-size:13.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(title)}</strong>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-as-close">关闭</button>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <button type="button" class="stbs-btn stbs-btn-primary stbs-as-file">选择本地文件</button>
            <button type="button" class="stbs-btn stbs-as-lib">从头像库选用</button>
        </div>
        <div style="display:flex; flex-direction:column; gap:5px; padding-top:4px; border-top:1px solid var(--stbs-ui-border-soft);">
            <span class="stbs-muted" style="font-size:11.5px;">或使用图片链接</span>
            <div class="stbs-row" style="gap:6px;">
                <input class="stbs-input stbs-as-url" placeholder="https://..." value="${escapeHtml(initialUrl)}" style="flex:1;" />
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-as-apply">应用</button>
            </div>
        </div>
    `;
    mask.appendChild(card);
    getOverlayRoot().appendChild(mask);
    if (usePop) {
        const r = anchor.getBoundingClientRect();
        const w = Math.min(340, window.innerWidth - 16);
        mask.style.width = `${w}px`;
        const pr = mask.getBoundingClientRect();
        const left = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - w - 8));
        let top = r.bottom + 6;
        if (top + pr.height > window.innerHeight - 8) top = Math.max(8, r.top - pr.height - 6);
        mask.style.left = `${Math.round(left)}px`;
        mask.style.top = `${Math.round(top)}px`;
    }
    let onDown = null;
    const close = () => {
        mask.remove();
        document.removeEventListener('keydown', onEsc);
        if (onDown) document.removeEventListener('pointerdown', onDown, true);
        if (openSrcPop && openSrcPop.el === mask) openSrcPop = null;
    };
    const onEsc = (e) => { if (!shouldIgnoreEscClose(e)) close(); };
    onDown = (e) => {
        if (mask.contains(e.target)) return;
        if (anchor && (anchor === e.target || anchor.contains?.(e.target))) return;
        close();
    };
    openSrcPop = { anchor, el: mask, close };
    document.addEventListener('keydown', onEsc);
    if (usePop) setTimeout(() => { document.addEventListener('pointerdown', onDown, true); }, 0);
    else mask.onclick = (e) => { if (e.target === mask) close(); };
    card.querySelector('.stbs-as-close').onclick = close;

    card.querySelector('.stbs-as-file').onclick = () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = 'image/*';
        inp.onchange = () => {
            const f = inp.files?.[0];
            if (f && typeof onFile === 'function') { close(); onFile(f); }
        };
        inp.click();
    };
    card.querySelector('.stbs-as-lib').onclick = () => {
        close();
        if (typeof onLibrary === 'function') onLibrary();
    };
    const applyUrl = () => {
        const u = card.querySelector('.stbs-as-url').value.trim();
        if (!u) return;
        close();
        if (typeof onUrl === 'function') onUrl(u);
    };
    card.querySelector('.stbs-as-apply').onclick = applyUrl;
    card.querySelector('.stbs-as-url').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); applyUrl(); } };
}

/**
 * 图库 App 最小版内容：头像库网格（读 avatar-store，工作台「图库」窗口首次打开时才调用）
 * 复用头像库弹窗的取数、缩略图、灯箱、锁定与下载逻辑；相簿分组与检查器在 P1b 正式版补齐。
 */
export async function renderAvatarLibraryPanel(container, { notify, activeOwner: initialOwner = '__all__', onPick = null } = {}) {
    if (!container || typeof document === 'undefined') return;
    let activeOwner = initialOwner;
    container.innerHTML = '';
    const s = getSettings();
    const items = await listAllStoredAvatars();
    if (!container.isConnected) return;
    const usedSet = collectUsedAvatarRefs(s);
    const totalKb = Math.round(items.reduce((acc, x) => acc + (x.size || 0), 0) / 1024);
    const unusedCount = items.filter((x) => !usedSet.has(x.ref) && !isKeyLocked(x.key)).length;

    const ownerCounts = new Map();
    const enriched = items.map((it) => {
        const owner = inferAvatarOwner(it, s);
        ownerCounts.set(owner, (ownerCounts.get(owner) || 0) + 1);
        return { ...it, owner };
    });
    const owners = Array.from(ownerCounts.keys()).sort((a, b) => (a === '未归类' ? 1 : (b === '未归类' ? -1 : a.localeCompare(b, 'zh-CN'))));
    if (activeOwner !== '__all__' && !ownerCounts.has(activeOwner)) activeOwner = '__all__';
    const shownItems = activeOwner === '__all__' ? enriched : enriched.filter((x) => x.owner === activeOwner);

    const head = document.createElement('div');
    head.className = 'stbs-row stbs-wb-avlib-head';
    head.innerHTML = `
        <div>
            <b style="font-size:13px; color:var(--stbs-ui-title);">本地头像库</b>
            <span class="stbs-muted" style="margin-left:8px;">共 ${items.length} 张 · ${totalKb} KB</span>
        </div>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-sm stbs-al-refresh">刷新</button>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-al-prune" ${unusedCount ? '' : 'disabled'}>清理未引用 (${unusedCount})</button>
        </div>
    `;
    container.appendChild(head);
    head.querySelector('.stbs-al-refresh').onclick = () => { renderAvatarLibraryPanel(container, { notify, activeOwner, onPick }); };
    bindSoftConfirm(head.querySelector('.stbs-al-prune'), async () => {
        const res = await pruneUnusedAvatars(collectUsedAvatarRefs(getSettings()), getSettings().lockedAvatarKeys || []);
        if (notify) notify(`已清理 ${res.removed} 张，释放 ${Math.round(res.freedBytes / 1024)} KB`, 'success');
        renderAvatarLibraryPanel(container, { notify, activeOwner, onPick });
    }, { confirmText: '确认清理？' });

    if (owners.length > 0) {
        const ownerBar = document.createElement('div');
        ownerBar.className = 'stbs-pills stbs-wb-avlib-owners';
        ownerBar.innerHTML = `
            <button type="button" class="stbs-pill ${activeOwner === '__all__' ? 'active' : ''}" data-ow="__all__">全部 (${items.length})</button>
            ${owners.map((ow) => `<button type="button" class="stbs-pill ${activeOwner === ow ? 'active' : ''}" data-ow="${escapeHtml(ow)}">${escapeHtml(ow)} (${ownerCounts.get(ow)})</button>`).join('')}
        `;
        ownerBar.querySelectorAll('[data-ow]').forEach((b) => {
            b.onclick = () => { renderAvatarLibraryPanel(container, { notify, activeOwner: b.dataset.ow, onPick }); };
        });
        container.appendChild(ownerBar);
    }

    const grid = document.createElement('div');
    grid.className = 'stbs-avlib-grid stbs-wb-avlib-grid';
    container.appendChild(grid);
    if (!shownItems.length) {
        grid.innerHTML = '<div class="stbs-muted" style="padding:20px 4px;">暂无头像</div>';
        return;
    }
    shownItems.forEach((it) => {
        const used = usedSet.has(it.ref);
        const locked = isKeyLocked(it.key);
        const cell = document.createElement('div');
        cell.className = 'stbs-avlib-item';
        cell.innerHTML = `
            <div class="stbs-avlib-thumb" title="点击查看 256×256 原图">
                <span class="stbs-avlib-badge">${locked ? '锁' : (used ? '在用' : '闲置')}</span>
            </div>
            <div style="display:flex; gap:4px; flex-wrap:wrap;">
                ${onPick ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-al-pick" style="flex:1;">选用</button>' : ''}
                <button type="button" class="stbs-btn stbs-btn-sm stbs-al-lock">${locked ? '解锁' : '锁定'}</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-al-dl">下载</button>
            </div>
        `;
        const thumb = cell.querySelector('.stbs-avlib-thumb');
        const applyUrl = (u) => { if (u) thumb.style.backgroundImage = `url("${u.replace(/"/g, '\\"')}")`; };
        const cached = resolveIdbAvatarUrl(it.ref, applyUrl);
        if (cached) applyUrl(cached);
        thumb.onclick = () => openAvatarLightbox({ ref: it.ref, title: it.key, notify, onLockChanged: () => renderAvatarLibraryPanel(container, { notify, activeOwner, onPick }) });
        cell.querySelector('.stbs-al-lock').onclick = () => { toggleKeyLock(it.key); renderAvatarLibraryPanel(container, { notify, activeOwner, onPick }); };
        cell.querySelector('.stbs-al-dl').onclick = () => downloadAvatarByRef(it.ref, it.key);
        const pickBtn = cell.querySelector('.stbs-al-pick');
        if (pickBtn) pickBtn.onclick = () => { if (onPick) onPick(it.ref); };
        grid.appendChild(cell);
    });
}
