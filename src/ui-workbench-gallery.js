/**
 * ST-BubbleSkin · 工作台「图库」App 正式版（P1b）
 * - 左栏导航：全部 / 最近 / 未引用 / 相簿（套系管理唯一主场，复用 ui-avatar-sets.js）
 * - 中间网格：本地头像库（avatar-store 读接口），支持按角色来源筛选与关键词
 * - 右侧检查器：原图预览、大小/来源、引用关系、设为主头像/心情槽、锁定、下载、删除确认
 * - 纯视图层：只读现有 avatar-store / settings，写入仅复用既有存档结构与 saveSettings
 */

import { escapeHtml, normalizeName, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings, DEMO_CHAR_KEY, DEMO_CHAR_NAME, DEMO_CHAR_2_KEY, DEMO_CHAR_2_NAME, createDemoCharacterOverride, createDemoCharacter2Override } from './settings.js';
import { getProfilesList } from './profiles.js';
import { getMoodBuckets } from './palettes.js';
import {
    isIdbRef, idbRefToKey, resolveIdbAvatarUrl, listAllStoredAvatars,
    downloadAvatarByRef, collectUsedAvatarRefs, pruneUnusedAvatars,
    deleteAvatarBlob, inferAvatarOwner,
} from './avatar-store.js';
import { openAvatarLightbox } from './ui-avatar-lightbox.js';
import { renderAvatarSetsSub, openAvatarSetsTab, setAvatarSetsFocus } from './ui-avatar-sets.js';
import { listAvatarSets } from './avatar-sets.js';
import { attachWbSideResizer } from './ui-wb-kit.js';
import { getWorkspace, updateWorkspace } from './workspace-store.js';
import { FF_BREAKPOINTS } from './form-factor.js';

const VIEW_KEY = 'gallery:view';
const ICON_IMAGE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17l5-4.4 4 3.4 3-2.5 4 3.5"/></svg>';
const view = { tab: 'all', owner: '__all__', selectedRef: '', keyword: '' };

function isKeyLocked(key) {
    return Array.isArray(getSettings().lockedAvatarKeys) && getSettings().lockedAvatarKeys.includes(key);
}

function toggleKeyLock(key) {
    const s = getSettings();
    if (!Array.isArray(s.lockedAvatarKeys)) s.lockedAvatarKeys = [];
    const idx = s.lockedAvatarKeys.indexOf(key);
    if (idx >= 0) s.lockedAvatarKeys.splice(idx, 1);
    else s.lockedAvatarKeys.push(key);
    saveSettings();
    return idx < 0;
}

function extractKeyTime(key) {
    const m = String(key || '').match(/_([0-9a-z]{8,10})$/);
    if (!m) return 0;
    const n = parseInt(m[1], 36);
    // 合理区间：2020-01-01 ~ 2100-01-01
    if (n > 1577836800000 && n < 4102444800000) return n;
    return 0;
}

function slotLabel(slotId) {
    if (slotId === '__main__') return '主头像';
    const b = getMoodBuckets().find((x) => x.id === slotId);
    return b ? b.name : slotId;
}

/**
 * 计算某个头像引用当前被哪些位置使用（只读检查器用）。
 */
function collectRefUsage(ref) {
    const s = getSettings();
    const out = [];
    const push = (who, slot) => out.push({ who, slot });
    const scan = (label, ov) => {
        if (!ov || typeof ov !== 'object') return;
        if (ov.avatarUrl === ref) push(label, '主头像');
        for (const [slotId, u] of Object.entries(ov.moodAvatars || {})) {
            if (u === ref) push(label, slotLabel(slotId));
        }
    };
    scan(`${s.demoProfile?.displayName || DEMO_CHAR_NAME}（演示）`, s.demoProfile);
    scan(`${s.demoProfile2?.displayName || DEMO_CHAR_2_NAME}（演示）`, s.demoProfile2);
    for (const p of getProfilesList('character')) {
        if (p && p.enabled !== false) scan(p.name, p);
    }
    for (const p of getProfilesList('user')) {
        if (p && p.enabled !== false) scan(p.name, p);
    }
    for (const [k, ov] of Object.entries(s.characterOverrides || {})) {
        if (!k || k === '__stbs_demo__' || k === '__stbs_demo2__') continue;
        scan(`${ov?.displayName || k}（旧覆盖）`, ov);
    }
    const buckets = getMoodBuckets();
    for (const [id, u] of Object.entries(s.moodBucketIcons || {})) {
        if (u === ref) push('心情色标图标', buckets.find((b) => b.id === id)?.name || id);
    }
    for (const [w, u] of Object.entries(s.moodWordIcons || {})) {
        if (u === ref) push('心情词图标', w);
    }
    for (const set of (s.avatarSets || [])) {
        for (const e of (set.entries || [])) {
            if (e && e.ref === ref) push(`套系「${set.name}」`, `${e.name} · ${slotLabel(e.slotId)}`);
        }
    }
    for (const [nm, snap] of Object.entries(s.avatarSetMeta?.restoreByName || {})) {
        for (const [slotId, slot] of Object.entries(snap?.slots || {})) {
            if (slot && (slot.original === ref || slot.ref === ref)) push(`套系恢复快照 · ${nm}`, slotLabel(slotId));
        }
    }
    return out;
}

/**
 * 把某个头像引用写入指定角色/用户的主头像或心情槽。
 */
function applyRefToSlot(ref, target, slotId) {
    const s = getSettings();
    let t = null;
    if (target === 'demo1') {
        if (!s.demoProfile) s.demoProfile = createDemoCharacterOverride();
        t = s.demoProfile;
    } else if (target === 'demo2') {
        if (!s.demoProfile2) s.demoProfile2 = createDemoCharacter2Override();
        t = s.demoProfile2;
    } else {
        const kind = target.startsWith('user:') ? 'user' : 'character';
        const id = target.slice(target.indexOf(':') + 1);
        t = getProfilesList(kind).find((p) => p && p.id === id) || null;
        if (!t) return null;
    }
    if (slotId === '__main__') {
        t.avatarUrl = ref;
    } else {
        if (!t.moodAvatars || typeof t.moodAvatars !== 'object') t.moodAvatars = {};
        t.moodAvatars[slotId] = ref;
    }
    saveSettings();
    const label = target === 'demo1'
        ? (s.demoProfile?.displayName || DEMO_CHAR_NAME)
        : (target === 'demo2' ? (s.demoProfile2?.displayName || DEMO_CHAR_2_NAME) : (t.name || ''));
    return { label, slot: slotLabel(slotId) };
}

function buildTargetOptions() {
    const s = getSettings();
    const opts = [];
    const d1 = s.demoProfile?.displayName || DEMO_CHAR_NAME;
    const d2 = s.demoProfile2?.displayName || DEMO_CHAR_2_NAME;
    opts.push(`<optgroup label="演示角色"><option value="demo1">${escapeHtml(d1)}（演示）</option><option value="demo2">${escapeHtml(d2)}（演示）</option></optgroup>`);
    const chars = getProfilesList('character').filter((p) => p && p.enabled !== false);
    if (chars.length) {
        opts.push(`<optgroup label="角色">${chars.map((p) => `<option value="character:${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}</optgroup>`);
    }
    const users = getProfilesList('user').filter((p) => p && p.enabled !== false);
    if (users.length) {
        opts.push(`<optgroup label="用户映射">${users.map((p) => `<option value="user:${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}</optgroup>`);
    }
    return opts.join('');
}

function buildSlotOptions() {
    const buckets = getMoodBuckets();
    return `<option value="__main__">主头像</option>${buckets.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}`;
}

/**
 * 交给外部（如角色行「管理套系」/ 队列挂件「在相簿中显示」）设置图库初始页签。
 */
export function setGalleryView({ tab = null, focusName = '', owner = null } = {}) {
    if (tab && ['all', 'recent', 'unused', 'album'].includes(tab)) view.tab = tab;
    if (owner) view.owner = owner;
    if (tab === 'album') {
        openAvatarSetsTab({ focus: focusName || '' });
        setAvatarSetsFocus(focusName || '');
    }
    return { ...view };
}

export function getGalleryView() {
    return { ...view };
}

/**
 * 挂载工作台图库 App 内容。
 * deps: { notify, onRerenderAll, renderModalContent, refreshRelated(domains), getMode }
 */
export async function renderWorkbenchGallery(host, deps = {}) {
    if (!host) return;
    const notify = typeof deps.notify === 'function' ? deps.notify : () => {};
    const rerender = typeof deps.renderModalContent === 'function' ? deps.renderModalContent : (() => {});
    const onRerenderAll = typeof deps.onRerenderAll === 'function' ? deps.onRerenderAll : (() => {});
    const mode = typeof deps.getMode === 'function' ? deps.getMode() : 'dark';
    const notifyRelated = () => {
        try { deps.refreshRelated?.(['chars', 'mood']); } catch { /* ignore */ }
    };

    host.innerHTML = '';
    host.classList.add('has-wbg');
    const root = document.createElement('div');
    root.className = 'stbs-wbg';
    root.dataset.tab = view.tab;
    root.innerHTML = `
        <aside class="stbs-wbg-nav" aria-label="图库分区"></aside>
        <section class="stbs-wbg-main">
            <div class="stbs-wbg-toolbar" id="stbs-wbg-toolbar"></div>
            <div class="stbs-wbg-content" id="stbs-wbg-content"></div>
        </section>
        <aside class="stbs-wbg-insp" id="stbs-wbg-insp" aria-label="检查器"></aside>
    `;
    host.appendChild(root);
    const navEl = root.querySelector('.stbs-wbg-nav');
    const toolbarEl = root.querySelector('#stbs-wbg-toolbar');
    const contentEl = root.querySelector('#stbs-wbg-content');
    const inspEl = root.querySelector('#stbs-wbg-insp');
    attachWbSideResizer(root, {
        sideSelector: '.stbs-wbg-nav',
        min: 88,
        max: 260,
        defaultWidth: 100,
        mainMin: 200,
        getWidth: () => {
            const w = Number(getWorkspace() && getWorkspace().galleryNavWidth);
            return Number.isFinite(w) ? w : 100;
        },
        setWidth: (w) => { try { updateWorkspace({ galleryNavWidth: w }); } catch { /* ignore */ } },
        apply: (w) => { navEl.style.flexBasis = w + 'px'; },
    });

    let items = [];
    let usedSet = new Set();
    let loading = true;
    let loadError = '';
    let ownerCounts = new Map();
    let owners = [];

    const isNarrowNow = () => (root.clientWidth || host.clientWidth || 999) < FF_BREAKPOINTS.narrowWindow;
    const syncNarrow = () => {
        root.classList.toggle('is-narrow', isNarrowNow());
        const hasSel = Boolean(view.selectedRef && items.some((x) => x.ref === view.selectedRef));
        root.classList.toggle('has-sel', hasSel);
    };
    if (typeof ResizeObserver !== 'undefined') {
        try {
            let lastNarrow = null;
            let roTimer = 0;
            const ro = new ResizeObserver(() => {
                if (roTimer) return;
                roTimer = setTimeout(() => {
                    roTimer = 0;
                    const n = isNarrowNow();
                    if (n === lastNarrow) return;
                    lastNarrow = n;
                    syncNarrow();
                }, 0);
            });
            ro.observe(root);
            try { host.__stbsGalleryRO?.disconnect?.(); } catch { /* ignore */ }
            host.__stbsGalleryRO = ro;
        } catch { /* ignore */ }
    }

    const enrich = () => {
        const s = getSettings();
        usedSet = collectUsedAvatarRefs(s);
        ownerCounts = new Map();
        items = items.map((it) => {
            const owner = inferAvatarOwner(it, s);
            ownerCounts.set(owner, (ownerCounts.get(owner) || 0) + 1);
            return { ...it, owner };
        });
        owners = Array.from(ownerCounts.keys()).sort((a, b) => (a === '未归类' ? 1 : (b === '未归类' ? -1 : a.localeCompare(b, 'zh-CN'))));
        if (view.owner !== '__all__' && !ownerCounts.has(view.owner)) view.owner = '__all__';
        if (view.selectedRef && !items.some((x) => x.ref === view.selectedRef)) view.selectedRef = '';
    };

    async function loadItems() {
        loading = true;
        loadError = '';
        try {
            items = await listAllStoredAvatars();
        } catch (err) {
            items = [];
            loadError = String(err?.message || '读取失败');
        }
        if (!host.isConnected) return;
        items = items.slice();
        enrich();
        loading = false;
    }

    const unusedCount = () => items.filter((x) => !usedSet.has(x.ref) && !isKeyLocked(x.key)).length;
    const totalKb = () => Math.round(items.reduce((acc, x) => acc + (x.size || 0), 0) / 1024);

    function paintNav() {
        const setCount = (getSettings().avatarSets || []).length;
        const tabs = [
            ['all', '全部', items.length],
            ['recent', '最近', items.length],
            ['unused', '未引用', unusedCount()],
            ['album', '相簿', setCount],
        ];
        navEl.innerHTML = `
            <div class="stbs-wbg-navtitle">图库</div>
            ${tabs.map(([id, label, n]) => `<button type="button" class="stbs-wbg-navbtn ${view.tab === id ? 'is-active' : ''}" data-wbg-tab="${id}">
                <span>${label}</span><b>${n}</b>
            </button>`).join('')}
            <div class="stbs-wbg-navstats">${items.length} 张 · ${totalKb()} KB</div>
        `;
        navEl.querySelectorAll('[data-wbg-tab]').forEach((btn) => {
            btn.onclick = () => {
                const next = btn.dataset.wbgTab;
                view.tab = next;
                root.dataset.tab = next;
                if (next === 'album') {
                    openAvatarSetsTab({ focus: '' });
                    setAvatarSetsFocus('');
                }
                paint();
            };
        });
    }

    function visibleItems() {
        let list = items.slice();
        if (view.tab === 'unused') list = list.filter((x) => !usedSet.has(x.ref) && !isKeyLocked(x.key));
        if (view.tab === 'recent') {
            list = list.slice().sort((a, b) => extractKeyTime(b.key) - extractKeyTime(a.key));
        }
        if (view.owner !== '__all__') list = list.filter((x) => x.owner === view.owner);
        const q = view.keyword.trim().toLowerCase();
        if (q) list = list.filter((x) => `${x.key} ${x.owner}`.toLowerCase().includes(q));
        return list;
    }

    function paintToolbar() {
        if (view.tab === 'album') {
            toolbarEl.style.display = 'none';
            return;
        }
        toolbarEl.style.display = '';
        const showOwners = items.length > 0 && owners.length > 1;
        toolbarEl.innerHTML = `
            <input class="stbs-input stbs-wbg-search" placeholder="搜索文件名或角色" value="${escapeHtml(view.keyword)}" />
            <div class="stbs-wbg-owners">
                ${showOwners ? `<button type="button" class="stbs-pill ${view.owner === '__all__' ? 'active' : ''}" data-wbg-ow="__all__">全部角色</button>${owners.map((ow) => `<button type="button" class="stbs-pill ${view.owner === ow ? 'active' : ''}" data-wbg-ow="${escapeHtml(ow)}">${escapeHtml(ow)}</button>`).join('')}` : ''}
            </div>
            <div class="stbs-wbg-acts">
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-wbg-refresh">刷新</button>
                <button type="button" class="stbs-btn stbs-btn-sm ${unusedCount() ? 'stbs-btn-danger' : ''}" id="stbs-wbg-prune" ${unusedCount() ? '' : 'disabled'}>清理未引用 (${unusedCount()})</button>
            </div>
        `;
        const search = toolbarEl.querySelector('.stbs-wbg-search');
        search.oninput = () => { view.keyword = search.value; paintGrid(); };
        toolbarEl.querySelectorAll('[data-wbg-ow]').forEach((b) => {
            b.onclick = () => { view.owner = b.dataset.wbgOw; paint(); };
        });
        toolbarEl.querySelector('#stbs-wbg-refresh').onclick = async () => {
            await loadItems();
            paint();
        };
        bindSoftConfirm(toolbarEl.querySelector('#stbs-wbg-prune'), async () => {
            const res = await pruneUnusedAvatars(collectUsedAvatarRefs(getSettings()), getSettings().lockedAvatarKeys || []);
            notify(`已清理 ${res.removed} 张，释放 ${Math.round(res.freedBytes / 1024)} KB`, 'success');
            await loadItems();
            paint();
        }, { confirmText: '确认清理？' });
    }

    function bindEmptyActions() {
        contentEl.querySelectorAll('[data-wbg-goto]').forEach((btn) => {
            btn.onclick = () => {
                const next = btn.dataset.wbgGoto;
                view.tab = next;
                root.dataset.tab = next;
                if (next === 'album') {
                    openAvatarSetsTab({ focus: '' });
                    setAvatarSetsFocus('');
                }
                paint();
            };
        });
        contentEl.querySelectorAll('[data-wbg-refresh]').forEach((btn) => {
            btn.onclick = async () => { await loadItems(); if (host.isConnected) paint(); };
        });
        contentEl.querySelectorAll('[data-wbg-clear]').forEach((btn) => {
            btn.onclick = () => { view.keyword = ''; paint(); };
        });
    }

    function paintGrid() {
        const list = visibleItems();
        contentEl.innerHTML = '';
        if (loading) {
            contentEl.innerHTML = '<div class="stbs-wbg-empty"><div class="stbs-wbg-empty-ico">' + ICON_IMAGE + '</div><div class="stbs-wbg-empty-title">正在读取头像库…</div></div>';
            return;
        }
        if (loadError) {
            contentEl.innerHTML = `<div class="stbs-wbg-empty"><div class="stbs-wbg-empty-ico">${ICON_IMAGE}</div><div class="stbs-wbg-empty-title">头像库读取失败</div><div class="stbs-wbg-empty-desc">${escapeHtml(loadError)}</div><div class="stbs-wbg-empty-acts"><button type="button" class="stbs-btn stbs-btn-sm" data-wbg-refresh>重试</button></div></div>`;
            bindEmptyActions();
            return;
        }
        if (!list.length) {
            const q = view.keyword.trim();
            const meta = q && view.tab !== 'album'
                ? { title: '没有匹配的头像', desc: '换个关键词试试，或清空搜索查看全部头像。', goto: 'all' }
                : view.tab === 'unused'
                ? { title: '没有未引用的头像', desc: '当前头像都被角色、套系或心情图标引用着。', goto: null }
                : (view.tab === 'recent'
                    ? { title: '还没有最近记录', desc: '在角色窗或头像工坊里生成一次头像后，最近使用会记录在这里。', goto: items.length ? 'all' : 'album' }
                    : (view.tab === 'album'
                        ? { title: '还没有套系', desc: '在相簿里保存一套角色头像，之后可以一键切换。', goto: null }
                        : { title: '图库还是空的', desc: '在角色窗或头像工坊生成头像、从相册导入或保存套系后，会自动收进这里。', goto: 'album' }));
            const primary = q && view.tab !== 'album'
                ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" data-wbg-clear>清空搜索</button>'
                : view.tab === 'all'
                ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" data-wbg-goto="album">打开相簿</button>'
                : (meta.goto ? `<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" data-wbg-goto="${meta.goto}">${meta.goto === 'all' ? '查看全部头像' : '打开相簿'}</button>` : '');
            contentEl.innerHTML = `<div class="stbs-wbg-empty"><div class="stbs-wbg-empty-ico">${ICON_IMAGE}</div><div class="stbs-wbg-empty-title">${meta.title}</div><div class="stbs-wbg-empty-desc">${meta.desc}</div><div class="stbs-wbg-empty-acts">${primary}<button type="button" class="stbs-btn stbs-btn-sm" data-wbg-refresh>刷新</button></div></div>`;
            bindEmptyActions();
            return;
        }
        const grid = document.createElement('div');
        grid.className = 'stbs-wbg-grid';
        contentEl.appendChild(grid);
        list.forEach((it) => {
            const used = usedSet.has(it.ref);
            const locked = isKeyLocked(it.key);
            const cell = document.createElement('button');
            cell.type = 'button';
            cell.className = `stbs-wbg-cell ${view.selectedRef === it.ref ? 'is-selected' : ''}`;
            cell.dataset.ref = it.ref;
            cell.title = it.key;
            cell.innerHTML = `
                <span class="stbs-wbg-thumb"><span class="stbs-wbg-badge ${locked ? 'is-lock' : (used ? 'is-used' : 'is-idle')}">${locked ? '锁' : (used ? '在用' : '闲置')}</span></span>
                <span class="stbs-wbg-cap">${escapeHtml(it.owner)}</span>
            `;
            const thumb = cell.querySelector('.stbs-wbg-thumb');
            const applyUrl = (u) => { if (u) thumb.style.backgroundImage = `url("${String(u).replace(/"/g, '\\"')}")`; };
            const cached = resolveIdbAvatarUrl(it.ref, applyUrl);
            if (cached) applyUrl(cached);
            cell.onclick = () => {
                view.selectedRef = it.ref;
                contentEl.querySelectorAll('.stbs-wbg-cell.is-selected').forEach((x) => x.classList.remove('is-selected'));
                cell.classList.add('is-selected');
                paintInspector();
            };
            grid.appendChild(cell);
        });
    }

    function paintInspector() {
        if (view.tab === 'album') {
            inspEl.innerHTML = '';
            return;
        }
        inspEl.innerHTML = '';
        const it = items.find((x) => x.ref === view.selectedRef);
        root.classList.toggle('has-sel', Boolean(it));
        if (!it) {
            inspEl.innerHTML = `<div class="stbs-wbg-insp-empty"><div class="stbs-wbg-insp-empty-ico">${ICON_IMAGE}</div><b>未选择头像</b><span>点左侧头像查看引用关系与操作</span></div>`;
            return;
        }
        const locked = isKeyLocked(it.key);
        const refs = collectRefUsage(it.ref);
        inspEl.innerHTML = `
            <div class="stbs-wbg-insp-head">
                <b>检查器</b>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-wbg-insp-close" title="取消选择">×</button>
            </div>
            <div class="stbs-wbg-insp-preview" title="点击查看 256×256 原图"></div>
            <div class="stbs-wbg-insp-meta">
                <div class="stbs-kv-row"><span class="stbs-kv-lb">来源</span><span>${escapeHtml(it.owner)}</span></div>
                <div class="stbs-kv-row"><span class="stbs-kv-lb">大小</span><span>${it.size ? `${Math.max(1, Math.round(it.size / 1024))} KB` : (it.cloudOnly ? '仅云端' : '未知')}</span></div>
                <div class="stbs-kv-row"><span class="stbs-kv-lb">键名</span><span class="stbs-wbg-insp-key" title="${escapeHtml(it.key)}">${escapeHtml(it.key)}</span></div>
                <div class="stbs-kv-row"><span class="stbs-kv-lb">状态</span><span>${locked ? '已锁定保护' : '未锁定'}</span></div>
            </div>
            <div class="stbs-wbg-insp-sec">
                <div class="stbs-wbg-insp-sec-t">引用关系（${refs.length}）</div>
                ${refs.length
        ? `<div class="stbs-wbg-insp-refs">${refs.map((r) => `<div class="stbs-wbg-ref"><span>${escapeHtml(r.who)}</span><em>${escapeHtml(r.slot)}</em></div>`).join('')}</div>`
        : '<div class="stbs-muted" style="font-size:12px;">暂未被任何角色、套系或图标引用</div>'}
            </div>
            <div class="stbs-wbg-insp-sec">
                <div class="stbs-wbg-insp-sec-t">设为主头像 / 心情槽</div>
                <div class="stbs-wbg-insp-apply">
                    <select class="stbs-select" id="stbs-wbg-target">${buildTargetOptions()}</select>
                    <select class="stbs-select" id="stbs-wbg-slot">${buildSlotOptions()}</select>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-wbg-apply">应用</button>
                </div>
            </div>
            <div class="stbs-wbg-insp-sec stbs-wbg-insp-acts">
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-wbg-lock">${locked ? '解锁' : '锁定保护'}</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-wbg-dl">下载</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger" id="stbs-wbg-del">删除</button>
            </div>
        `;
        const preview = inspEl.querySelector('.stbs-wbg-insp-preview');
        preview.onclick = () => openAvatarLightbox({ ref: it.ref, title: it.key, notify, onLockChanged: () => { paintNav(); paintGrid(); } });
        const applyUrl = (u) => { if (u) preview.style.backgroundImage = `url("${String(u).replace(/"/g, '\\"')}")`; };
        const cached = resolveIdbAvatarUrl(it.ref, applyUrl);
        if (cached) applyUrl(cached);
        inspEl.querySelector('#stbs-wbg-insp-close').onclick = () => {
            view.selectedRef = '';
            contentEl.querySelectorAll('.stbs-wbg-cell.is-selected').forEach((x) => x.classList.remove('is-selected'));
            paintInspector();
        };
        inspEl.querySelector('#stbs-wbg-apply').onclick = () => {
            const target = inspEl.querySelector('#stbs-wbg-target').value;
            const slot = inspEl.querySelector('#stbs-wbg-slot').value;
            const res = applyRefToSlot(it.ref, target, slot);
            if (!res) { notify('未找到目标角色', 'error'); return; }
            notify(`已设为 ${res.label} · ${res.slot}`, 'success');
            onRerenderAll();
            enrich();
            paintNav();
            paintGrid();
            notifyRelated();
        };
        inspEl.querySelector('#stbs-wbg-lock').onclick = () => {
            const on = toggleKeyLock(it.key);
            notify(on ? '已锁定保护，清理时保留' : '已解除锁定', 'info');
            paintNav();
            paintGrid();
        };
        inspEl.querySelector('#stbs-wbg-dl').onclick = async () => {
            const ok = await downloadAvatarByRef(it.ref, it.key);
            notify(ok ? '已开始下载' : '下载失败', ok ? 'success' : 'error');
        };
        const delBtn = inspEl.querySelector('#stbs-wbg-del');
        bindSoftConfirm(delBtn, async () => {
            if (isKeyLocked(it.key)) { notify('该头像已锁定保护，请先解锁', 'warning'); return; }
            if (!isIdbRef(it.ref)) return;
            await deleteAvatarBlob(it.ref);
            const curRefs = collectRefUsage(it.ref);
            notify(curRefs.length ? `已删除头像，仍有 ${curRefs.length} 处引用会回退默认外观` : '已删除头像', curRefs.length ? 'warning' : 'success');
            view.selectedRef = '';
            await loadItems();
            paint();
            notifyRelated();
        }, {
            confirmText: refs.length ? `仍有 ${refs.length} 处引用，确认删除？` : '确认删除？',
        });
    }

    function paintAlbum() {
        contentEl.innerHTML = '';
        const albumHost = document.createElement('div');
        albumHost.className = 'stbs-wbg-album';
        contentEl.appendChild(albumHost);
        const refreshAlbum = () => {
            renderAvatarSetsSub(albumHost, {
                notify,
                onRerenderAll: () => { onRerenderAll(); notifyRelated(); },
                renderModalContent: () => { refreshAlbum(); paintNav(); },
                mode,
            });
            paintNav();
        };
        refreshAlbum();
    }

    function paint() {
        root.dataset.tab = view.tab;
        paintNav();
        if (view.tab === 'album') {
            toolbarEl.style.display = 'none';
            paintAlbum();
            inspEl.innerHTML = '';
            root.classList.remove('has-sel');
            syncNarrow();
            return;
        }
        paintToolbar();
        paintGrid();
        paintInspector();
        syncNarrow();
    }

    paintNav();
    contentEl.innerHTML = '<div class="stbs-muted" style="padding:24px 6px;">读取头像库…</div>';
    await loadItems();
    if (!host.isConnected) return;
    paint();
    // 供测试与外部只读查看
    host.__stbsGallery = { getView: () => ({ ...view }), reload: async () => { await loadItems(); paint(); } };
}

export { VIEW_KEY };
