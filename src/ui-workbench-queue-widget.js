/**
 * ST-BubbleSkin · 工作台右下角队列挂件（P1b）
 * - 纯视图层：数据全部来自 avatar-queue.js 的 subscribeAvatarQueue / getAvatarQueueSnapshot 与既有动作
 * - 收起为带进度的胶囊；展开为任务列表（进度条 / 跳过当前 / 全部终止 / 重试 / 重 Roll / 移除 / 在相簿中显示）
 * - 新任务只闪徽标不抢焦点；空闲自动收起；展开态持久化到 workspace.queue.collapsed
 */

import { escapeHtml } from './utils.js';
import { getWorkspace, updateWorkspace } from './workspace-store.js';
import {
    getAvatarQueueSnapshot,
    subscribeAvatarQueue,
    skipCurrentAvatarTask,
    abortAllAvatarTasks,
    retryAvatarTask,
    cancelAvatarTask,
    removeAvatarTask,
    clearCompletedAvatarTasks,
} from './avatar-queue.js';

function statusInfo(it) {
    if (it.status === 'running') return { cls: 'is-running', text: it.progressPct ? `${it.progressPct}%` : '生成中' };
    if (it.status === 'queued') return { cls: 'is-queued', text: '排队' };
    if (it.status === 'success') return { cls: 'is-ok', text: '成功' };
    if (it.status === 'aborted') return { cls: 'is-abort', text: it.errorCode || '已终止' };
    return { cls: 'is-err', text: it.errorCode || '异常' };
}

function isActive(it) {
    return it.status === 'running' || it.status === 'queued';
}

/**
 * 挂载队列挂件到工作台根；返回销毁函数。
 */
export function mountQueueWidget(root, { onShowInAlbum } = {}) {
    if (!root) return () => {};
    const el = document.createElement('div');
    el.className = 'stbs-wb-qw';
    el.id = 'stbs-wb-queue-widget';
    el.innerHTML = `
        <button type="button" class="stbs-wb-qw-capsule" id="stbs-wb-qw-toggle" aria-expanded="false" title="头像生成队列">
            <span class="stbs-wb-qw-dot" aria-hidden="true"></span>
            <span class="stbs-wb-qw-cap-text">队列</span>
            <span class="stbs-wb-qw-cap-count"></span>
            <span class="stbs-wb-qw-cap-bar" aria-hidden="true"><i></i></span>
        </button>
        <div class="stbs-wb-qw-panel" id="stbs-wb-qw-panel" hidden>
            <div class="stbs-wb-qw-head">
                <b class="stbs-wb-qw-title">头像队列</b>
                <div class="stbs-wb-qw-head-acts">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-qact="skip" hidden>跳过当前</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger" data-qact="abort" hidden>全部终止</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-qact="clear" hidden>清理已结束</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-qact="collapse" title="收起">收起</button>
                </div>
            </div>
            <div class="stbs-wb-qw-bar" aria-hidden="true"><i></i></div>
            <div class="stbs-wb-qw-list" id="stbs-wb-qw-list"></div>
        </div>
    `;
    root.appendChild(el);

    const capsule = el.querySelector('#stbs-wb-qw-toggle');
    const panel = el.querySelector('#stbs-wb-qw-panel');
    const listEl = el.querySelector('#stbs-wb-qw-list');
    const capText = el.querySelector('.stbs-wb-qw-cap-text');
    const capCount = el.querySelector('.stbs-wb-qw-cap-count');
    const capBar = el.querySelector('.stbs-wb-qw-cap-bar i');
    const barEl = el.querySelector('.stbs-wb-qw-bar i');
    const titleEl = el.querySelector('.stbs-wb-qw-title');
    const btnSkip = el.querySelector('[data-qact="skip"]');
    const btnAbort = el.querySelector('[data-qact="abort"]');
    const btnClear = el.querySelector('[data-qact="clear"]');

    let collapsed = getWorkspace().queue?.collapsed !== false;
    let signature = '';
    let wasActive = false;
    let idleTimer = null;
    let destroyed = false;

    function paintCollapsed() {
        panel.hidden = collapsed;
        el.classList.toggle('is-expanded', !collapsed);
        capsule.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }

    function setCollapsed(next, { persist = true } = {}) {
        collapsed = Boolean(next);
        paintCollapsed();
        if (persist) {
            try { updateWorkspace({ queue: { collapsed } }); } catch { /* ignore */ }
        }
    }

    function renderList(snap) {
        const records = snap.records || [];
        const sig = records.map((r) => `${r.id}:${r.status}`).join('|');
        if (sig === signature && listEl.children.length > 0) {
            // 结构未变：只原地更新进度文字与进度条
            for (const it of records) {
                const row = listEl.querySelector(`[data-qid="${it.id}"]`);
                if (!row) continue;
                const pill = row.querySelector('.stbs-wb-qw-pill');
                const info = statusInfo(it);
                if (pill) pill.textContent = info.text;
                const fill = row.querySelector('.stbs-wb-qw-rowbar i');
                if (fill) fill.style.width = `${it.status === 'running' ? Math.max(6, Math.min(100, Number(it.progressPct) || 12)) : (it.status === 'success' ? 100 : 0)}%`;
            }
            return;
        }
        signature = sig;
        listEl.innerHTML = '';
        if (records.length === 0) {
            listEl.innerHTML = '<div class="stbs-wb-qw-empty">暂无生图任务</div>';
            return;
        }
        records.slice(0, 30).forEach((it) => {
            const info = statusInfo(it);
            const active = isActive(it);
            const row = document.createElement('div');
            row.className = 'stbs-wb-qw-row';
            row.dataset.qid = it.id;
            row.innerHTML = `
                <div class="stbs-wb-qw-rowhead">
                    <span class="stbs-wb-qw-name" title="${escapeHtml(it.targetName || '')}">${escapeHtml(it.targetName || '')}</span>
                    <span class="stbs-wb-qw-slot">${escapeHtml(it.slotLabel || '')}</span>
                    <span class="stbs-wb-qw-pill ${info.cls}">${escapeHtml(info.text)}</span>
                </div>
                <div class="stbs-wb-qw-rowbar" aria-hidden="true"><i style="width:${it.status === 'running' ? Math.max(6, Math.min(100, Number(it.progressPct) || 12)) : (it.status === 'success' ? 100 : 0)}%"></i></div>
                ${it.errorMessage ? `<div class="stbs-wb-qw-err" title="${escapeHtml(it.errorMessage)}">${escapeHtml(it.errorMessage)}</div>` : ''}
                <div class="stbs-wb-qw-rowacts">
                    ${it.status === 'success' ? '<button type="button" class="stbs-btn stbs-btn-sm" data-qact="reroll">重 Roll</button><button type="button" class="stbs-btn stbs-btn-sm" data-qact="album">在相簿中显示</button>' : ''}
                    ${!active && it.status !== 'success' ? '<button type="button" class="stbs-btn stbs-btn-sm" data-qact="retry">重试</button>' : ''}
                    ${active ? `<button type="button" class="stbs-btn stbs-btn-sm" data-qact="${it.status === 'running' ? 'cancel' : 'cancel'}">${it.status === 'running' ? '跳过' : '取消'}</button>` : '<button type="button" class="stbs-btn stbs-btn-sm" data-qact="remove">移除</button>'}
                </div>
            `;
            listEl.appendChild(row);
        });
    }

    function render(snap) {
        if (destroyed) return;
        const activeCount = Number(snap.activeCount) || 0;
        const total = Math.max(1, Number(snap.batchTotal) || 0);
        const done = Number(snap.batchDone) || 0;
        const busy = activeCount > 0;
        el.classList.toggle('is-busy', busy);
        el.classList.toggle('has-error', Boolean(snap.batchHasError));
        capText.textContent = busy ? '生成中' : '队列';
        capCount.textContent = busy ? `${Math.min(done + 1, total)}/${total}` : '';
        const pct = busy ? Math.max(4, Math.min(100, Number(snap.fillPercent) || 0)) : 0;
        capBar.style.width = `${pct}%`;
        barEl.style.width = `${pct}%`;
        titleEl.textContent = busy ? `头像队列 · 进行中 ${activeCount}` : `头像队列（${(snap.records || []).length}）`;
        btnSkip.hidden = !snap.running;
        btnAbort.hidden = !busy;
        const hasDone = (snap.records || []).some((r) => !isActive(r));
        btnClear.hidden = !hasDone;
        if (!collapsed) renderList(snap);
        else signature = '';

        if (busy && !wasActive) {
            el.classList.remove('is-pulse');
            void el.offsetWidth;
            el.classList.add('is-pulse');
            if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
        }
        if (!busy && wasActive) {
            if (idleTimer) clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
                idleTimer = null;
                if (destroyed) return;
                const cur = getAvatarQueueSnapshot();
                if ((cur.activeCount || 0) === 0 && !collapsed) setCollapsed(true);
            }, 6000);
        }
        wasActive = busy;
    }

    capsule.addEventListener('click', () => {
        setCollapsed(!collapsed);
        if (!collapsed) render(getAvatarQueueSnapshot());
    });
    panel.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-qact]');
        if (!btn) return;
        const act = btn.dataset.qact;
        if (act === 'collapse') { setCollapsed(true); return; }
        if (act === 'skip') { skipCurrentAvatarTask(); return; }
        if (act === 'abort') { abortAllAvatarTasks(); return; }
        if (act === 'clear') { clearCompletedAvatarTasks(); return; }
        const qid = btn.closest('.stbs-wb-qw-row')?.dataset.qid || '';
        if (!qid) return;
        if (act === 'reroll') { retryAvatarTask(qid, { keepImage: true }); return; }
        if (act === 'retry') { retryAvatarTask(qid); return; }
        if (act === 'cancel') { cancelAvatarTask(qid); return; }
        if (act === 'remove') { removeAvatarTask(qid); return; }
        if (act === 'album') {
            const rec = (getAvatarQueueSnapshot().records || []).find((r) => r.id === qid);
            try { onShowInAlbum?.(rec || null); } catch { /* ignore */ }
        }
    });

    paintCollapsed();
    const unsub = subscribeAvatarQueue((snap) => render(snap));
    render(getAvatarQueueSnapshot());

    return function destroyQueueWidget() {
        destroyed = true;
        if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
        try { unsub(); } catch { /* ignore */ }
        try { el.remove(); } catch { /* ignore */ }
    };
}
