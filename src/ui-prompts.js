/**
 * ST-BubbleSkin · AI 助手 -> 提示词（全功能 system / user 提示词条目增删改与恢复默认）
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { makeCopyIconButton } from './ui-copy-btn.js';
import {
    PROMPT_TASKS,
    getTaskPromptEntries,
    saveTaskPromptEntries,
    resetTaskPromptEntries,
} from './ai-prompts.js';

const ICO_CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

let activePromptTask = 'avatarPrompt';
let activeAvatarSub = 'avatarPromptNatural';
let menuOpen = false;

export function selectPromptTask(taskId) {
    if (taskId && PROMPT_TASKS.some((t) => t.id === taskId)) {
        activePromptTask = taskId;
        menuOpen = false;
    }
}

export function getActivePromptSelection() {
    return { taskId: activePromptTask, subId: activeAvatarSub };
}

export function setActivePromptSub(subId) {
    if (subId) activeAvatarSub = subId;
}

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
        <div class="stbs-row" style="gap:8px; flex-wrap:wrap; align-items:center;">
            <div class="stbs-cselect ${menuOpen ? 'open' : ''}" id="stbs-pr-cselect">
                <button type="button" class="stbs-cselect-btn" id="stbs-pr-trigger">
                    <span>${escapeHtml(taskMeta.label)}</span>
                    ${ICO_CHEV}
                </button>
                <div class="stbs-cselect-menu" id="stbs-pr-menu">
                    ${PROMPT_TASKS.map((t) => `<button type="button" class="stbs-cselect-opt ${t.id === activePromptTask ? 'active' : ''}" data-tid="${t.id}"><span>${escapeHtml(t.label)}</span>${t.id === activePromptTask ? '<i>✓</i>' : ''}</button>`).join('')}
                </div>
            </div>
            ${hasSubs ? `<div class="stbs-seg-groove" id="stbs-pr-subtabs">${taskMeta.subTasks.map((st) => `<button type="button" class="${st.id === effectiveTaskId ? 'active' : ''}" data-sid="${st.id}">${escapeHtml(st.label)}</button>`).join('')}</div>` : ''}
        </div>
        <div class="stbs-muted">可用变量：${escapeHtml(taskMeta.vars)}</div>
        <div id="stbs-pr-list" style="display:flex; flex-direction:column; gap:8px;"></div>
    `;
    body.appendChild(card);

    const csWrap = card.querySelector('#stbs-pr-cselect');
    const triggerBtn = card.querySelector('#stbs-pr-trigger');
    const closeMenu = () => {
        if (!menuOpen) return;
        menuOpen = false;
        csWrap.classList.remove('open');
        document.removeEventListener('click', onDocClick);
    };
    const onDocClick = (ev) => {
        if (!csWrap.contains(ev.target)) closeMenu();
    };
    if (menuOpen) setTimeout(() => document.addEventListener('click', onDocClick), 0);

    triggerBtn.onclick = (e) => {
        e.stopPropagation();
        menuOpen = !menuOpen;
        csWrap.classList.toggle('open', menuOpen);
        if (menuOpen) setTimeout(() => document.addEventListener('click', onDocClick), 0);
        else document.removeEventListener('click', onDocClick);
    };
    card.querySelectorAll('#stbs-pr-menu .stbs-cselect-opt').forEach((opt) => {
        opt.onclick = (e) => {
            e.stopPropagation();
            menuOpen = false;
            document.removeEventListener('click', onDocClick);
            activePromptTask = opt.dataset.tid;
            renderModalContent();
        };
    });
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
                    <span class="stbs-toggle stbs-pr-en ${entry.enabled !== false ? 'on' : ''}" role="switch" aria-checked="${entry.enabled !== false}" title="${entry.enabled !== false ? '已启用' : '已停用'}"></span>
                    <select class="stbs-select stbs-pr-role" style="width:auto; min-width:96px; padding:4px 8px;">
                        <option value="system" ${entry.role === 'system' ? 'selected' : ''}>system</option>
                        <option value="user" ${entry.role !== 'system' ? 'selected' : ''}>user</option>
                    </select>
                </div>
                <div style="display:flex; gap:5px; align-items:center;">
                    <span data-cp-slot></span>
                    ${idx > 0 ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-pr-up">上移</button>' : ''}
                    ${entries.length > 1 ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-pr-del">删除</button>' : ''}
                </div>
            </div>
            <textarea class="stbs-textarea stbs-pr-ta" style="min-height:82px;">${escapeHtml(entry.content || '')}</textarea>
        `;
        box.classList.toggle('is-off', entry.enabled === false);
        box.querySelector('.stbs-pr-en').onclick = (e) => {
            entry.enabled = entry.enabled === false;
            e.currentTarget.classList.toggle('on', entry.enabled);
            e.currentTarget.setAttribute('aria-checked', String(entry.enabled));
            box.classList.toggle('is-off', !entry.enabled);
            persist();
        };
        box.querySelector('.stbs-pr-role').onchange = (e) => { entry.role = e.target.value; persist(); };
        box.querySelector('.stbs-pr-ta').onchange = (e) => { entry.content = e.target.value; persist(); };
        box.querySelector('[data-cp-slot]')?.appendChild(makeCopyIconButton({ getText: () => box.querySelector('.stbs-pr-ta').value, notify, title: '复制提示词' }));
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
            bindSoftConfirm(delBtn, () => {
                entries.splice(idx, 1);
                persist(); renderModalContent();
            });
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
