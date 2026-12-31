/**
 * ST-BubbleSkin · 工作台「样式」App 视图（P2b，D22 列表-检查器 + D23 视觉）
 * 左栏：搜索 + 新建、样式列表（缩略色条 / 名称 / 启用开关）
 * 右栏：所选样式的预览、启用、编辑/删除、卡片展示配色，以及自定义样式编辑器与在线样式库插槽
 * 写回全部复用 settings / styles / style-editor / ui-remote-browsers，不改业务逻辑
 */

import { escapeHtml, hashString, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getAllStyles, getAllPalettes } from './palettes.js';
import { buildBubbleElement } from './parser.js';
import { injectCustomStylesCss, deleteCustomStyleRecipe, exportCustomStylesJson } from './styles.js';
import { renderVisualStyleEditor } from './style-editor.js';
import { renderRemoteStyleBrowser } from './ui-remote-browsers.js';
import { WB_ICO, wbSegHtml, wbMoreHtml, bindWbMoreToggle, wbSwHtml, wbEmptyHtml } from './ui-wb-kit.js';
import { attachWbSideResizer } from './ui-wb-kit.js';

const STYLE_CURATED_PALETTE_MAP = {
    pill: 'wisteria-mist', card: 'glacier-ink', glass: 'cyan-mirror', double: 'indigo-starlight',
    gradient: 'coral-sunset', stamp: 'camellia-rose', folded: 'amber-hearth', neon: 'plum-twilight',
    scroll: 'celadon-jade', 'letter-center': 'moss-parchment', 'rail-left': 'crimson-velvet',
    'edge-rider': 'slate-silver', 'minimal-line': 'glacier-ink', 'scroll-ornate': 'amber-hearth',
};

const view = { selId: '', q: '', colorMode: 'curated', editorOpen: false, editorId: '', hubOpen: false, moreOpen: false };
let randomPaletteMap = new Map();

function buildShuffledPaletteMap(styles, palettes) {
    const map = new Map();
    if (!palettes.length) return map;
    const pool = palettes.filter((p) => p.enabled);
    const src = pool.length > 0 ? pool : palettes;
    let bag = [];
    let lastId = '';
    const refill = () => {
        bag = [...src];
        for (let i = bag.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [bag[i], bag[j]] = [bag[j], bag[i]];
        }
        if (bag.length > 1 && bag[0].id === lastId) [bag[0], bag[1]] = [bag[1], bag[0]];
    };
    for (const st of styles) {
        if (bag.length === 0) refill();
        const picked = bag.shift();
        lastId = picked.id;
        map.set(st.id, picked);
    }
    return map;
}

function resolvePaletteForStyleCard(st, index, palettes, uniformPal) {
    if (!palettes.length) return uniformPal;
    if (view.colorMode === 'uniform') return uniformPal;
    if (view.colorMode === 'random') return randomPaletteMap.get(st.id) || palettes[index % palettes.length];
    const preferredId = STYLE_CURATED_PALETTE_MAP[st.id];
    if (preferredId) {
        const hit = palettes.find((p) => p.id === preferredId);
        if (hit) return hit;
    }
    const pool = palettes.filter((p) => p.enabled);
    const src = pool.length > 0 ? pool : palettes;
    return src[hashString(st.id || String(index)) % src.length];
}

export function renderWorkbenchStylesView(host, props = {}) {
    if (!host) return;
    const {
        mode = 'dark',
        previewFocusPaletteId = '',
        previewFocusStyleId = '',
        setPreviewFocusStyleId = () => {},
        setManualStyleDraft = () => {},
        applyPreviewOverrides = () => {},
        renderLiveCanvas = () => {},
        onRerenderAll = () => {},
        openInlineAiStyle = null,
        downloadJson = () => {},
        notify = () => {},
    } = props;

    host.innerHTML = '';
    host.classList.add('has-wbv');
    const root = document.createElement('div');
    root.className = 'wbv';
    root.innerHTML = `
        <aside class="wbv-side">
            <div class="wbv-toolbar">
                <input class="stbs-input" id="wbv-sty-search" placeholder="搜索样式" autocomplete="off" />
                <button type="button" class="stbs-btn stbs-btn-sm" id="wbv-sty-new">${WB_ICO.plus} 新建</button>
            </div>
            <div class="wbv-tabs" id="wbv-sty-tabs"></div>
            <div class="wbv-list" id="wbv-sty-list"></div>
            <div class="wbv-foot"><span class="wbv-note" id="wbv-sty-stat"></span></div>
        </aside>
        <section class="wbv-main" id="wbv-sty-main"></section>
    `;
    host.appendChild(root);
    attachWbSideResizer(root);
    const $ = (s) => root.querySelector(s);
    const listEl = $('#wbv-sty-list');
    const mainEl = $('#wbv-sty-main');
    const searchEl = $('#wbv-sty-search');

    const allPalettes = () => getAllPalettes();
    const uniformPal = () => (previewFocusPaletteId && allPalettes().find((p) => p.id === previewFocusPaletteId))
        || allPalettes().find((p) => p.enabled) || allPalettes()[0];

    function filteredStyles() {
        const q = view.q.trim().toLowerCase();
        return getAllStyles().filter((st) => {
            if (!q) return true;
            return `${st.name} ${st.id} ${st.desc || ''} ${st.badge || ''}`.toLowerCase().includes(q);
        });
    }

    function paintList() {
        const styles = getAllStyles();
        const disabled = new Set(getSettings().disabledStyles || []);
        const list = filteredStyles();
        listEl.innerHTML = '';
        if (!list.length) {
            listEl.innerHTML = '<div class="wbch-empty-inline">没有匹配的样式</div>';
            return;
        }
        list.forEach((st, idx) => {
            const on = !disabled.has(st.id);
            const pal = resolvePaletteForStyleCard(st, idx, allPalettes(), uniformPal());
            const c = pal ? (pal[mode] || pal.dark) : null;
            const row = document.createElement('div');
            row.className = `wbv-item ${view.selId === st.id ? 'is-sel' : ''} ${!on ? 'is-off' : ''}`;
            row.dataset.sid = st.id;
            row.innerHTML = `
                <span class="wbv-item-thumb">
                    ${c ? `<i style="background:${escapeHtml(c.bg)}"></i><i style="background:${escapeHtml(c.accent)}"></i><i style="background:${escapeHtml(c.border)}"></i><i style="background:${escapeHtml(c.avatarBg || c.text)}"></i>` : ''}
                </span>
                <span class="wbv-item-txt">
                    <b class="wbv-item-name">${escapeHtml(st.name)}${st.isCustom ? '<em class="wbch-tag">自建</em>' : ''}</b>
                    <small class="wbv-item-sub">${escapeHtml(st.badge || (st.isCustom ? '自定义样式' : '内置样式'))}</small>
                </span>
                ${wbSwHtml(on, 'data-sw', on ? '已启用，点击停用' : '已停用，点击启用')}
            `;
            row.querySelector('[data-sw]').onclick = (e) => {
                e.stopPropagation();
                const cur = getSettings();
                const set = new Set(cur.disabledStyles || []);
                if (on) set.add(st.id); else set.delete(st.id);
                cur.disabledStyles = Array.from(set);
                saveSettings();
                onRerenderAll();
                paint();
            };
            row.onclick = () => selectStyle(st.id);
            listEl.appendChild(row);
        });
        $('#wbv-sty-tabs').innerHTML = `<span class="wbv-note" style="align-self:center;">共 ${styles.length} 个样式 · 已启用 ${styles.length - disabled.size}</span>`;
        $('#wbv-sty-stat').textContent = `卡片配色：${{ curated: '各显其色', uniform: '统一配色', random: '随机换色' }[view.colorMode]}`;
    }

    function selectStyle(id) {
        view.selId = id;
        view.editorOpen = false;
        view.editorId = '';
        view.moreOpen = false;
        setPreviewFocusStyleId(id);
        renderLiveCanvas();
        paint();
    }

    function paintMain() {
        const styles = getAllStyles();
        const palettes = allPalettes();
        const disabled = new Set(getSettings().disabledStyles || []);
        const idx = styles.findIndex((s) => s.id === view.selId);
        const st = idx >= 0 ? styles[idx] : null;
        mainEl.innerHTML = '';
        if (!st) {
            mainEl.innerHTML = wbEmptyHtml('从左侧选择一个样式', '选中后可预览并编辑');
            return;
        }
        const on = !disabled.has(st.id);
        const cardPal = resolvePaletteForStyleCard(st, idx, palettes, uniformPal());
        mainEl.innerHTML = `
            <div class="wbch-head">
                <button type="button" class="wbch-back" data-act="back" aria-label="返回列表">${WB_ICO.chevL}</button>
                <div class="wbch-head-txt">
                    <div class="wbch-head-name">
                        <b>${escapeHtml(st.name)}</b>
                        <button type="button" class="wbch-badge ${on ? 'is-on' : 'is-off'}" data-act="toggle">${on ? '已启用' : '已停用'}</button>
                        ${st.isCustom ? '<em class="wbch-tag">自建</em>' : '<em class="wbch-tag">内置</em>'}
                    </div>
                    <div class="wbch-head-sub">${escapeHtml(st.badge || '')}${st.desc ? ' · ' + escapeHtml(st.desc) : ''}</div>
                </div>
                <div class="wbch-head-acts">
                    <button type="button" class="wbch-primary" data-act="focus">${previewFocusStyleId === st.id ? '取消预览聚焦' : '用于预览'}</button>
                    ${wbMoreHtml([
                        { act: 'ai', label: 'AI 生成样式' },
                        { act: 'hub', label: '在线样式库' },
                        { act: 'export', label: '导出自定义样式' },
                        ...(st.isCustom ? [{ act: 'edit', label: '编辑样式' }, { act: 'del', label: '删除样式', danger: true }] : []),
                    ], view.moreOpen, 'wbv-sty-more')}
                </div>
            </div>
            <div id="wbv-sty-editor-slot"></div>
            <div id="wbv-sty-hub-slot"></div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">预览<span class="wbch-sec-sub">${view.colorMode === 'uniform' ? '统一配色' : '展示配色'} · ${escapeHtml(cardPal?.name || '默认')}</span></div>
                <div class="wbv-preview" id="wbv-sty-preview"></div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">列表卡片配色</div>
                ${wbSegHtml([['curated', '各显其色'], ['uniform', '统一配色'], ['random', '随机换色']], view.colorMode)}
                <div class="wbv-note">仅影响样式列表里的缩略预览配色，不会改动角色实际配色。</div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">操作</div>
                <div class="wbv-actions">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="focus">${previewFocusStyleId === st.id ? '取消预览聚焦' : '在预览中只看此样式'}</button>
                    ${st.isCustom ? '<button type="button" class="stbs-btn stbs-btn-sm" data-act="edit">编辑</button>' : ''}
                    ${st.isCustom ? '<button type="button" class="stbs-btn stbs-btn-sm wbv-danger" data-act="del">删除</button>' : ''}
                </div>
                <div class="wbv-note">ID：${escapeHtml(st.id)}</div>
            </div>
        `;

        // 预览气泡
        try {
            const mini = buildBubbleElement({
                type: 'dialogue', rawName: st.name.slice(0, 4), rawMood: '',
                bodyText: st.desc || st.name, themeMode: mode, isPreview: true,
            });
            applyPreviewOverrides(mini, { styleId: st.id, palette: cardPal, motionId: 'none', effMode: mode });
            const stage = mainEl.querySelector('#wbv-sty-preview');
            if (stage) stage.appendChild(mini);
        } catch (err) { console.warn('[wbv styles] 预览构建失败', err); }

        // 编辑器
        if (view.editorOpen) {
            const slot = mainEl.querySelector('#wbv-sty-editor-slot');
            const existing = view.editorId ? styles.find((s) => s.id === view.editorId) || null : null;
            renderVisualStyleEditor(slot, {
                existing,
                notify,
                onPreview: (draft) => { setManualStyleDraft(draft); renderLiveCanvas(); },
                onCancel: () => { view.editorOpen = false; view.editorId = ''; setManualStyleDraft(null); injectCustomStylesCss(); renderLiveCanvas(); paint(); },
                onSaved: (saved) => {
                    view.editorOpen = false; view.editorId = '';
                    setManualStyleDraft(null);
                    view.selId = saved.id;
                    setPreviewFocusStyleId(saved.id);
                    onRerenderAll(); paint();
                    notify(`已保存样式：${saved.name}`, 'success');
                },
            });
        }
        // 在线样式库
        if (view.hubOpen) {
            const slot = mainEl.querySelector('#wbv-sty-hub-slot');
            renderRemoteStyleBrowser(slot, { notify, onRerenderAll, renderModalContent: () => paint() });
        }

        const rerender = () => paint();
        const handlers = {
            back: () => { view.selId = ''; view.editorOpen = false; view.hubOpen = false; paint(); },
            toggle: () => {
                const cur = getSettings();
                const set = new Set(cur.disabledStyles || []);
                if (on) set.add(st.id); else set.delete(st.id);
                cur.disabledStyles = Array.from(set);
                saveSettings(); onRerenderAll(); paint();
            },
            focus: () => {
                const next = previewFocusStyleId === st.id ? '' : st.id;
                view.selId = st.id;
                setPreviewFocusStyleId(next);
                renderLiveCanvas();
                paint();
            },
            edit: () => { view.editorOpen = true; view.editorId = st.id; paint(); },
            del: (e, el) => {
                bindSoftConfirm(el, () => {
                    deleteCustomStyleRecipe(st.id);
                    view.selId = '';
                    onRerenderAll(); paint();
                    notify('已删除样式');
                });
            },
            ai: () => { view.moreOpen = false; if (typeof openInlineAiStyle === 'function') openInlineAiStyle(); },
            hub: () => { view.moreOpen = false; view.hubOpen = !view.hubOpen; paint(); },
            export: () => {
                view.moreOpen = false;
                const cur = getSettings();
                if (!cur.customStyles || cur.customStyles.length === 0) return notify('暂无自定义样式', 'warning');
                downloadJson('BubbleSkin-styles.json', exportCustomStylesJson());
                notify('已导出自定义样式');
            },
        };
        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'more') return;
            const fn = handlers[act];
            if (fn) el.onclick = (e) => fn(e, el);
        });
        mainEl.querySelector('#wbv-sty-more-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            view.moreOpen = !view.moreOpen;
            const menu = mainEl.querySelector('#wbv-sty-more');
            if (menu) menu.hidden = !view.moreOpen;
            e.currentTarget.setAttribute('aria-expanded', String(view.moreOpen));
        });
        mainEl.querySelectorAll('[data-seg]').forEach((btn) => {
            btn.onclick = () => {
                view.colorMode = btn.dataset.seg;
                if (view.colorMode === 'random') randomPaletteMap = buildShuffledPaletteMap(styles, palettes);
                paint();
            };
        });
    }

    function paint() {
        const narrow = (root.clientWidth || host.clientWidth || 999) < 560;
        const enteringNarrow = narrow && view._narrow !== true;
        view._narrow = narrow;
        const list = filteredStyles();
        if (enteringNarrow) view.selId = '';
        if (!narrow && (!view.selId || !list.some((s) => s.id === view.selId))) view.selId = list[0]?.id || '';
        if (narrow && view.selId && !list.some((s) => s.id === view.selId)) view.selId = '';
        const hasSel = Boolean(view.selId && list.some((s) => s.id === view.selId));
        root.classList.toggle('is-narrow', narrow);
        root.classList.toggle('has-sel', hasSel);
        paintList();
        paintMain();
    }

    searchEl.value = view.q;
    searchEl.oninput = () => { view.q = searchEl.value; paintList(); };
    $('#wbv-sty-new').onclick = () => {
        view.editorOpen = true;
        view.editorId = '';
        if (!view.selId) view.selId = '';
        paint();
        const slot = mainEl.querySelector('#wbv-sty-editor-slot');
        if (slot) slot.scrollIntoView({ block: 'start' });
    };

    if (typeof ResizeObserver !== 'undefined') {
        try {
            if (host.__wbvStylesRO) host.__wbvStylesRO.disconnect();
            let last = null;
            const ro = new ResizeObserver(() => {
                const n = (root.clientWidth || 0) < 560;
                if (n === last) return;
                last = n;
                paint();
            });
            ro.observe(root);
            host.__wbvStylesRO = ro;
        } catch { /* ignore */ }
    }
    paint();
}
