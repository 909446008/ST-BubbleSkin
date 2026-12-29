/**
 * ST-BubbleSkin · 在线配色库与在线样式库浏览器（从 ui.js 独立拆出）
 */

import { escapeHtml } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { saveCustomStyleRecipe } from './styles.js';
import {
    BUILTIN_PALETTE_SOURCES,
    BUILTIN_STYLE_SOURCES,
    fetchPaletteSource,
    fetchStyleSource,
} from './remote-catalog.js';

function createRemoteShell(slot, { title, sources, placeholder, prefix }) {
    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>${escapeHtml(title)}</b>
                <button type="button" class="stbs-btn stbs-btn-sm" id="${prefix}-close">收起</button>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                ${sources.map((src) => `
                    <button type="button" class="stbs-btn stbs-btn-sm ${prefix}-src" data-url="${escapeHtml(src.url)}" data-fb="${escapeHtml(src.localFallback || '')}">
                        ${escapeHtml(src.name)}
                    </button>
                `).join('')}
            </div>
            <div class="stbs-row">
                <input class="stbs-input" id="${prefix}-url" placeholder="${escapeHtml(placeholder)}" style="flex:1; min-width:160px;" />
                <button type="button" class="stbs-btn stbs-btn-primary" id="${prefix}-fetch">获取</button>
            </div>
            <div id="${prefix}-status" class="stbs-muted"></div>
            <div id="${prefix}-results" style="display:none; flex-direction:column; gap:8px;">
                <div class="stbs-row">
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm" id="${prefix}-all">全选</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="${prefix}-none">取消</button>
                    </div>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="${prefix}-import">导入所选</button>
                </div>
                <div class="stbs-grid-2" id="${prefix}-grid" style="max-height:240px; overflow-y:auto;"></div>
            </div>
        </div>
    `;
    slot.querySelector(`#${prefix}-close`).onclick = () => { slot.innerHTML = ''; };
    return {
        statusEl: slot.querySelector(`#${prefix}-status`),
        resWrap: slot.querySelector(`#${prefix}-results`),
        gridEl: slot.querySelector(`#${prefix}-grid`),
        urlInput: slot.querySelector(`#${prefix}-url`),
        allBtn: slot.querySelector(`#${prefix}-all`),
        noneBtn: slot.querySelector(`#${prefix}-none`),
        importBtn: slot.querySelector(`#${prefix}-import`),
        fetchBtn: slot.querySelector(`#${prefix}-fetch`),
    };
}

export function renderRemotePaletteBrowser(slot, effMode, { notify, onRerenderAll, renderModalContent }) {
    const ui = createRemoteShell(slot, {
        title: '在线配色库',
        sources: BUILTIN_PALETTE_SOURCES,
        placeholder: '输入配色 JSON 链接',
        prefix: 'stbs-ph',
    });
    let loaded = [];
    const doLoad = async (url, fallback) => {
        ui.urlInput.value = url;
        ui.statusEl.textContent = '正在获取…';
        ui.resWrap.style.display = 'none';
        try {
            loaded = await fetchPaletteSource(url, fallback || null);
            ui.statusEl.textContent = `已加载 ${loaded.length} 套配色`;
            ui.gridEl.innerHTML = '';
            loaded.forEach((p, idx) => {
                const c = p[effMode] || p.dark;
                const el = document.createElement('label');
                el.className = 'stbs-palette-item';
                el.style.cursor = 'pointer';
                el.innerHTML = `
                    <div class="stbs-row">
                        <span style="font-weight:700; display:flex; align-items:center; gap:6px;">
                            <input type="checkbox" class="stbs-ph-chk" data-idx="${idx}" checked />
                            <span>${escapeHtml(p.name)}</span>
                        </span>
                    </div>
                    <div class="stbs-swatches">
                        <span class="stbs-swatch" style="background:${escapeHtml(c.bg)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.text)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.border)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.accent)}"></span>
                        <span class="stbs-swatch" style="background:${escapeHtml(c.avatarBg)}"></span>
                    </div>
                `;
                ui.gridEl.appendChild(el);
            });
            ui.resWrap.style.display = 'flex';
        } catch (err) {
            ui.statusEl.textContent = `获取失败：${err.message}`;
        }
    };
    slot.querySelectorAll('.stbs-ph-src').forEach((btn) => { btn.onclick = () => doLoad(btn.dataset.url, btn.dataset.fb); });
    ui.fetchBtn.onclick = () => doLoad(ui.urlInput.value, null);
    ui.allBtn.onclick = () => ui.gridEl.querySelectorAll('.stbs-ph-chk').forEach((c) => { c.checked = true; });
    ui.noneBtn.onclick = () => ui.gridEl.querySelectorAll('.stbs-ph-chk').forEach((c) => { c.checked = false; });
    ui.importBtn.onclick = () => {
        const picked = [];
        ui.gridEl.querySelectorAll('.stbs-ph-chk:checked').forEach((c) => {
            const p = loaded[Number(c.dataset.idx)];
            if (p) picked.push(p);
        });
        if (!picked.length) return notify('请至少选择一项', 'warning');
        const cur = getSettings();
        const custom = cur.customPalettes || [];
        for (const p of picked) {
            const idx = custom.findIndex((x) => x.id === p.id);
            if (idx >= 0) custom[idx] = p; else custom.push(p);
        }
        cur.customPalettes = custom;
        saveSettings(); onRerenderAll(); renderModalContent();
        notify(`已导入 ${picked.length} 套配色`, 'success');
    };
}

export function renderRemoteStyleBrowser(slot, { notify, onRerenderAll, renderModalContent }) {
    const ui = createRemoteShell(slot, {
        title: '在线样式库',
        sources: BUILTIN_STYLE_SOURCES,
        placeholder: '输入样式包 JSON 链接',
        prefix: 'stbs-sh',
    });
    let loaded = [];
    const doLoad = async (url, fallback) => {
        ui.urlInput.value = url;
        ui.statusEl.textContent = '正在获取…';
        ui.resWrap.style.display = 'none';
        try {
            loaded = await fetchStyleSource(url, fallback || null);
            ui.statusEl.textContent = `已加载 ${loaded.length} 款样式`;
            ui.gridEl.innerHTML = '';
            loaded.forEach((st, idx) => {
                const el = document.createElement('label');
                el.className = 'stbs-palette-item';
                el.style.cursor = 'pointer';
                el.innerHTML = `
                    <span style="font-weight:700; display:flex; align-items:center; gap:6px;">
                        <input type="checkbox" class="stbs-sh-chk" data-idx="${idx}" checked />
                        <span>${escapeHtml(st.name)}</span>
                    </span>
                    <div class="stbs-muted">${escapeHtml(st.desc)}</div>
                `;
                ui.gridEl.appendChild(el);
            });
            ui.resWrap.style.display = 'flex';
        } catch (err) {
            ui.statusEl.textContent = `获取失败：${err.message}`;
        }
    };
    slot.querySelectorAll('.stbs-sh-src').forEach((btn) => { btn.onclick = () => doLoad(btn.dataset.url, btn.dataset.fb); });
    ui.fetchBtn.onclick = () => doLoad(ui.urlInput.value, null);
    ui.allBtn.onclick = () => ui.gridEl.querySelectorAll('.stbs-sh-chk').forEach((c) => { c.checked = true; });
    ui.noneBtn.onclick = () => ui.gridEl.querySelectorAll('.stbs-sh-chk').forEach((c) => { c.checked = false; });
    ui.importBtn.onclick = () => {
        let count = 0;
        ui.gridEl.querySelectorAll('.stbs-sh-chk:checked').forEach((c) => {
            const st = loaded[Number(c.dataset.idx)];
            if (st) { saveCustomStyleRecipe(st); count++; }
        });
        if (!count) return notify('请至少选择一项', 'warning');
        onRerenderAll(); renderModalContent();
        notify(`已导入 ${count} 款样式`, 'success');
    };
}
