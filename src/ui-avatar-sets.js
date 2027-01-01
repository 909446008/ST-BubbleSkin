/**
 * ST-BubbleSkin · 套系页与套系编辑器（独立主标签，不挂在角色下）
 */

import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { getSettings } from './settings.js';
import { getMoodBuckets } from './palettes.js';
import { getProfilesList } from './profiles.js';
import { normalizeName } from './utils.js';
import { getOverlayRoot } from './overlay-root.js';
import { resolveIdbAvatarUrl, isIdbRef } from './avatar-store.js';
import { openAvatarLibraryDialog } from './ui-avatar-lightbox.js';
import { enqueueAvatarTasks } from './avatar-queue.js';
import { attachDropTarget } from './ui-wb-dnd.js';
import { QL_EYE_HTML } from './ui-wb-quicklook.js';
import { slotLabel } from './avatar-ref-ops.js';
import {
    PRESET_STYLE_TAGS,
    listAvatarSets,
    listAvatarSetsFor,
    getAvatarSet,
    saveAsAvatarSet,
    renameAvatarSet,
    updateAvatarSetTags,
    duplicateAvatarSet,
    deleteAvatarSet,
    setAvatarSetEntry,
    applyAvatarSet,
    getActiveAvatarSetIds,
    getActiveAvatarSetUserCount,
    getActiveAvatarSetIdFor,
    detachAvatarSetFor,
    getAvatarSetCoverage,
    getAvatarSetCoverRef,
    exportAvatarSetBundle,
    importAvatarSetBundle,
} from './avatar-sets.js';

let filterScope = 'all';
let filterStyle = '';
let keyword = '';
let focusName = '';
let editingId = '';
let editingExpanded = new Set();

export function openAvatarSetsTab({ focus = '' } = {}) {
    if (focus) { focusName = focus; filterScope = 'all'; }
    return { main: 'sets', sub: 'list' };
}

export function setAvatarSetsFocus(name = '') {
    focusName = String(name || '');
}

function setCoverThumb(el, ref) {
    if (!ref) { el.textContent = '套'; return; }
    const apply = (u) => { if (u) { el.style.backgroundImage = `url("${String(u).replace(/"/g, '\\"')}")`; el.textContent = ''; } };
    if (isIdbRef(ref)) { const c = resolveIdbAvatarUrl(ref, apply); if (c) apply(c); }
    else apply(ref);
}

function downloadJson(filename, obj) {
    const blob = new Blob([JSON.stringify(obj)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

let openNamePop = null;

export function openNameDialog({ anchor = null, title = '保存套系', defaultName = '', tags = [], allowScope = true, scope = 'card', onSubmit }) {
    if (anchor && openNamePop && openNamePop.anchor === anchor) { try { openNamePop.close(); } catch { /* ignore */ } return null; }
    const dialog = document.createElement('div');
    dialog.className = 'stbs-avset-dlg';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', escapeHtml(title));
    dialog.innerHTML = `
        <div class="stbs-avset-dlg-title"><span>${escapeHtml(title)}</span><button type="button" class="stbs-avset-dlg-x" aria-label="关闭">×</button></div>
        <input class="stbs-input stbs-avset-dlg-name" placeholder="套系名称" maxlength="24" value="${escapeHtml(defaultName)}" />
        <div class="stbs-avset-tagrow"></div>
        <div class="stbs-avset-dlg-row">
            <input class="stbs-input stbs-avset-tagnew" placeholder="自定义风格，回车添加" maxlength="8" />
        </div>
        ${allowScope ? `<div class="stbs-seg-groove stbs-avset-scope" style="margin-top:8px;">
            <button type="button" data-sc="card" class="${scope !== 'global' ? 'active' : ''}">本卡</button>
            <button type="button" data-sc="global" class="${scope === 'global' ? 'active' : ''}">全局</button>
        </div>` : ''}
        <div class="stbs-avset-dlg-actions">
            <button type="button" class="stbs-btn stbs-btn-sm stbs-avset-cancel">取消</button>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-avset-ok">保存</button>
        </div>
    `;
    let root;
    let pop = null;
    if (anchor && anchor.getBoundingClientRect) {
        pop = document.createElement('div');
        pop.className = 'stbs-avset-dlg-pop';
        pop.appendChild(dialog);
        root = pop;
    } else {
        root = document.createElement('div');
        root.className = 'stbs-avset-dlg-mask';
        root.appendChild(dialog);
    }
    getOverlayRoot().appendChild(root);
    const place = () => {
        if (!pop || !anchor?.getBoundingClientRect) return;
        const r = anchor.getBoundingClientRect();
        const w = 320;
        const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
        const ph = pop.getBoundingClientRect().height || 300;
        let top = r.bottom + 6;
        if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;
    };
    if (pop) { pop.style.visibility = 'hidden'; place(); pop.style.visibility = 'visible'; }
    const chosen = new Set(tags);
    const row = dialog.querySelector('.stbs-avset-tagrow');
    const paint = () => {
        row.innerHTML = [...PRESET_STYLE_TAGS, ...Array.from(chosen).filter((t) => !PRESET_STYLE_TAGS.includes(t))]
            .map((t) => `<button type="button" class="stbs-avset-tag ${chosen.has(t) ? 'on' : ''}" data-t="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('');
    };
    paint();
    row.onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; const t = b.dataset.t; if (chosen.has(t)) chosen.delete(t); else if (chosen.size < 6) chosen.add(t); paint(); };
    const tagNew = dialog.querySelector('.stbs-avset-tagnew');
    tagNew.onkeydown = (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const t = tagNew.value.trim();
        if (t && !chosen.has(t) && chosen.size < 6) { chosen.add(t); tagNew.value = ''; paint(); }
    };
    let curScope = scope;
    dialog.querySelectorAll('.stbs-avset-scope button').forEach((b) => { b.onclick = () => { curScope = b.dataset.sc; dialog.querySelectorAll('.stbs-avset-scope button').forEach((x) => x.classList.toggle('active', x === b)); }; });
    const onEsc = (e) => { if (!shouldIgnoreEscClose(e)) close(); };
    const onDown = (e) => {
        if (root.contains(e.target)) return;
        if (anchor && anchor.contains && anchor.contains(e.target)) return;
        close();
    };
    const close = () => {
        root.remove();
        document.removeEventListener('keydown', onEsc);
        if (pop) document.removeEventListener('pointerdown', onDown, true);
        if (openNamePop && openNamePop.root === root) openNamePop = null;
    };
    if (openNamePop) { try { openNamePop.close(); } catch { /* ignore */ } }
    openNamePop = { anchor, root, close };
    document.addEventListener('keydown', onEsc);
    if (pop) setTimeout(() => { document.addEventListener('pointerdown', onDown, true); }, 0);
    else root.onclick = (e) => { if (e.target === root) close(); };
    root.querySelector('.stbs-avset-cancel').onclick = close;
    root.querySelector('.stbs-avset-dlg-x').onclick = close;
    const nameInp = dialog.querySelector('.stbs-avset-dlg-name');
    dialog.querySelector('.stbs-avset-ok').onclick = () => {
        const ok = onSubmit({ name: nameInp.value.trim(), tags: Array.from(chosen), scope: curScope });
        if (ok !== false) close();
    };
    nameInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); dialog.querySelector('.stbs-avset-ok').click(); } };
    setTimeout(() => nameInp.focus(), 30);
    return { close };
}

export function renderAvatarSetsSub(body, { notify, onRerenderAll, renderModalContent, mode }) {
    body.innerHTML = '';
    if (editingId) { renderEditor(body, { notify, onRerenderAll, renderModalContent }); return; }

    const activeIds = getActiveAvatarSetIds();
    const sets = listAvatarSets({ scope: filterScope, style: filterStyle, keyword });
    const allTags = Array.from(new Set([...PRESET_STYLE_TAGS, ...getSettings().avatarSets?.flatMap((s) => s.tags || []) || []]));
    const card = document.createElement('div');
    card.className = 'stbs-card stbs-avset-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>头像套系</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-as-import">导入</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-as-save">存为套系</button>
            </div>
        </div>
        <div class="stbs-avset-toolbar">
            <div class="stbs-pills">
                ${[['all', '全部'], ['card', '本卡'], ['global', '全局']].map(([k, lb]) => `<button type="button" class="stbs-pill ${filterScope === k ? 'active' : ''}" data-scope="${k}">${lb}</button>`).join('')}
            </div>
            <select class="stbs-select" id="stbs-as-style" style="width:120px;">
                <option value="">全部风格</option>
                ${allTags.map((t) => `<option value="${escapeHtml(t)}" ${filterStyle === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
            </select>
            <input class="stbs-input" id="stbs-as-search" placeholder="搜索" value="${escapeHtml(keyword)}" style="flex:1; min-width:100px;" />
        </div>
        ${focusName ? `<div class="stbs-avset-focusbar"><span>只看 <b>${escapeHtml(focusName)}</b></span><button type="button" id="stbs-as-clearfocus" title="清除">×</button></div>` : ''}
        <div class="stbs-avset-grid" id="stbs-as-grid"></div>
        <div class="stbs-avset-empty" id="stbs-as-empty" style="display:none;">
            <div>还没有套系</div>
            <div class="stbs-muted">保存当前头像，一键换画风</div>
        </div>
        <div class="stbs-avset-onlinebar"><button type="button" class="stbs-btn stbs-btn-sm" id="stbs-as-online" style="display:none;">在线套系</button><span class="stbs-muted" id="stbs-as-online-status"></span></div>
        <div id="stbs-as-online-slot"></div>
    `;
    body.appendChild(card);

    const grid = card.querySelector('#stbs-as-grid');
    const visible = focusName
        ? sets.filter((s) => (s.entries || []).some((e) => normalizeName(e.name) === normalizeName(focusName)))
        : sets;
    visible.forEach((set) => {
        const cov = getAvatarSetCoverage(set);
        const isActive = activeIds.has(set.id);
        const activeCount = getActiveAvatarSetUserCount(set.id);
        const missing = cov.missingChars.length;
        const el = document.createElement('div');
        el.className = `stbs-avset-item ${isActive ? 'is-active' : ''}`;
        el.innerHTML = `
            <div class="stbs-avset-cover" data-ql="image" tabindex="0" role="img" aria-label="快速查看套系封面"><span class="stbs-avset-cover-eye">${QL_EYE_HTML}</span></div>
            <div class="stbs-avset-info">
                <div class="stbs-avset-name" title="${escapeHtml(set.name)}">${escapeHtml(set.name)}</div>
                <div class="stbs-avset-meta">${cov.charCount} 角色 · ${cov.slotCount} 槽位${activeCount ? ` · ${activeCount} 个角色在用` : ''}${missing ? ` · <span class="stbs-avset-miss">缺 ${missing} 角色</span>` : ''}</div>
                <div class="stbs-avset-tags">${(set.tags || []).map((t) => `<span>${escapeHtml(t)}</span>`).join('')}${set.scope === 'global' ? '<span class="is-scope">全局</span>' : ''}${set.source === 'imported' ? '<span class="is-scope">导入</span>' : ''}</div>
            </div>
            <div class="stbs-avset-actions">
                <button type="button" class="stbs-btn stbs-btn-sm ${isActive ? '' : 'stbs-btn-primary'} stbs-as-use">${isActive ? '使用中' : '使用'}</button>
                <button type="button" class="stbs-avset-more" title="更多操作">⋯</button>
            </div>
        `;
        const coverRef = getAvatarSetCoverRef(set);
        const coverEl = el.querySelector('.stbs-avset-cover');
        coverEl.dataset.qlRef = coverRef || '';
        coverEl.dataset.qlTitle = `套系封面 · ${set.name}`;
        if (coverRef) setCoverThumb(coverEl, coverRef);
        attachDropTarget(coverEl, (ref) => {
            const entries = set.entries || [];
            const target = entries.find((e) => e.slotId === '__main__' && e.ref) || entries.find((e) => e.ref) || entries[0];
            if (!target) { notify('套系里还没有角色条目，先把角色加入套系', 'warning'); return; }
            setAvatarSetEntry(set.id, target.name, target.slotId, ref);
            notify(`已替换套系封面（${target.name} · ${slotLabel(target.slotId)}）`, 'success');
            onRerenderAll();
            renderModalContent();
        });
        el.querySelector('.stbs-as-use').onclick = () => {
            const r = applyAvatarSet(set.id);
            onRerenderAll();
            notify(r.skipped.length ? `已切换，${r.skipped.length} 个角色不在套系中，保留原头像` : '已切换套系', r.skipped.length ? 'warning' : 'success');
            renderModalContent();
        };
        el.querySelector('.stbs-avset-more').onclick = (e) => {
            e.stopPropagation();
            openItemMenu(e.currentTarget, set, { notify, onRerenderAll, renderModalContent });
        };
        el.querySelector('.stbs-avset-cover').onclick = () => { editingId = set.id; editingExpanded = new Set(); renderModalContent(); };
        el.querySelector('.stbs-avset-name').onclick = () => { editingId = set.id; editingExpanded = new Set(); renderModalContent(); };
        grid.appendChild(el);
    });
    card.querySelector('#stbs-as-empty').style.display = visible.length ? 'none' : 'flex';

    card.querySelectorAll('[data-scope]').forEach((b) => { b.onclick = () => { filterScope = b.dataset.scope; renderModalContent(); }; });
    card.querySelector('#stbs-as-style').onchange = (e) => { filterStyle = e.target.value; renderModalContent(); };
    const search = card.querySelector('#stbs-as-search');
    search.oninput = () => { keyword = search.value; clearTimeout(search._t); search._t = setTimeout(() => renderModalContent(), 250); };
    const cf = card.querySelector('#stbs-as-clearfocus');
    if (cf) cf.onclick = () => { focusName = ''; renderModalContent(); };

    card.querySelector('#stbs-as-save').onclick = () => {
        const d = new Date();
        openNameDialog({
            anchor: card.querySelector('#stbs-as-save'),
            title: '存为套系',
            defaultName: `套系 · ${d.getMonth() + 1}-${d.getDate()}`,
            onSubmit: ({ name, tags, scope }) => {
                try {
                    const set = saveAsAvatarSet({ name, tags, scope });
                    notify(`已保存「${set.name}」，${set.entries.length} 张`, 'success');
                    renderModalContent();
                } catch (err) { notify(err.message, 'error'); return false; }
            },
        });
    };
    card.querySelector('#stbs-as-import').onclick = () => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.json,application/json';
        inp.onchange = async () => {
            const f = inp.files?.[0];
            if (!f) return;
            try {
                const set = await importAvatarSetBundle(JSON.parse(await f.text()), { scope: 'global' });
                notify(`已导入「${set.name}」`, 'success');
                renderModalContent();
            } catch (err) { notify(`导入失败：${err.message}`, 'error'); }
        };
        inp.click();
    };

    const onlineSlot = card.querySelector('#stbs-as-online-slot');
    card.querySelector('#stbs-as-online').onclick = async () => {
        if (onlineSlot.innerHTML) { onlineSlot.innerHTML = ''; return; }
        const mod = await import('./ui-avatar-sets-online.js');
        mod.renderOnlineSets(onlineSlot, { notify, onImported: () => renderModalContent() });
    };
}

function openItemMenu(anchor, set, deps) {
    document.getElementById('stbs-avset-menu')?.remove();
    const menu = document.createElement('div');
    menu.id = 'stbs-avset-menu';
    menu.className = 'stbs-inject-menu';
    menu.innerHTML = `
        <button type="button" data-act="rename"><b>重命名</b></button>
        <button type="button" data-act="edit"><b>编辑</b></button>
        <button type="button" data-act="dup"><b>复制</b></button>
        <button type="button" data-act="export"><b>导出</b></button>
        <button type="button" data-act="del" class="is-danger"><b>删除</b></button>
    `;
    const r = anchor.getBoundingClientRect();
    menu.style.top = `${Math.min(window.innerHeight - 200, r.bottom + 4)}px`;
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - 180, r.right - 170))}px`;
    getOverlayRoot().appendChild(menu);
    const close = (ev) => { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('pointerdown', close, true); } };
    document.addEventListener('pointerdown', close, true);
    menu.onclick = async (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        menu.remove();
        if (act === 'rename') {
            openNameDialog({ anchor: menu, title: '重命名', defaultName: set.name, tags: set.tags, allowScope: false, onSubmit: ({ name, tags }) => { renameAvatarSet(set.id, name); updateAvatarSetTags(set.id, tags); deps.renderModalContent(); } });
        } else if (act === 'edit') {
            editingId = set.id; editingExpanded = new Set(); deps.renderModalContent();
        } else if (act === 'dup') {
            duplicateAvatarSet(set.id);
            deps.notify('已复制', 'success');
            deps.renderModalContent();
        } else if (act === 'export') {
            try {
                const bundle = await exportAvatarSetBundle(set.id);
                downloadJson(`${set.name}.avatarset.json`, bundle);
                const skipped = (bundle.skippedRemote || 0) + (bundle.missingLocal || 0);
                deps.notify(skipped ? `已导出，${skipped} 张未打包` : '已导出', skipped ? 'warning' : 'success');
            } catch (err) { deps.notify(`导出失败：${err.message}`, 'error'); }
        } else if (act === 'del') {
            deleteAvatarSet(set.id);
            deps.notify('已删除套系');
            deps.renderModalContent();
        }
    };
}

/* ======================= 编辑器 ======================= */

function renderEditor(body, { notify, onRerenderAll, renderModalContent }) {
    const set = getAvatarSet(editingId);
    if (!set) { editingId = ''; renderModalContent(); return; }
    const buckets = getMoodBuckets();
    const slotDefs = [{ id: '__main__', name: '主头像' }, ...buckets.map((b) => ({ id: b.id, name: b.name }))];
    const byName = new Map();
    for (const e of set.entries || []) {
        if (!byName.has(e.name)) byName.set(e.name, []);
        byName.get(e.name).push(e);
    }
    const profiles = getProfilesList('character').filter((p) => p && p.enabled !== false);
    const inSet = new Set(Array.from(byName.keys()).map((n) => normalizeName(n)));
    const addable = profiles.filter((p) => !inSet.has(normalizeName(p.name)));

    const card = document.createElement('div');
    card.className = 'stbs-card stbs-avset-card stbs-avset-editor';
    card.innerHTML = `
        <div class="stbs-avset-edhead">
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ae-back">← 套系</button>
            <b>${escapeHtml(set.name)}</b>
            <div style="display:flex; gap:6px;">
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ae-tags">风格</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ae-done">完成</button>
            </div>
        </div>
        <div class="stbs-avset-tagrow" id="stbs-ae-tagrow">${(set.tags || []).map((t) => `<span class="stbs-avset-tag on">${escapeHtml(t)}</span>`).join('')}</div>
        <div id="stbs-ae-list" style="display:flex; flex-direction:column; gap:10px;"></div>
        <div class="stbs-avset-addrow">
            <select class="stbs-select" id="stbs-ae-addsel" ${addable.length ? '' : 'disabled'}>
                <option value="">${addable.length ? '添加角色到套系…' : '所有角色都已在套系中'}</option>
                ${addable.map((p) => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`).join('')}
            </select>
        </div>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-ae-back').onclick = () => { editingId = ''; renderModalContent(); };
    card.querySelector('#stbs-ae-done').onclick = () => { editingId = ''; onRerenderAll(); renderModalContent(); };
    card.querySelector('#stbs-ae-tags').onclick = () => {
        openNameDialog({ anchor: card.querySelector('#stbs-ae-tags'), title: '风格', defaultName: set.name, tags: set.tags, allowScope: false, onSubmit: ({ name, tags }) => { renameAvatarSet(set.id, name); updateAvatarSetTags(set.id, tags); renderModalContent(); } });
    };
    card.querySelector('#stbs-ae-addsel').onchange = (e) => {
        const nm = e.target.value;
        if (!nm) return;
        const p = profiles.find((x) => x.name === nm);
        if (p) {
            const bucketsNow = getMoodBuckets();
            const entries = [];
            if (p.avatarUrl) entries.push({ name: p.name, slotId: '__main__', ref: p.avatarUrl });
            for (const b of bucketsNow) if (p.moodAvatars?.[b.id]) entries.push({ name: p.name, slotId: b.id, ref: p.moodAvatars[b.id] });
            for (const en of entries) setAvatarSetEntry(set.id, en.name, en.slotId, en.ref);
            editingExpanded.add(normalizeName(nm));
        }
        renderModalContent();
    };

    const list = card.querySelector('#stbs-ae-list');
    for (const [name, entries] of byName) {
        const nkey = normalizeName(name);
        const isExp = editingExpanded.has(nkey) || byName.size === 1;
        const refs = new Map(entries.map((e) => [e.slotId, e.ref]));
        const missing = slotDefs.filter((sd) => !refs.has(sd.id)).length;
        const block = document.createElement('div');
        block.className = 'stbs-avset-char';
        block.innerHTML = `
            <div class="stbs-avset-charhead">
                <span class="stbs-avset-chev">${isExp ? '▾' : '▸'}</span>
                <b>${escapeHtml(name)}</b>
                <span class="stbs-muted">${slotDefs.length - missing} / ${slotDefs.length} 槽位</span>
                <div style="flex:1;"></div>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-ae-auto" title="清除该角色来自套系的头像，回到自动外观">恢复自动</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-ae-redo">重新生成</button>
                ${missing ? `<button type="button" class="stbs-btn stbs-btn-sm stbs-ae-fill">补齐槽位</button>` : ''}
            </div>
            <div class="stbs-avset-slots" style="display:${isExp ? 'flex' : 'none'};"></div>
        `;
        block.querySelector('.stbs-avset-charhead').onclick = (e) => {
            if (e.target.closest('button')) return;
            if (editingExpanded.has(nkey)) editingExpanded.delete(nkey); else editingExpanded.add(nkey);
            renderModalContent();
        };
        const slotsEl = block.querySelector('.stbs-avset-slots');
        for (const sd of slotDefs) {
            const ref = refs.get(sd.id) || '';
            const cell = document.createElement('div');
            cell.className = `stbs-avset-slot ${ref ? '' : 'is-empty'}`;
            cell.dataset.setId = set.id;
            cell.dataset.entryName = name;
            cell.dataset.slot = sd.id;
            cell.innerHTML = `
                <div class="stbs-avset-slot-thumb">${ref ? '' : '<span>+</span>'}</div>
                <span class="stbs-avset-slot-label">${escapeHtml(sd.name)}</span>
                ${ref ? '<button type="button" class="stbs-avset-slot-del" title="移除">×</button>' : ''}
            `;
            if (ref) setCoverThumb(cell.querySelector('.stbs-avset-slot-thumb'), ref);
            attachDropTarget(cell, (dref) => {
                setAvatarSetEntry(set.id, name, sd.id, dref);
                notify(`已拖入替换：${name} · ${sd.name}`, 'success');
                onRerenderAll();
                renderModalContent();
            });
            cell.onclick = (e) => {
                if (e.target.closest('.stbs-avset-slot-del')) return;
                openSlotActions(cell, { set, name, slotId: sd.id, slotName: sd.name, ref, notify, onRerenderAll, renderModalContent });
            };
            const del = cell.querySelector('.stbs-avset-slot-del');
            if (del) del.onclick = (e) => { e.stopPropagation(); setAvatarSetEntry(set.id, name, sd.id, ''); renderModalContent(); };
            slotsEl.appendChild(cell);
        }
        const prof = profiles.find((p) => normalizeName(p.name) === nkey);
        const enqueueSlots = (slotIds) => {
            if (!prof) { notify('当前卡里没有这个角色，无法生成', 'warning'); return; }
            const pid = (getSettings().imageProfiles || [])[0]?.id || '';
            enqueueAvatarTasks(slotIds.map((sid) => ({
                avatarSetId: set.id,
                targetKind: 'character', targetProfileId: prof.id || '', targetNorm: nkey, targetName: prof.name,
                slotId: sid, slotLabel: slotDefs.find((x) => x.id === sid)?.name || sid,
                autoPlace: true, alsoSetMain: sid === '__main__', profileId: pid, prompt: '', aiWriteIfEmpty: true,
                moodName: slotDefs.find((x) => x.id === sid)?.name || '平静自然',
            })));
            notify(`已加入生图队列（${slotIds.length} 张），完成后自动同步到套系`);
        };
        block.querySelector('.stbs-ae-redo').onclick = (e) => { e.stopPropagation(); enqueueSlots(slotDefs.map((s) => s.id)); };
        block.querySelector('.stbs-ae-auto').onclick = (e) => { e.stopPropagation(); detachAvatarSetFor(name); notify('已恢复自动外观'); renderModalContent(); };
        const fillBtn = block.querySelector('.stbs-ae-fill');
        if (fillBtn) fillBtn.onclick = (e) => { e.stopPropagation(); enqueueSlots(slotDefs.filter((s) => !refs.has(s.id)).map((s) => s.id)); };
        list.appendChild(block);
    }
}

function openSlotActions(anchor, { set, name, slotId, slotName, ref, notify, onRerenderAll, renderModalContent }) {
    document.getElementById('stbs-avset-menu')?.remove();
    const menu = document.createElement('div');
    menu.id = 'stbs-avset-menu';
    menu.className = 'stbs-inject-menu';
    menu.innerHTML = `
        <button type="button" data-act="pick"><b>从头像库选择</b><span>替换为已有图片</span></button>
        <button type="button" data-act="gen"><b>重新生成</b><span>加入生图队列</span></button>
        ${ref ? '<button type="button" data-act="rm" class="is-danger"><b>移除</b></button>' : ''}
    `;
    const r = anchor.getBoundingClientRect();
    menu.style.top = `${Math.min(window.innerHeight - 170, r.bottom + 4)}px`;
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - 230, r.left))}px`;
    getOverlayRoot().appendChild(menu);
    const close = (ev) => { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('pointerdown', close, true); } };
    document.addEventListener('pointerdown', close, true);
    menu.onclick = (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        menu.remove();
        if (act === 'pick') {
            openAvatarLibraryDialog({ notify, onPick: (picked) => { setAvatarSetEntry(set.id, name, slotId, picked); renderModalContent(); } });
        } else if (act === 'gen') {
            const prof = getProfilesList('character').find((p) => normalizeName(p.name) === normalizeName(name));
            if (!prof) { notify('当前卡里没有这个角色，无法生成', 'warning'); return; }
            enqueueAvatarTasks([{
                avatarSetId: set.id,
                targetKind: 'character', targetProfileId: prof.id || '', targetNorm: normalizeName(name), targetName: prof.name,
                slotId, slotLabel: slotName, autoPlace: true, alsoSetMain: slotId === '__main__',
                profileId: (getSettings().imageProfiles || [])[0]?.id || '', prompt: '', aiWriteIfEmpty: true, moodName: slotName,
            }]);
            notify('已加入生图队列');
        } else if (act === 'rm') {
            setAvatarSetEntry(set.id, name, slotId, '');
            renderModalContent();
        }
    };
}

/* ======================= 正文快捷浮层（供 ui-quick-pop 调用） ======================= */

export function renderQuickSetList(container, { norm, displayName, kind = 'character', notify, onRerenderAll, onOpenSetsTab }) {
    const target = norm || displayName;
    const sets = listAvatarSetsFor(target);
    const active = getActiveAvatarSetIdFor(target);
    container.innerHTML = `
        <div class="stbs-qs-head">头像套系</div>
        ${sets.length ? sets.map((s) => `
            <button type="button" class="stbs-qs-item ${s.id === active ? 'is-active' : ''}" data-sid="${escapeHtml(s.id)}">
                <span class="stbs-qs-cover"></span>
                <span class="stbs-qs-name">${escapeHtml(s.name)}</span>
                ${s.id === active ? '<span class="stbs-qs-cur">使用中</span>' : ''}
            </button>`).join('') : '<div class="stbs-muted" style="padding:6px 2px; font-size:12px;">这个角色还没有套系</div>'}
        <div class="stbs-qs-foot">
            ${active ? '<button type="button" class="stbs-qs-act" data-act="detach">恢复自动</button>' : ''}
            <button type="button" class="stbs-qs-act" data-act="save">存为套系</button>
            <button type="button" class="stbs-qs-act" data-act="manage">管理套系</button>
        </div>
    `;
    const refresh = () => renderQuickSetList(container, { norm, displayName, kind, notify, onRerenderAll, onOpenSetsTab });
    container.querySelectorAll('.stbs-qs-item').forEach((el) => {
        const s = sets.find((x) => x.id === el.dataset.sid);
        if (!s) return;
        setCoverThumb(el.querySelector('.stbs-qs-cover'), getAvatarSetCoverRef(s));
        el.onclick = (ev) => {
            // 阻止冒泡：重绘后原按钮脱离 DOM，全局 click 监听会误判为外部点击而关闭浮层
            ev.stopPropagation();
            const r = applyAvatarSet(s.id, { onlyName: target, onlyKind: kind });
            onRerenderAll();
            notify(r.applied ? `已切换到「${s.name}」` : '这套里没有这个角色', r.applied ? 'success' : 'warning');
            refresh();
        };
    });
    container.querySelector('[data-act="save"]').onclick = (ev) => {
        ev.stopPropagation();
        openNameDialog({
            anchor: container.querySelector('[data-act="save"]'),
            title: '存为套系',
            defaultName: `${displayName} · 套系`,
            onSubmit: ({ name, tags, scope }) => {
                try {
                    const set = saveAsAvatarSet({ name, tags, scope, names: [target] });
                    notify(`已保存「${set.name}」`, 'success');
                    refresh();
                } catch (err) { notify(err.message, 'error'); return false; }
            },
        });
    };
    const detachBtn = container.querySelector('[data-act="detach"]');
    if (detachBtn) detachBtn.onclick = (ev) => { ev.stopPropagation(); detachAvatarSetFor(target); onRerenderAll(); notify('已恢复自动外观'); refresh(); };
    container.querySelector('[data-act="manage"]').onclick = (ev) => { ev.stopPropagation(); onOpenSetsTab?.(); };
}