/**
 * ST-BubbleSkin · 工作台「配色」App 视图（P2b，D22 列表-检查器 + D23 视觉）
 * 左栏：搜索 + 筛选（全部/已启用/自定义）、配色列表（五色色板 + 名称 + 启用开关）
 * 右栏：所选配色的气泡预览、启用、内联改色、是否内置、用于预览；AI 生成 / 在线配色库 / 导入导出收「⋯」
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getAllPalettes, validatePalette, normalizeImportedPalette, exportPalettePackJson } from './palettes.js';
import { buildBubbleElement } from './parser.js';
import { emitBridgeEvent } from './bridge.js';
import { renderRemotePaletteBrowser } from './ui-remote-browsers.js';
import { WB_ICO, wbSegHtml, wbMoreHtml, wbSwHtml, wbEmptyHtml } from './ui-wb-kit.js';
import { attachWbSideResizer } from './ui-wb-kit.js';

const view = { selId: '', q: '', filter: 'all', moreOpen: false, hubOpen: false, editing: false, warn: [] };

export function renderWorkbenchPalettesView(host, props = {}) {
    if (!host) return;
    const {
        mode = 'dark',
        previewFocusPaletteId = '',
        setPreviewFocusPaletteId = () => {},
        applyPreviewOverrides = () => {},
        renderLiveCanvas = () => {},
        onRerenderAll = () => {},
        openAiPalette = null,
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
                <input class="stbs-input" id="wbv-pal-search" placeholder="搜索配色" autocomplete="off" />
            </div>
            <div class="wbv-tabs" id="wbv-pal-tabs"></div>
            <div class="wbv-list" id="wbv-pal-list"></div>
            <div class="wbv-foot"><span class="wbv-note" id="wbv-pal-stat"></span></div>
        </aside>
        <section class="wbv-main" id="wbv-pal-main"></section>
    `;
    host.appendChild(root);
    attachWbSideResizer(root);
    const listEl = root.querySelector('#wbv-pal-list');
    const mainEl = root.querySelector('#wbv-pal-main');
    const searchEl = root.querySelector('#wbv-pal-search');

    function filtered() {
        const q = view.q.trim().toLowerCase();
        return getAllPalettes().filter((p) => {
            if (view.filter === 'enabled' && !p.enabled) return false;
            if (view.filter === 'custom' && p.isBuiltin) return false;
            if (q && !`${p.name} ${p.id}`.toLowerCase().includes(q)) return false;
            return true;
        });
    }

    function paintList() {
        const all = getAllPalettes();
        const list = filtered();
        listEl.innerHTML = '';
        if (!list.length) {
            listEl.innerHTML = '<div class="wbch-empty-inline">没有匹配的配色</div>';
        }
        list.forEach((p) => {
            const c = p[mode] || p.dark || {};
            const row = document.createElement('div');
            row.className = `wbv-item ${view.selId === p.id ? 'is-sel' : ''} ${p.enabled ? '' : 'is-off'}`;
            row.dataset.pid = p.id;
            row.innerHTML = `
                <span class="wbv-item-thumb">
                    <i style="background:${escapeHtml(c.accent || '#888')}"></i>
                    <i style="background:${escapeHtml(c.bg || '#444')}"></i>
                </span>
                <span class="wbv-item-txt">
                    <b class="wbv-item-name">${escapeHtml(p.name)}${p.isBuiltin ? '' : '<em class="wbch-tag">自建</em>'}${previewFocusPaletteId === p.id ? '<em class="wbch-tag wbch-tag-user">预览</em>' : ''}</b>
                    <small class="wbv-item-sub">${p.isBuiltin ? '内置' : '自定义'}${p.enabled ? '' : ' · 已停用'}</small>
                </span>
                ${wbSwHtml(Boolean(p.enabled), 'data-sw', p.enabled ? '已启用，点击停用' : '已停用，点击启用')}
            `;
            row.querySelector('[data-sw]').onclick = (e) => {
                e.stopPropagation();
                const cur = getSettings();
                const set = new Set(cur.disabledPalettes || []);
                if (p.enabled) set.add(p.id); else set.delete(p.id);
                cur.disabledPalettes = Array.from(set);
                saveSettings(); onRerenderAll(); paint();
            };
            row.onclick = () => { view.selId = p.id; view.editing = false; view.moreOpen = false; paint(); };
            listEl.appendChild(row);
        });
        root.querySelector('#wbv-pal-tabs').innerHTML = wbSegHtml([['all', '全部'], ['enabled', '已启用'], ['custom', '自定义']], view.filter, 'data-pf');
        root.querySelectorAll('[data-pf]').forEach((btn) => { btn.onclick = () => { view.filter = btn.dataset.pf; paintList(); paintMain(); }; });
        root.querySelector('#wbv-pal-stat').textContent = `${all.length} 套配色 · 已启用 ${all.filter((p) => p.enabled).length}`;
    }

    function paintMain() {
        const all = getAllPalettes();
        const p = all.find((x) => x.id === view.selId);
        mainEl.innerHTML = '';
        if (!p) {
            mainEl.innerHTML = wbEmptyHtml('从左侧选择一套配色', '选中后可预览、启用或改色');
            return;
        }
        const c = p[mode] || p.dark || {};
        const focusOn = previewFocusPaletteId === p.id;
        const warnHtml = view.warn.length
            ? `<div class="wbv-card" style="border-color:var(--wb-accent-line);"><div class="wbv-card-t">导入提示</div><div class="wbv-note">${view.warn.map(escapeHtml).join('<br>')}</div></div>`
            : '';
        mainEl.innerHTML = `
            <div class="wbch-head">
                <button type="button" class="wbch-back" data-act="back" aria-label="返回列表">${WB_ICO.chevL}</button>
                <span class="wbv-item-thumb" style="width:40px;height:40px;border-radius:10px;"><i style="background:${escapeHtml(c.accent || '#888')};width:14px;height:14px;"></i></span>
                <div class="wbch-head-txt">
                    <div class="wbch-head-name">
                        <b>${escapeHtml(p.name)}</b>
                        <button type="button" class="wbch-badge ${p.enabled ? 'is-on' : 'is-off'}" data-act="toggle">${p.enabled ? '已启用' : '已停用'}</button>
                        ${p.isBuiltin ? '<em class="wbch-tag">内置</em>' : '<em class="wbch-tag">自建</em>'}
                    </div>
                    <div class="wbch-head-sub">${mode === 'light' ? '浅色' : '深色'}配色 · ${escapeHtml(p.id)}</div>
                </div>
                <div class="wbch-head-acts">
                    <button type="button" class="wbch-primary" data-act="focus">${focusOn ? '取消预览聚焦' : '用于预览'}</button>
                    ${wbMoreHtml([
                        { act: 'ai', label: 'AI 生成配色' },
                        { act: 'hub', label: '在线配色库' },
                        { act: 'import', label: '导入配色' },
                        { act: 'export', label: '导出配色' },
                        { act: 'reset', label: '重置默认配色' },
                        ...(!p.isBuiltin ? [{ act: 'del', label: '删除配色', danger: true }] : []),
                    ], view.moreOpen, 'wbv-pal-more')}
                </div>
            </div>
            ${warnHtml}
            <div id="wbv-pal-hub-slot"></div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">预览<span class="wbch-sec-sub">${mode === 'light' ? '浅色模式' : '深色模式'}</span></div>
                <div class="wbv-preview" id="wbv-pal-preview"></div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">色板</div>
                <div class="wbv-swatches">
                    ${[['bg', '气泡背景'], ['bg2', '渐变辅色'], ['text', '正文'], ['border', '边框'], ['accent', '强调'], ['avatarBg', '头像底']].map(([k, lb]) => `
                        <span class="wbv-pill" title="${lb} ${escapeHtml(c[k] || '')}"><i class="wbv-swatch" style="background:${escapeHtml(c[k] || c.bg || '#888')};"></i>${lb}</span>
                    `).join('')}
                </div>
                <div class="wbv-actions">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="edit">${view.editing ? '收起改色' : '改色'}</button>
                    ${!p.isBuiltin ? '<button type="button" class="stbs-btn stbs-btn-sm wbv-danger" data-act="del">删除</button>' : ''}
                </div>
            </div>
            <div id="wbv-pal-editor"></div>
        `;
        // 预览气泡
        try {
            const mini = buildBubbleElement({
                type: 'dialogue', rawName: (p.name || '配色').slice(0, 4), rawMood: '',
                bodyText: p.name || '配色预览', themeMode: mode, isPreview: true,
            });
            applyPreviewOverrides(mini, { palette: p, motionId: 'none', effMode: mode });
            mainEl.querySelector('#wbv-pal-preview')?.appendChild(mini);
        } catch (err) { console.warn('[wbv palettes] 预览构建失败', err); }

        if (view.editing) paintEditor(p, c);
        if (view.hubOpen) {
            const slot = mainEl.querySelector('#wbv-pal-hub-slot');
            try { renderRemotePaletteBrowser(slot, mode, { notify, onRerenderAll, renderModalContent: () => paint() }); } catch (err) { console.warn('[wbv palettes] 配色库渲染失败', err); }
        }

        const handlers = {
            back: () => { view.selId = ''; view.editing = false; view.hubOpen = false; paint(); },
            toggle: () => {
                const cur = getSettings();
                const set = new Set(cur.disabledPalettes || []);
                if (p.enabled) set.add(p.id); else set.delete(p.id);
                cur.disabledPalettes = Array.from(set);
                saveSettings(); onRerenderAll(); paint();
            },
            focus: () => {
                const next = focusOn ? '' : p.id;
                setPreviewFocusPaletteId(next);
                onRerenderAll(); paint();
            },
            edit: () => { view.editing = !view.editing; paint(); },
            del: (e, el) => {
                bindSoftConfirm(el, () => {
                    const cur = getSettings();
                    cur.customPalettes = (cur.customPalettes || []).filter((x) => x.id !== p.id);
                    if (previewFocusPaletteId === p.id) setPreviewFocusPaletteId('');
                    saveSettings(); onRerenderAll();
                    view.selId = '';
                    paint(); notify('已删除配色');
                });
            },
            ai: () => { view.moreOpen = false; if (typeof openAiPalette === 'function') openAiPalette(); },
            hub: () => { view.moreOpen = false; view.hubOpen = !view.hubOpen; paint(); },
            export: () => { view.moreOpen = false; downloadJson('BubbleSkin-palettes.json', exportPalettePackJson()); notify('已导出配色'); },
            reset: () => {
                view.moreOpen = false;
                const cur = getSettings();
                cur.editedBuiltinPalettes = {};
                cur.disabledPalettes = [];
                saveSettings(); onRerenderAll(); paint();
                notify('已恢复默认配色');
            },
            import: () => { view.moreOpen = false; pickImportFile(); },
        };
        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'more') return;
            const fn = handlers[act];
            if (fn) el.onclick = (e) => fn(e, el);
        });
        mainEl.querySelector('#wbv-pal-more-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            view.moreOpen = !view.moreOpen;
            const menu = mainEl.querySelector('#wbv-pal-more');
            if (menu) menu.hidden = !view.moreOpen;
            e.currentTarget.setAttribute('aria-expanded', String(view.moreOpen));
        });
    }

    function paintEditor(p, c) {
        const slot = mainEl.querySelector('#wbv-pal-editor');
        if (!slot) return;
        const fields = [
            ['bg', '气泡背景'], ['bg2', '渐变辅色'], ['text', '正文颜色'],
            ['border', '边框颜色'], ['accent', '强调色'], ['avatarBg', '头像底色'],
        ];
        slot.innerHTML = `
            <div class="wbch-sec">
                <div class="wbch-sec-t">改色 · ${escapeHtml(p.name)}<span class="wbch-sec-sub">${mode === 'light' ? '浅色' : '深色'}</span></div>
                <div class="wbv-grid-3">
                    ${fields.map(([k, lb]) => `<label class="wbv-row-k"><span>${lb}</span><input type="color" data-cf="${k}" value="${escapeHtml(c[k] || c.bg || '#888888')}" style="width:100%;height:30px;border:none;background:none;cursor:pointer;padding:0;" /></label>`).join('')}
                </div>
                <div class="wbv-actions">
                    <button type="button" class="wbch-primary" data-act="ed-save">保存配色</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="ed-cancel">取消</button>
                </div>
            </div>
        `;
        slot.querySelector('[data-act="ed-save"]').onclick = () => {
            const cur = getSettings();
            const updatedMode = { ...c };
            slot.querySelectorAll('[data-cf]').forEach((inp) => { updatedMode[inp.dataset.cf] = inp.value; });
            const updatedPal = { ...p, [mode]: updatedMode };
            const check = validatePalette(updatedPal);
            if (check.warnings.length > 0) notify(check.warnings[0], 'warning');
            if (p.isBuiltin) {
                if (!cur.editedBuiltinPalettes) cur.editedBuiltinPalettes = {};
                const prev = cur.editedBuiltinPalettes[p.id] || {};
                cur.editedBuiltinPalettes[p.id] = { ...prev, [mode]: updatedMode };
            } else {
                cur.customPalettes = (cur.customPalettes || []).map((x) => (x.id === p.id ? { ...x, [mode]: updatedMode } : x));
            }
            saveSettings(); emitBridgeEvent('palettes_changed', { paletteId: p.id });
            onRerenderAll();
            view.editing = false;
            paint();
            notify('已保存', 'success');
        };
        slot.querySelector('[data-act="ed-cancel"]').onclick = () => { view.editing = false; paint(); };
    }

    function pickImportFile() {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.json,application/json';
        inp.onchange = async () => {
            const f = inp.files?.[0];
            if (!f) return;
            try {
                const raw = JSON.parse(await f.text());
                const arr = Array.isArray(raw) ? raw : (Array.isArray(raw.characterPalettes) ? raw.characterPalettes : [raw]);
                const warnings = [];
                let imported = 0;
                const cur = getSettings();
                const existingCustom = cur.customPalettes || [];
                for (const item of arr) {
                    const check = validatePalette(item);
                    if (!check.valid) { warnings.push(`${item?.name || item?.id || '条目'} 无效：${check.errors.join('；')}`); continue; }
                    warnings.push(...check.warnings);
                    const normPal = normalizeImportedPalette(item);
                    const idx = existingCustom.findIndex((x) => x.id === normPal.id);
                    if (idx >= 0) existingCustom[idx] = normPal; else existingCustom.push(normPal);
                    imported++;
                }
                cur.customPalettes = existingCustom;
                saveSettings(); onRerenderAll();
                view.warn = warnings;
                paint();
                notify(`已导入 ${imported} 套配色`, warnings.length ? 'warning' : 'success');
            } catch (err) {
                notify(`解析失败：${err.message}`, 'error');
            }
        };
        inp.click();
    }

    function paint() {
        const narrow = (root.clientWidth || host.clientWidth || 999) < 560;
        const enteringNarrow = narrow && view._narrow !== true;
        view._narrow = narrow;
        const list = filtered();
        if (enteringNarrow) view.selId = '';
        if (!narrow && (!view.selId || !list.some((p) => p.id === view.selId))) view.selId = list[0]?.id || '';
        if (narrow && view.selId && !list.some((p) => p.id === view.selId)) view.selId = '';
        const hasSel = Boolean(view.selId && list.some((p) => p.id === view.selId));
        root.classList.toggle('is-narrow', narrow);
        root.classList.toggle('has-sel', hasSel);
        paintList();
        paintMain();
    }

    searchEl.value = view.q;
    searchEl.oninput = () => { view.q = searchEl.value; paintList(); };

    if (typeof ResizeObserver !== 'undefined') {
        try {
            if (host.__wbvPalRO) host.__wbvPalRO.disconnect();
            let last = null;
            const ro = new ResizeObserver(() => {
                const n = (root.clientWidth || 0) < 560;
                if (n === last) return;
                last = n;
                paint();
            });
            ro.observe(root);
            host.__wbvPalRO = ro;
        } catch { /* ignore */ }
    }
    paint();
}
