/**
 * ST-BubbleSkin · AI 助手 -> 提示词（全功能 system / user 提示词条目增删改与恢复默认）
 */

import { escapeHtml } from './utils.js';
import {
    PROMPT_TASKS,
    getTaskPromptEntries,
    saveTaskPromptEntries,
    resetTaskPromptEntries,
} from './ai-prompts.js';

let activePromptTask = 'avatarPrompt';
let activeAvatarSub = 'avatarPromptNatural';

export function renderAiPromptsSub(body, { notify, renderModalContent }) {
    const taskMeta = PROMPT_TASKS.find((t) => t.id === activePromptTask) || PROMPT_TASKS[0];
    activePromptTask = taskMeta.id;
    const hasSubs = Array.isArray(taskMeta.subTasks) && taskMeta.subTasks.length > 0;
    const effectiveTaskId = hasSubs
        ? (taskMeta.subTasks.some((s) => s.id === activeAvatarSub) ? activeAvatarSub : taskMeta.subTasks[0].id)
        : activePromptTask;
    const entries = getTaskPromptEntries(effectiveTaskId);

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>功能提示词</span>
            <div style="display:flex; gap:6px;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-pr-add">+ 添加条目</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-pr-reset">恢复默认</button>
            </div>
        </div>
        <div class="stbs-row" style="gap:8px; flex-wrap:wrap;">
            <select class="stbs-select" id="stbs-pr-select" style="flex:1; min-width:150px; max-width:240px;">
                ${PROMPT_TASKS.map((t) => `<option value="${t.id}" ${t.id === activePromptTask ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
            </select>
            ${hasSubs ? `<div class="stbs-seg-groove" id="stbs-pr-subtabs">${taskMeta.subTasks.map((st) => `<button type="button" class="${st.id === effectiveTaskId ? 'active' : ''}" data-sid="${st.id}">${escapeHtml(st.label)}</button>`).join('')}</div>` : ''}
        </div>
        <div class="stbs-muted">可用变量：${escapeHtml(taskMeta.vars)}</div>
        <div id="stbs-pr-list" style="display:flex; flex-direction:column; gap:8px;"></div>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-pr-select').onchange = (e) => {
        activePromptTask = e.target.value;
        renderModalContent();
    };
    card.querySelectorAll('#stbs-pr-subtabs button').forEach((btn) => {
        btn.onclick = () => { activeAvatarSub = btn.dataset.sid; renderModalContent(); };
    });

    const listEl = card.querySelector('#stbs-pr-list');
    const persist = () => saveTaskPromptEntries(effectiveTaskId, entries);

    entries.forEach((entry, idx) => {
        const box = document.createElement('div');
        box.className = 'stbs-rule-item';
        box.innerHTML = `
            <div class="stbs-row">
                <div style="display:flex; align-items:center; gap:8px;">
                    <input type="checkbox" class="stbs-pr-en" ${entry.enabled !== false ? 'checked' : ''} aria-label="启用" />
                    <select class="stbs-select stbs-pr-role" style="width:auto; min-width:96px; padding:4px 8px;">
                        <option value="system" ${entry.role === 'system' ? 'selected' : ''}>system</option>
                        <option value="user" ${entry.role !== 'system' ? 'selected' : ''}>user</option>
                    </select>
                </div>
                <div style="display:flex; gap:5px;">
                    ${idx > 0 ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-pr-up">上移</button>' : ''}
                    ${entries.length > 1 ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-pr-del">删除</button>' : ''}
                </div>
            </div>
            <textarea class="stbs-textarea stbs-pr-ta" style="min-height:82px;">${escapeHtml(entry.content || '')}</textarea>
        `;
        box.querySelector('.stbs-pr-en').onchange = (e) => { entry.enabled = e.target.checked; persist(); };
        box.querySelector('.stbs-pr-role').onchange = (e) => { entry.role = e.target.value; persist(); };
        box.querySelector('.stbs-pr-ta').onchange = (e) => { entry.content = e.target.value; persist(); };
        const upBtn = box.querySelector('.stbs-pr-up');
        if (upBtn) {
            upBtn.onclick = () => {
                const tmp = entries[idx - 1];
                entries[idx - 1] = entries[idx];
                entries[idx] = tmp;
                persist(); renderModalContent();
            };
        }
        const delBtn = box.querySelector('.stbs-pr-del');
        if (delBtn) {
            delBtn.onclick = () => {
                entries.splice(idx, 1);
                persist(); renderModalContent();
            };
        }
        listEl.appendChild(box);
    });

    card.querySelector('#stbs-pr-add').onclick = () => {
        entries.push({ id: `usr-${Date.now().toString(36)}`, role: 'user', enabled: true, content: '' });
        persist(); renderModalContent();
    };
    card.querySelector('#stbs-pr-reset').onclick = () => {
        resetTaskPromptEntries(effectiveTaskId);
        renderModalContent();
        const subLabel = hasSubs ? ` · ${taskMeta.subTasks.find((x) => x.id === effectiveTaskId)?.label || ''}` : '';
        notify(`已恢复「${taskMeta.label}${subLabel}」默认提示词`);
    };
}
