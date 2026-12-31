/**
 * ST-BubbleSkin · 工作台「提示词」App 视图（P2b，D22 列表-检查器 + D23 视觉）
 * 左栏：功能任务列表（含子任务）；右栏：所选任务的提示词条目（启用 / 角色 / 正文 / 排序 / 删除）
 * 写回复用 ai-prompts.js 的 getTaskPromptEntries / saveTaskPromptEntries / resetTaskPromptEntries
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import {
    PROMPT_TASKS,
    getTaskPromptEntries,
    saveTaskPromptEntries,
    resetTaskPromptEntries,
} from './ai-prompts.js';
import { selectPromptTask, getActivePromptSelection, setActivePromptSub } from './ui-prompts.js';
import { WB_ICO, wbMoreHtml, wbSwHtml } from './ui-wb-kit.js';
import { attachWbSideResizer } from './ui-wb-kit.js';

const view = { moreOpen: false, narrowMain: false };

export function renderWorkbenchPromptsView(host, props = {}) {
    if (!host) return;
    const { notify = () => {} } = props;
    host.innerHTML = '';
    host.classList.add('has-wbv');
    const root = document.createElement('div');
    root.className = 'wbv';
    root.innerHTML = `
        <aside class="wbv-side">
            <div class="wbv-tabs" style="padding:10px 10px 6px;"><span class="wbv-note">功能任务</span></div>
            <div class="wbv-list" id="wbv-pr-list"></div>
            <div class="wbv-foot"><span class="wbv-note">修改自动保存</span></div>
        </aside>
        <section class="wbv-main" id="wbv-pr-main"></section>
    `;
    host.appendChild(root);
    attachWbSideResizer(root);
    const listEl = root.querySelector('#wbv-pr-list');
    const mainEl = root.querySelector('#wbv-pr-main');

    function selection() {
        const sel = getActivePromptSelection();
        const task = PROMPT_TASKS.find((t) => t.id === sel.taskId) || PROMPT_TASKS[0];
        const hasSubs = Array.isArray(task.subTasks) && task.subTasks.length > 0;
        const effectiveTaskId = hasSubs
            ? (task.subTasks.some((s) => s.id === sel.subId) ? sel.subId : task.subTasks[0].id)
            : task.id;
        return { task, hasSubs, effectiveTaskId };
    }

    function paintList() {
        const { task: curTask, hasSubs, effectiveTaskId } = selection();
        listEl.innerHTML = '';
        PROMPT_TASKS.forEach((t) => {
            const row = document.createElement('div');
            const active = t.id === curTask.id;
            row.className = `wbv-item ${active ? 'is-sel' : ''}`;
            row.dataset.tid = t.id;
            row.innerHTML = `
                <span class="wbv-item-txt">
                    <b class="wbv-item-name">${escapeHtml(t.label)}${t.subTasks?.length ? `<em class="wbch-tag">${t.subTasks.length}</em>` : ''}</b>
                    <small class="wbv-item-sub">${escapeHtml(t.vars || '')}</small>
                </span>
            `;
            row.onclick = () => {
                selectPromptTask(t.id);
                view.moreOpen = false;
                view.narrowMain = true;
                paint();
            };
            listEl.appendChild(row);
            if (active && hasSubs) {
                t.subTasks.forEach((st) => {
                    const sub = document.createElement('div');
                    sub.className = `wbv-item ${effectiveTaskId === st.id ? 'is-sel' : ''}`;
                    sub.style.cssText = 'padding-left:22px;';
                    sub.dataset.sid = st.id;
                    sub.innerHTML = `
                        <span class="wbv-item-txt"><b class="wbv-item-name" style="font-weight:500;">${escapeHtml(st.label)}</b></span>
                    `;
                    sub.onclick = () => { setActivePromptSub(st.id); view.moreOpen = false; view.narrowMain = true; paint(); };
                    listEl.appendChild(sub);
                });
            }
        });
    }

    function paintMain() {
        const { task, hasSubs, effectiveTaskId } = selection();
        const entries = getTaskPromptEntries(effectiveTaskId);
        const subLabel = hasSubs ? (task.subTasks.find((x) => x.id === effectiveTaskId)?.label || '') : '';
        mainEl.innerHTML = `
            <div class="wbch-head">
                <button type="button" class="wbch-back" data-act="back" aria-label="返回列表">${WB_ICO.chevL}</button>
                <div class="wbch-head-txt">
                    <div class="wbch-head-name">
                        <b>${escapeHtml(task.label)}${subLabel ? ` · ${escapeHtml(subLabel)}` : ''}</b>
                        <em class="wbch-tag">${entries.length} 条</em>
                    </div>
                    <div class="wbch-head-sub">可用变量：${escapeHtml(task.vars || '无')}</div>
                </div>
                <div class="wbch-head-acts">
                    <button type="button" class="wbch-primary" data-act="add">${WB_ICO.plus} 添加条目</button>
                    ${wbMoreHtml([{ act: 'reset', label: '恢复默认提示词' }], view.moreOpen, 'wbv-pr-more')}
                </div>
            </div>
            <div class="wbv-list" id="wbv-pr-entries" style="padding:0; gap:8px; overflow:visible;"></div>
        `;
        const listBox = mainEl.querySelector('#wbv-pr-entries');
        if (!entries.length) {
            listBox.innerHTML = '<div class="wbv-empty">该任务没有提示词条目</div>';
        }
        entries.forEach((entry, idx) => {
            const card = document.createElement('div');
            card.className = `wbv-card ${entry.enabled === false ? 'is-off' : ''}`;
            card.style.opacity = entry.enabled === false ? '0.6' : '';
            card.dataset.idx = String(idx);
            card.innerHTML = `
                <div class="wbv-card-t">
                    <span class="wbv-chip-row">
                        ${wbSwHtml(entry.enabled !== false, 'data-en', entry.enabled !== false ? '已启用' : '已停用')}
                        <span class="wbv-note">第 ${idx + 1} 条</span>
                        <span class="wbv-seg" role="tablist" style="margin-left:4px;">
                            <button type="button" class="wbv-seg-btn ${entry.role === 'system' ? 'is-active' : ''}" data-role="system">system</button>
                            <button type="button" class="wbv-seg-btn ${entry.role !== 'system' ? 'is-active' : ''}" data-role="user">user</button>
                        </span>
                    </span>
                    <span class="wbv-actions">
                        ${idx > 0 ? '<button type="button" class="wbv-iconbtn" data-up title="上移">↑</button>' : ''}
                        ${entries.length > 1 ? '<button type="button" class="wbv-iconbtn wbv-danger" data-del title="删除">×</button>' : ''}
                    </span>
                </div>
                <textarea class="stbs-textarea wbv-textarea" data-ta placeholder="输入提示词内容">${escapeHtml(entry.content || '')}</textarea>
            `;
            const persist = () => saveTaskPromptEntries(effectiveTaskId, entries);
            card.querySelector('[data-en]').onclick = (e) => {
                entry.enabled = entry.enabled === false;
                e.currentTarget.classList.toggle('is-on', entry.enabled);
                e.currentTarget.setAttribute('aria-checked', String(entry.enabled));
                card.style.opacity = entry.enabled ? '' : '0.6';
                persist();
            };
            card.querySelectorAll('[data-role]').forEach((b) => {
                b.onclick = () => {
                    entry.role = b.dataset.role;
                    card.querySelectorAll('[data-role]').forEach((x) => x.classList.toggle('is-active', x === b));
                    persist();
                };
            });
            card.querySelector('[data-ta]').onchange = (e) => { entry.content = e.target.value; persist(); };
            card.querySelector('[data-up]')?.addEventListener('click', () => {
                const tmp = entries[idx - 1]; entries[idx - 1] = entries[idx]; entries[idx] = tmp;
                persist(); paintMain();
            });
            card.querySelector('[data-del]')?.addEventListener('click', (e) => {
                bindSoftConfirm(e.currentTarget, () => {
                    entries.splice(idx, 1);
                    persist(); paintMain();
                });
            });
            listBox.appendChild(card);
        });

        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'more') return;
            if (act === 'back') el.onclick = () => { view.moreOpen = false; view.narrowMain = false; paint(); };
            if (act === 'add') el.onclick = () => {
                entries.push({ id: `usr-${Date.now().toString(36)}`, role: 'user', enabled: true, content: '' });
                saveTaskPromptEntries(effectiveTaskId, entries);
                paintMain();
                const tas = mainEl.querySelectorAll('[data-ta]');
                tas[tas.length - 1]?.focus();
            };
            if (act === 'reset') el.onclick = () => {
                view.moreOpen = false;
                resetTaskPromptEntries(effectiveTaskId);
                paint();
                notify(`已恢复「${task.label}${subLabel ? ' · ' + subLabel : ''}」默认提示词`);
            };
        });
        mainEl.querySelector('#wbv-pr-more-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            view.moreOpen = !view.moreOpen;
            const menu = mainEl.querySelector('#wbv-pr-more');
            if (menu) menu.hidden = !view.moreOpen;
            e.currentTarget.setAttribute('aria-expanded', String(view.moreOpen));
        });
    }

    function paint() {
        const narrow = (root.clientWidth || host.clientWidth || 999) < 560;
        const enteringNarrow = narrow && view._narrow !== true;
        view._narrow = narrow;
        if (enteringNarrow) view.narrowMain = false;
        root.classList.toggle('is-narrow', narrow);
        root.classList.toggle('has-sel', narrow && view.narrowMain);
        paintList();
        paintMain();
    }

    if (typeof ResizeObserver !== 'undefined') {
        try {
            if (host.__wbvPrRO) host.__wbvPrRO.disconnect();
            let last = null;
            const ro = new ResizeObserver(() => {
                const n = (root.clientWidth || 0) < 560;
                if (n === last) return;
                last = n;
                paint();
            });
            ro.observe(root);
            host.__wbvPrRO = ro;
        } catch { /* ignore */ }
    }
    paint();
}
