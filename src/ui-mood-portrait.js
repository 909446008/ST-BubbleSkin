/**
 * ST-BubbleSkin · 角色头像页「情绪差分批量生图」面板
 */

import { escapeHtml } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getImageProfiles } from './image-profiles.js';
import { resolveIdbAvatarUrl } from './avatar-store.js';
import {
    APPEARANCE_FIELDS,
    getPortraitConfig,
    resetPortraitTemplates,
    buildMoodPortraitPrompt,
    fillAppearanceWithAI,
    batchGenerateMoodPortraits,
} from './mood-portrait.js';

const openNorms = new Set();
const runningNorms = new Set();
let stopFlag = false;
let editTemplates = false;

export function renderMoodPortraitPanel(container, { norm, displayName, genderText, ensureOv, notify, onChanged }) {
    const mp = getPortraitConfig();
    const s = getSettings();
    const ov = norm === '__stbs_demo__' ? (s.demoProfile || {}) : (s.characterOverrides?.[norm] || {});
    const appearance = { ...(ov.appearance || {}) };
    const isOpen = openNorms.has(norm);
    const profiles = getImageProfiles();
    const defPid = s.imageDefaultProfileId || profiles[0]?.id || '';
    const enabledCount = mp.templates.filter((t) => t.enabled !== false).length;

    const box = document.createElement('div');
    box.className = 'stbs-mp-box';
    box.innerHTML = `
        <button type="button" class="stbs-mp-head">
            <span>情绪差分生图</span>
            <span class="stbs-muted">${enabledCount} 种情绪 · ${isOpen ? '收起' : '展开'}</span>
        </button>
        <div class="stbs-mp-body" style="display:${isOpen ? 'flex' : 'none'};"></div>
    `;
    container.appendChild(box);
    box.querySelector('.stbs-mp-head').onclick = () => {
        if (openNorms.has(norm)) openNorms.delete(norm); else openNorms.add(norm);
        onChanged(false);
    };
    if (!isOpen) return;

    const body = box.querySelector('.stbs-mp-body');
    body.innerHTML = `
        <div class="stbs-row" style="gap:6px;">
            <span class="stbs-mp-label">角色外观</span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-mp-aifill">AI 填写</button>
        </div>
        <div class="stbs-grid-2 stbs-mp-fields">
            ${APPEARANCE_FIELDS.map((f) => `<input class="stbs-input" data-k="${f.key}" placeholder="${escapeHtml(f.label)} · ${escapeHtml(f.placeholder)}" value="${escapeHtml(appearance[f.key] || '')}" />`).join('')}
        </div>
        <div class="stbs-row" style="gap:6px;">
            <span class="stbs-mp-label">情绪模板</span>
            <div style="display:flex; gap:4px;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-mp-all">${enabledCount === mp.templates.length ? '全关' : '全选'}</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-mp-edit">${editTemplates ? '完成' : '编辑模板'}</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-mp-reset">恢复默认</button>
            </div>
        </div>
        <div class="stbs-mp-chips"></div>
        <label class="stbs-mp-label" style="margin-top:2px;">画风</label>
        <textarea class="stbs-textarea stbs-mp-style" style="min-height:44px;">${escapeHtml(mp.style)}</textarea>
        <div class="stbs-row" style="gap:8px; flex-wrap:wrap;">
            <select class="stbs-select stbs-mp-eng" style="width:auto; min-width:150px;">
                ${profiles.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === defPid ? 'selected' : ''}>${escapeHtml(p.name)} · ${Number(p.steps) || 0} 步</option>`).join('')}
            </select>
            <label class="stbs-toggle-row"><span class="stbs-toggle ${mp.autoPlace ? 'on' : ''}" data-act="autoplace"></span>自动放入对应情绪</label>
        </div>
        <div class="stbs-row" style="justify-content:flex-end; gap:6px;">
            <span class="stbs-muted stbs-mp-status"></span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-mp-stop" style="display:${runningNorms.has(norm) ? 'inline-flex' : 'none'};">停止</button>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-mp-run" ${runningNorms.has(norm) ? 'disabled' : ''}>生成 ${enabledCount} 张</button>
        </div>
        <div class="stbs-mp-results"></div>
    `;

    const readAppearance = () => {
        const out = {};
        body.querySelectorAll('.stbs-mp-fields input').forEach((inp) => { if (inp.value.trim()) out[inp.dataset.k] = inp.value.trim(); });
        return out;
    };
    body.querySelectorAll('.stbs-mp-fields input').forEach((inp) => {
        inp.onchange = () => { ensureOv().appearance = readAppearance(); saveSettings(); };
    });

    const chips = body.querySelector('.stbs-mp-chips');
    mp.templates.forEach((tpl) => {
        const row = document.createElement('div');
        row.className = `stbs-mp-chip ${tpl.enabled !== false ? 'on' : ''}`;
        row.innerHTML = `
            <span class="stbs-toggle ${tpl.enabled !== false ? 'on' : ''}"></span>
            <span class="stbs-mp-chip-name">${escapeHtml(tpl.name)}</span>
            ${editTemplates ? `<textarea class="stbs-textarea">${escapeHtml(tpl.text)}</textarea>` : ''}
        `;
        row.querySelector('.stbs-toggle').onclick = () => { tpl.enabled = tpl.enabled === false; saveSettings(); onChanged(false); };
        row.querySelector('.stbs-mp-chip-name').onclick = () => { tpl.enabled = tpl.enabled === false; saveSettings(); onChanged(false); };
        const ta = row.querySelector('textarea');
        if (ta) ta.onchange = () => { tpl.text = ta.value.trim() || tpl.text; saveSettings(); };
        chips.appendChild(row);
    });
    if (editTemplates) chips.classList.add('editing');

    body.querySelector('.stbs-mp-all').onclick = () => {
        const nextState = enabledCount !== mp.templates.length;
        mp.templates.forEach((t) => { t.enabled = nextState; });
        saveSettings(); onChanged(false);
    };
    body.querySelector('.stbs-mp-edit').onclick = () => { editTemplates = !editTemplates; onChanged(false); };
    body.querySelector('.stbs-mp-reset').onclick = () => { resetPortraitTemplates(); onChanged(false); notify('已恢复默认情绪模板与画风'); };
    body.querySelector('.stbs-mp-style').onchange = (e) => { mp.style = e.target.value.trim(); saveSettings(); };
    body.querySelector('[data-act="autoplace"]').onclick = () => { mp.autoPlace = !mp.autoPlace; saveSettings(); onChanged(false); };

    const statusEl = body.querySelector('.stbs-mp-status');
    body.querySelector('.stbs-mp-aifill').onclick = async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true; statusEl.textContent = '正在读取角色资料…';
        try {
            const filled = await fillAppearanceWithAI(norm, displayName, genderText);
            body.querySelectorAll('.stbs-mp-fields input').forEach((inp) => { if (filled[inp.dataset.k]) inp.value = filled[inp.dataset.k]; });
            ensureOv().appearance = readAppearance(); saveSettings();
            statusEl.textContent = '已填写，可继续修改';
        } catch (err) {
            statusEl.textContent = `填写失败：${err.message}`;
        } finally {
            btn.disabled = false;
        }
    };

    const resultsEl = body.querySelector('.stbs-mp-results');
    body.querySelector('.stbs-mp-stop').onclick = () => { stopFlag = true; statusEl.textContent = '当前这张完成后停止'; };
    body.querySelector('.stbs-mp-run').onclick = async () => {
        const app = readAppearance();
        if (Object.keys(app).length === 0) return notify('请先填写角色外观，或点击 AI 填写', 'warning');
        const ids = mp.templates.filter((t) => t.enabled !== false).map((t) => t.id);
        if (ids.length === 0) return notify('请至少开启一种情绪', 'warning');
        ensureOv().appearance = app; saveSettings();
        runningNorms.add(norm); stopFlag = false;
        body.querySelector('.stbs-mp-run').disabled = true;
        body.querySelector('.stbs-mp-stop').style.display = 'inline-flex';
        resultsEl.innerHTML = mp.templates.filter((t) => ids.includes(t.id)).map((t) => `<div class="stbs-mp-cell" data-id="${t.id}"><div class="stbs-mp-thumb"></div><span>${escapeHtml(t.name)}</span></div>`).join('');
        const done = await batchGenerateMoodPortraits({
            norm,
            profileId: body.querySelector('.stbs-mp-eng').value,
            appearance: app,
            moodIds: ids,
            autoPlace: mp.autoPlace,
            shouldStop: () => stopFlag,
            onItem: ({ index, total, tpl, state, ref, msg }) => {
                const cell = resultsEl.querySelector(`[data-id="${tpl.id}"]`);
                if (cell) cell.dataset.state = state;
                if (state === 'running') statusEl.textContent = `${index + 1}/${total} ${tpl.name}${msg ? ` · ${msg}` : ''}`;
                if (state === 'done' && cell) {
                    const th = cell.querySelector('.stbs-mp-thumb');
                    const apply = (u) => { th.style.backgroundImage = `url("${u}")`; };
                    const c = resolveIdbAvatarUrl(ref, apply);
                    if (c) apply(c);
                }
                if (state === 'error' && cell) cell.title = msg || '生成失败';
            },
        });
        runningNorms.delete(norm);
        body.querySelector('.stbs-mp-run').disabled = false;
        body.querySelector('.stbs-mp-stop').style.display = 'none';
        statusEl.textContent = `已完成 ${done.length} 张${mp.autoPlace ? '，已放入对应情绪' : ''}`;
        if (mp.autoPlace) onChanged(true);
    };
}

export { buildMoodPortraitPrompt };
