/**
 * ST-BubbleSkin · 工作台「提示词」App 视图（P2b，D22 列表-检查器 + D23 视觉）
 * 左栏：功能任务列表（含子任务）；右栏：所选任务的提示词条目（启用 / 角色 / 正文 / 排序 / 删除）
 * 写回复用 ai-prompts.js 的 getTaskPromptEntries / saveTaskPromptEntries / resetTaskPromptEntries
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { makeCopyIconButton } from './ui-copy-btn.js';
import {
    PROMPT_TASKS,
    getTaskPromptEntries,
    saveTaskPromptEntries,
    resetTaskPromptEntries,
} from './ai-prompts.js';
import { selectPromptTask, getActivePromptSelection, setActivePromptSub } from './ui-prompts.js';
import { WB_ICO, wbMoreHtml, wbSwHtml, wbHeadHtml, wbEmptyTextHtml, createWbListInspectorShell, wbGuardScroll } from './ui-wb-kit.js';

const view = { moreOpen: false, narrowMain: false, scope: 'bs', llTaskId: '' };

export function renderWorkbenchPromptsView(host, props = {}) {
    if (!host) return;
    const { notify = () => {} } = props;
    host.innerHTML = '';
    host.classList.add('has-wbv');
    const root = document.createElement('div');
    root.className = 'wbv';
    root.innerHTML = `
        <aside class="wbv-side">
            <div class="wbv-tabs" style="padding:10px 10px 6px;">
                <span class="wbv-note">功能任务</span>
                <span class="wbv-seg" id="wbv-pr-scope" style="margin-left:auto;">
                    <button type="button" class="wbv-seg-btn ${view.scope === 'bs' ? 'is-active' : ''}" data-scope="bs">气泡美化</button>
                    <button type="button" class="wbv-seg-btn ${view.scope === 'll' ? 'is-active' : ''}" data-scope="ll">LifeLink</button>
                </span>
            </div>
            <div class="wbv-list" id="wbv-pr-list"></div>
            <div class="wbv-foot"><span class="wbv-note">修改自动保存</span></div>
        </aside>
        <section class="wbv-main" id="wbv-pr-main"></section>
    `;
    host.appendChild(root);
    const scopeEl = root.querySelector('#wbv-pr-scope');
    const listEl = root.querySelector('#wbv-pr-list');
    const mainEl = root.querySelector('#wbv-pr-main');
    // 双装提示词桥接方法挂在 STLifeLinkBridge 上（BubbleSkin 自身 bridge 不代理提示词接口）
    const bridge = () => (typeof window !== 'undefined' ? (window.STLifeLinkBridge || window.STBubbleSkinBridge) : null);
    const hasLl = () => Boolean(bridge()?.ready && typeof bridge().getLinkPromptEntries === 'function');
    if (scopeEl && !hasLl()) scopeEl.style.display = 'none';
    scopeEl?.querySelectorAll('[data-scope]').forEach((b) => {
        b.onclick = () => {
            view.scope = b.dataset.scope;
            view.moreOpen = false; view.narrowMain = false;
            scopeEl.querySelectorAll('[data-scope]').forEach((x) => x.classList.toggle('is-active', x === b));
            paint();
        };
    });
    const shell = createWbListInspectorShell({
        root, host, view, paint: () => paint(), roKey: '__wbvPrRO',
        resetOnNarrow: () => { view.narrowMain = false; },
    });
    shell.mount();
    function tasks() {
        if (view.scope === 'll' && hasLl()) {
            const list = bridge().listLinkPromptTasks?.() || [];
            return list.map((t) => ({ id: t.id, label: t.label, vars: '' }));
        }
        return PROMPT_TASKS;
    }
    function entriesOf(id) {
        if (view.scope === 'll' && hasLl()) return bridge().getLinkPromptEntries(id) || [];
        return getTaskPromptEntries(id);
    }
    function persistOf(id, entries) {
        if (view.scope === 'll' && hasLl()) return bridge().saveLinkPromptEntries(id, entries);
        return saveTaskPromptEntries(id, entries);
    }
    function resetOf(id) {
        if (view.scope === 'll' && hasLl()) return bridge().resetLinkPromptEntries(id);
        return resetTaskPromptEntries(id);
    }
    function selection() {
        const sel = getActivePromptSelection();
        const list = tasks();
        const pickedId = view.scope === 'll' ? (view.llTaskId || list[0]?.id) : sel.taskId;
        const task = list.find((t) => t.id === pickedId) || list[0];
        const hasSubs = Array.isArray(task.subTasks) && task.subTasks.length > 0;
        const effectiveTaskId = hasSubs
            ? (task.subTasks.some((s) => s.id === sel.subId) ? sel.subId : task.subTasks[0].id)
            : task.id;
        return { task, hasSubs, effectiveTaskId };
    }

    function paintList() {
        const { task: curTask, hasSubs, effectiveTaskId } = selection();
        wbGuardScroll(listEl);
        listEl.innerHTML = '';
        tasks().forEach((t) => {
            const row = document.createElement('div');
            const active = t.id === curTask.id;
            row.className = `wbv-item ${active ? 'is-sel' : ''}`;
            row.dataset.tid = t.id;
            row.innerHTML = `
                <span class="wbv-item-txt">
                    <b class="wbv-item-name">${escapeHtml(t.label)}${t.subTasks?.length ? `<em class="wbch-tag">${t.subTasks.length}</em>` : ''}</b>
                </span>
            `;
            row.onclick = () => {
                if (view.scope === 'll') view.llTaskId = t.id; else selectPromptTask(t.id);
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
        const entries = entriesOf(effectiveTaskId);
        const subLabel = hasSubs ? (task.subTasks.find((x) => x.id === effectiveTaskId)?.label || '') : '';
        mainEl.innerHTML = `
            ${wbHeadHtml({
                back: true,
                name: `
                        <b>${escapeHtml(task.label)}${subLabel ? ` · ${escapeHtml(subLabel)}` : ''}</b>
                        <em class="wbch-tag">${entries.length} 条</em>
                    `,
                sub: `${view.scope === 'll' ? 'LifeLink 任务提示词' : '气泡美化任务提示词'} · 可用变量：${escapeHtml(task.vars || '无')}`,
                acts: `
                    <button type="button" class="wbch-primary" data-act="add">${WB_ICO.plus} 添加条目</button>
                    ${wbMoreHtml([{ act: 'reset', label: '恢复默认提示词' }], view.moreOpen, 'wbv-pr-more')}
                `,
            })}
            <div class="wbv-list" id="wbv-pr-entries" style="padding:0; gap:8px; overflow:visible;"></div>
        `;
        const listBox = mainEl.querySelector('#wbv-pr-entries');
        if (!entries.length) {
            listBox.innerHTML = wbEmptyTextHtml('该任务没有提示词条目');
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
                        <span data-cp-slot></span>
                        ${idx > 0 ? '<button type="button" class="wbv-iconbtn" data-up title="上移">↑</button>' : ''}
                        ${entries.length > 1 ? '<button type="button" class="wbv-iconbtn wbv-danger" data-del title="删除">×</button>' : ''}
                    </span>
                </div>
                <textarea class="stbs-textarea wbv-textarea" data-ta placeholder="输入提示词内容">${escapeHtml(entry.content || '')}</textarea>
            `;
            const persist = () => persistOf(effectiveTaskId, entries);
            card.querySelector('[data-cp-slot]')?.appendChild(makeCopyIconButton({ getText: () => card.querySelector('[data-ta]').value, notify: props.notify, title: '复制提示词' }));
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
            const delBtn = card.querySelector('[data-del]');
            if (delBtn) bindSoftConfirm(delBtn, () => {
                entries.splice(idx, 1);
                persist(); paintMain();
            });
            listBox.appendChild(card);
        });

        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'more') return;
            if (act === 'back') el.onclick = () => { view.moreOpen = false; view.narrowMain = false; paint(); };
            if (act === 'add') el.onclick = () => {
                entries.push({ id: `usr-${Date.now().toString(36)}`, role: 'user', enabled: true, content: '' });
                persistOf(effectiveTaskId, entries);
                paintMain();
                const tas = mainEl.querySelectorAll('[data-ta]');
                tas[tas.length - 1]?.focus();
            };
            if (act === 'reset') el.onclick = () => {
                view.moreOpen = false;
                resetOf(effectiveTaskId);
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
        const { narrow } = shell.begin();
        shell.end(narrow, narrow && view.narrowMain);
        paintList();
        paintMain();
    }

    paint();
}
