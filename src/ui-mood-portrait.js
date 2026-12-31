/**
 * ST-BubbleSkin · 头像生图工坊 · 批量情绪页签（提交后进入全局后台队列，可随时关闭工坊）
 */

import { escapeHtml } from './utils.js';
import { makeCopyIconButton } from './ui-copy-btn.js';
import { getSettings, saveSettings } from './settings.js';
import { getImageProfiles } from './image-profiles.js';
import {
    APPEARANCE_FIELDS,
    getPortraitConfig,
    resetPortraitTemplates,
    buildMoodPortraitPrompt,
    fillAppearanceWithAI,
} from './mood-portrait.js';
import { enqueueAvatarTasks } from './avatar-queue.js';

let editTemplates = false;

export function renderStudioBatchPane(body, { kind, profile, norm, displayName, genderText, ensureOv, notify, onRerenderPane, onEnqueued, visionDraft = null, onOpenVision = null }) {
    const mp = getPortraitConfig();
    const s = getSettings();
    const ov = profile || {};
    const appearance = { ...(ov.appearance || {}), ...(visionDraft?.appearance || {}) };
    const effStyle = String(visionDraft?.style || ov.avatarStyle || mp.style || '');
    const profiles = getImageProfiles();
    const defPid = s.imageDefaultProfileId || profiles[0]?.id || '';
    const enabledCount = mp.templates.filter((t) => t.enabled !== false).length;

    body.innerHTML = `
        <div class="stbs-studio-sec">
            <div class="stbs-row" style="gap:6px;">
                <span class="stbs-mp-label">角色外观</span>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-mp-aifill">AI 填写</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-mp-vifill">识图填写</button>
            </div>
            <div class="stbs-grid-2 stbs-mp-fields">
                ${APPEARANCE_FIELDS.map((f) => `<input class="stbs-input" data-k="${f.key}" placeholder="${escapeHtml(f.label)} · ${escapeHtml(f.placeholder)}" value="${escapeHtml(appearance[f.key] || '')}" />`).join('')}
            </div>
        </div>
        <div class="stbs-studio-sec">
            <div class="stbs-row" style="gap:6px;">
                <span class="stbs-mp-label">情绪模板（${enabledCount}/${mp.templates.length}）</span>
                <div style="display:flex; gap:4px;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-mp-all">${enabledCount === mp.templates.length ? '全关' : '全选'}</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-mp-edit">${editTemplates ? '完成' : '编辑'}</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-mp-reset">重置</button>
                </div>
            </div>
            <div class="stbs-mp-chips"></div>
        </div>
        <div class="stbs-studio-sec">
            <label class="stbs-studio-field">
                <span class="stbs-field-copy"><span>画风词</span><span data-cp-slot></span></span>
                <textarea class="stbs-textarea stbs-mp-style" style="min-height:46px;">${escapeHtml(effStyle)}</textarea>
            </label>
            <div class="stbs-row" style="gap:8px; flex-wrap:wrap;">
                <select class="stbs-select stbs-mp-eng" style="width:auto; min-width:160px;">
                    ${profiles.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === defPid ? 'selected' : ''}>${escapeHtml(p.name)}${p.steps ? ` · ${Number(p.steps)} 步` : ''}</option>`).join('')}
                </select>
                <label class="stbs-toggle-row"><span class="stbs-toggle ${mp.autoPlace ? 'on' : ''}" data-act="autoplace"></span>自动放入对应情绪</label>
            </div>
        </div>
        <div class="stbs-row" style="justify-content:space-between; gap:6px;">
            <span class="stbs-muted stbs-mp-status"></span>
            <button type="button" class="stbs-btn stbs-btn-primary stbs-mp-run">开始生成 ${enabledCount} 张</button>
        </div>
    `;

    const readAppearance = () => {
        const out = {};
        body.querySelectorAll('.stbs-mp-fields input').forEach((inp) => {
            if (inp.value.trim()) out[inp.dataset.k] = inp.value.trim();
        });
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
        const flip = () => { tpl.enabled = tpl.enabled === false; saveSettings(); onRerenderPane(); };
        row.querySelector('.stbs-toggle').onclick = flip;
        row.querySelector('.stbs-mp-chip-name').onclick = flip;
        const ta = row.querySelector('textarea');
        if (ta) ta.onchange = () => { tpl.text = ta.value.trim() || tpl.text; saveSettings(); };
        chips.appendChild(row);
    });
    if (editTemplates) chips.classList.add('editing');

    body.querySelector('.stbs-mp-all').onclick = () => {
        const nextState = enabledCount !== mp.templates.length;
        mp.templates.forEach((t) => { t.enabled = nextState; });
        saveSettings(); onRerenderPane();
    };
    body.querySelector('.stbs-mp-edit').onclick = () => { editTemplates = !editTemplates; onRerenderPane(); };
    body.querySelector('.stbs-mp-reset').onclick = () => { resetPortraitTemplates(); onRerenderPane(); notify('已恢复默认模板'); };
    body.querySelector('.stbs-mp-style').onchange = (e) => { mp.style = e.target.value.trim(); saveSettings(); };
    body.querySelector('[data-act="autoplace"]').onclick = () => { mp.autoPlace = !mp.autoPlace; saveSettings(); onRerenderPane(); };

    const statusEl = body.querySelector('.stbs-mp-status');
    body.querySelector('[data-cp-slot]')?.appendChild(makeCopyIconButton({ getText: () => body.querySelector('.stbs-mp-style')?.value || '', notify, title: '复制画风词' }));
    const viBtn = body.querySelector('.stbs-mp-vifill');
    if (viBtn) viBtn.onclick = () => { try { onOpenVision?.('batch'); } catch (err) { console.error('[stbs vision] 打开失败', err); } };
    if (visionDraft && (visionDraft.appearance || visionDraft.style)) statusEl.textContent = '已填入识图草稿，点生成后生效';
    body.querySelector('.stbs-mp-aifill').onclick = async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true; statusEl.textContent = '正在读取角色资料…';
        try {
            const filled = await fillAppearanceWithAI(norm, displayName, genderText);
            body.querySelectorAll('.stbs-mp-fields input').forEach((inp) => {
                if (filled[inp.dataset.k]) inp.value = filled[inp.dataset.k];
            });
            ensureOv().appearance = readAppearance();
            saveSettings();
            statusEl.textContent = '已填写，可继续修改';
        } catch (err) {
            statusEl.textContent = `填写失败：${err.message}`;
        } finally {
            btn.disabled = false;
        }
    };

    body.querySelector('.stbs-mp-run').onclick = () => {
        const app = readAppearance();
        if (Object.keys(app).length === 0) return notify('请先填写角色外观，或点击 AI 填写', 'warning');
        const list = mp.templates.filter((t) => t.enabled !== false);
        if (list.length === 0) return notify('请至少开启一种情绪', 'warning');
        const target = ensureOv();
        target.appearance = app;
        const styleVal = body.querySelector('.stbs-mp-style')?.value.trim() || mp.style;
        target.avatarStyle = styleVal;
        saveSettings();
        const pid = body.querySelector('.stbs-mp-eng').value;
        const created = enqueueAvatarTasks(list.map((tpl) => ({
            targetKind: kind,
            targetProfileId: target.id || '',
            targetNorm: norm,
            targetName: displayName,
            slotId: tpl.id,
            slotLabel: tpl.name,
            autoPlace: mp.autoPlace,
            alsoSetMain: tpl.id === 'warm-affection',
            profileId: pid,
            prompt: buildMoodPortraitPrompt({ appearance: app, moodText: tpl.text, style: styleVal }),
            negativePrompt: mp.negative,
            skipHead: true,
            moodName: tpl.name,
        })));
        statusEl.textContent = `已加入后台队列（${created.length} 张），可随时关闭`;
        onEnqueued?.(created);
    };
}

export { buildMoodPortraitPrompt };
