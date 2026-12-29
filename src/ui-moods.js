/**
 * ST-BubbleSkin · 角色 -> 心情色标（AI 批量分桶可微调确认 + 自定义情绪色系 + 10 大情绪色系）
 */

import { escapeHtml } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import {
    getMoodBuckets,
    normalizeMood,
    createCustomMoodBucket,
    deleteCustomMoodBucket,
    classifyMoodsWithAI,
} from './palettes.js';

let aiMoodDrafts = [];

export function renderCharsMoodSub(body, { mode, notify, onRerenderAll, renderModalContent }) {
    const s = getSettings();
    const buckets = getMoodBuckets();
    const overrides = s.moodOverrides || {};

    // 1) 手动映射 + AI 批量分桶
    const mapCard = document.createElement('div');
    mapCard.className = 'stbs-card';
    mapCard.innerHTML = `
        <div class="stbs-card-title"><span>自定义映射</span></div>
        <div class="stbs-row">
            <input class="stbs-input" id="stbs-mood-word" placeholder="输入单个或多个心情词（逗号/顿号分隔）" style="flex:1; min-width:160px;" />
            <select class="stbs-select" id="stbs-mood-bucket" style="width:auto; min-width:116px;">
                ${buckets.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
            </select>
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-mood-add">添加</button>
            <button type="button" class="stbs-btn" id="stbs-mood-ai">AI 分桶</button>
        </div>
        <div id="stbs-mood-ai-status" class="stbs-muted"></div>
        <div id="stbs-mood-ai-draft" style="display:none; flex-direction:column; gap:6px;"></div>
        <div id="stbs-mood-list" style="display:flex; flex-direction:column; gap:6px;"></div>
    `;
    body.appendChild(mapCard);

    const statusEl = mapCard.querySelector('#stbs-mood-ai-status');
    const draftBox = mapCard.querySelector('#stbs-mood-ai-draft');

    const paintAiDrafts = () => {
        if (aiMoodDrafts.length === 0) { draftBox.style.display = 'none'; draftBox.innerHTML = ''; return; }
        draftBox.style.display = 'flex';
        draftBox.innerHTML = `
            <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:8px;">
                <div class="stbs-row">
                    <b>AI 分桶结果（可调整）</b>
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-md-apply">确认应用</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-md-clear">取消</button>
                    </div>
                </div>
                <div style="display:flex; flex-direction:column; gap:6px;" id="stbs-md-rows">
                    ${aiMoodDrafts.map((it, idx) => `
                        <div class="stbs-row">
                            <b>${escapeHtml(it.word)}</b>
                            <select class="stbs-select stbs-md-sel" data-idx="${idx}" style="width:auto; min-width:130px;">
                                ${buckets.map((b) => `<option value="${escapeHtml(b.id)}" ${it.bucketId === b.id ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
                            </select>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
        draftBox.querySelectorAll('.stbs-md-sel').forEach((sel) => {
            sel.onchange = () => { aiMoodDrafts[Number(sel.dataset.idx)].bucketId = sel.value; };
        });
        draftBox.querySelector('#stbs-md-clear').onclick = () => { aiMoodDrafts = []; paintAiDrafts(); };
        draftBox.querySelector('#stbs-md-apply').onclick = () => {
            const cur = getSettings();
            if (!cur.moodOverrides) cur.moodOverrides = {};
            aiMoodDrafts.forEach((it) => { cur.moodOverrides[it.word] = it.bucketId; });
            const count = aiMoodDrafts.length;
            aiMoodDrafts = [];
            saveSettings(); onRerenderAll(); renderModalContent();
            notify(`已应用 ${count} 条映射`, 'success');
        };
    };
    paintAiDrafts();

    mapCard.querySelector('#stbs-mood-add').onclick = () => {
        const raw = mapCard.querySelector('#stbs-mood-word').value;
        const words = raw.split(/[,，、;；|\r\n]+/).map((x) => normalizeMood(x)).filter(Boolean);
        if (words.length === 0) return notify('请输入心情词', 'warning');
        const bid = mapCard.querySelector('#stbs-mood-bucket').value;
        const cur = getSettings();
        words.forEach((w) => { cur.moodOverrides[w] = bid; });
        saveSettings(); onRerenderAll(); renderModalContent();
    };
    mapCard.querySelector('#stbs-mood-ai').onclick = async (e) => {
        const raw = mapCard.querySelector('#stbs-mood-word').value;
        const btn = e.currentTarget;
        btn.disabled = true; statusEl.textContent = '分类中…';
        try {
            aiMoodDrafts = await classifyMoodsWithAI(raw);
            statusEl.textContent = '';
            paintAiDrafts();
        } catch (err) {
            statusEl.textContent = `分类失败：${err.message}`;
        } finally {
            btn.disabled = false;
        }
    };

    const listEl = mapCard.querySelector('#stbs-mood-list');
    const entries = Object.entries(overrides);
    if (entries.length === 0) {
        listEl.innerHTML = '<div class="stbs-muted">暂无自定义映射</div>';
    } else {
        entries.forEach(([word, bid]) => {
            const b = buckets.find((x) => x.id === bid);
            const row = document.createElement('div');
            row.className = 'stbs-row stbs-rule-item';
            row.innerHTML = `
                <span><b>${escapeHtml(word)}</b> → ${escapeHtml(b ? b.name : bid)}</span>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger">删除</button>
            `;
            row.querySelector('button').onclick = () => {
                delete getSettings().moodOverrides[word];
                saveSettings(); onRerenderAll(); renderModalContent();
            };
            listEl.appendChild(row);
        });
    }

    // 2) 情绪色系一览 + 新建自定义情绪色系
    const infoCard = document.createElement('div');
    infoCard.className = 'stbs-card';
    infoCard.innerHTML = `
        <div class="stbs-card-title">
            <span>情绪色系（${buckets.length}）</span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-cmood-open">+ 新建色系</button>
        </div>
        <div id="stbs-cmood-slot"></div>
        <div class="stbs-grid-2">
            ${buckets.map((b) => {
                const c = b[mode] || b.dark;
                return `
                    <div class="stbs-palette-item">
                        <div class="stbs-row">
                            <span class="stbs-mood" style="--stbs-mood-bg:${escapeHtml(c.bg)};--stbs-mood-border:${escapeHtml(c.border)};--stbs-mood-text:${escapeHtml(c.text)};">${escapeHtml(b.name)}</span>
                            ${!b.isBuiltin ? `<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-cmood-del" data-id="${escapeHtml(b.id)}">删除</button>` : ''}
                        </div>
                        <div class="stbs-muted">${escapeHtml((b.keywords || []).slice(0, 8).join('、') || '自定义情绪')}</div>
                    </div>
                `;
            }).join('')}
        </div>
    `;
    body.appendChild(infoCard);

    infoCard.querySelectorAll('.stbs-cmood-del').forEach((btn) => {
        btn.onclick = () => { deleteCustomMoodBucket(btn.dataset.id); onRerenderAll(); renderModalContent(); notify('已删除情绪色系'); };
    });
    infoCard.querySelector('#stbs-cmood-open').onclick = () => {
        const slot = infoCard.querySelector('#stbs-cmood-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        slot.innerHTML = `
            <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:8px;">
                <div class="stbs-row">
                    <input class="stbs-input" id="cm-name" placeholder="色系名称，如：微醺" style="flex:1;" />
                    <input type="color" id="cm-color" value="#d946ef" style="width:40px; height:34px; border:none; background:none; cursor:pointer;" />
                </div>
                <input class="stbs-input" id="cm-kw" placeholder="触发关键词（逗号分隔，选填）" />
                <div style="display:flex; gap:6px;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="cm-save">保存</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="cm-cancel">取消</button>
                </div>
            </div>
        `;
        slot.querySelector('#cm-cancel').onclick = () => { slot.innerHTML = ''; };
        slot.querySelector('#cm-save').onclick = () => {
            try {
                createCustomMoodBucket({
                    name: slot.querySelector('#cm-name').value,
                    accentHex: slot.querySelector('#cm-color').value,
                    keywords: slot.querySelector('#cm-kw').value,
                });
                onRerenderAll(); renderModalContent();
                notify('已新增情绪色系', 'success');
            } catch (err) {
                notify(err.message, 'error');
            }
        };
    };
}
