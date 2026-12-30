/**
 * ST-BubbleSkin · 角色 -> 头像队列（极简单行日志 + 点眼详情 + 真中断/跳过/重试）
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { copyTextToClipboard } from './prompt-studio.js';
import { resolveIdbAvatarUrl } from './avatar-store.js';
import { openAvatarLightbox } from './ui-avatar-lightbox.js';
import {
    getAvatarQueueSnapshot,
    cancelAvatarTask,
    skipCurrentAvatarTask,
    abortAllAvatarTasks,
    retryAvatarTask,
    removeAvatarTask,
    clearCompletedAvatarTasks,
} from './avatar-queue.js';

const ICO_EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const ICO_RETRY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
const ICO_DICE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3.5"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg>';
const ICO_STOP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
const ICO_DEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

let queueFilter = 'all'; // all | active | success | issue
const expandedIds = new Set();

function fmtTime(ts) {
    if (!ts) return '--';
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function getStatusPill(it) {
    if (it.status === 'running') {
        const txt = it.progressPct ? `${it.progressPct}%` : '生成中';
        return { cls: 'is-running', text: txt };
    }
    if (it.status === 'queued') return { cls: 'is-queued', text: '排队中' };
    if (it.status === 'success') return { cls: 'is-ok', text: '成功' };
    if (it.status === 'aborted') return { cls: 'is-abort', text: it.errorCode || '已终止' };
    return { cls: 'is-err', text: it.errorCode || '异常' };
}

export function renderAvatarQueueSub(body, { notify, renderModalContent }) {
    const snap = getAvatarQueueSnapshot();
    const all = snap.records;
    const filtered = all.filter((r) => {
        if (queueFilter === 'active') return r.status === 'running' || r.status === 'queued';
        if (queueFilter === 'success') return r.status === 'success';
        if (queueFilter === 'issue') return r.status === 'error' || r.status === 'aborted';
        return true;
    });
    const hasDone = all.some((r) => r.status !== 'running' && r.status !== 'queued');

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>头像队列${snap.activeCount > 0 ? ` · 进行中 ${snap.activeCount}` : `（${all.length}）`}</span>
            <div style="display:flex; gap:5px; flex-wrap:wrap;">
                ${snap.running ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-aq-skip">跳过当前</button>' : ''}
                ${snap.activeCount > 0 ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger" id="stbs-aq-stop-all">全部终止</button>' : ''}
                ${hasDone ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-aq-clear">清理已结束</button>' : ''}
            </div>
        </div>
        <div class="stbs-row">
            <div class="stbs-pills">
                ${[['all', '全部'], ['active', '进行中'], ['success', '成功'], ['issue', '终止/异常']].map(([k, lb]) => `<button type="button" class="stbs-pill stbs-aq-f ${queueFilter === k ? 'active' : ''}" data-f="${k}">${lb}</button>`).join('')}
            </div>
            <span class="stbs-muted">头像已随账号云端同步</span>
        </div>
        <div id="stbs-aq-list" style="display:flex; flex-direction:column; gap:6px;"></div>
    `;
    body.appendChild(card);

    card.querySelectorAll('.stbs-aq-f').forEach((b) => { b.onclick = () => { queueFilter = b.dataset.f; renderModalContent(); }; });
    const skipBtn = card.querySelector('#stbs-aq-skip');
    if (skipBtn) skipBtn.onclick = () => skipCurrentAvatarTask();
    const stopAllBtn = card.querySelector('#stbs-aq-stop-all');
    if (stopAllBtn) stopAllBtn.onclick = () => abortAllAvatarTasks();
    const clrBtn = card.querySelector('#stbs-aq-clear');
    if (clrBtn) bindSoftConfirm(clrBtn, () => { expandedIds.clear(); clearCompletedAvatarTasks(); });

    const listEl = card.querySelector('#stbs-aq-list');
    if (filtered.length === 0) {
        listEl.innerHTML = '<div class="stbs-muted" style="padding:14px 4px; text-align:center;">暂无生图记录</div>';
        return;
    }

    filtered.forEach((it) => {
        const pill = getStatusPill(it);
        const isOpen = expandedIds.has(it.id);
        const isActive = it.status === 'running' || it.status === 'queued';
        const durSec = (it.startedAt && it.finishedAt) ? `${((it.finishedAt - it.startedAt) / 1000).toFixed(1)}s` : '';

        const row = document.createElement('div');
        row.className = 'stbs-aq-row';
        row.dataset.qid = it.id;
        row.innerHTML = `
            <div class="stbs-aq-head">
                <div class="stbs-aq-thumb" title="${it.resultRef ? '点击查看大图' : ''}">${it.resultRef ? '' : escapeHtml(it.targetName.slice(0, 1))}</div>
                <div class="stbs-aq-main">
                    <span class="stbs-aq-title">${escapeHtml(it.targetName)} · ${escapeHtml(it.slotLabel)}</span>
                    <span class="stbs-aq-pill ${pill.cls}">${escapeHtml(pill.text)}</span>
                </div>
                <div class="stbs-aq-acts">
                    <button type="button" class="stbs-row-ico ${isOpen ? 'is-on' : ''} stbs-aq-eye" title="查看详情">${ICO_EYE}</button>
                    ${it.status === 'success'
                        ? `<button type="button" class="stbs-row-ico stbs-aq-reroll" title="重 Roll（替换本条，原图保留在头像库可换回）">${ICO_DICE}</button>`
                        : (!isActive ? `<button type="button" class="stbs-row-ico stbs-aq-retry" title="重新生成">${ICO_RETRY}</button>` : '')}
                    ${isActive
                        ? `<button type="button" class="stbs-row-ico danger stbs-aq-cancel" title="${it.status === 'running' ? '终止当前张' : '取消排队'}">${ICO_STOP}</button>`
                        : `<button type="button" class="stbs-row-ico danger stbs-aq-del" title="移除记录">${ICO_DEL}</button>`}
                </div>
            </div>
            ${isOpen ? `
                <div class="stbs-aq-detail">
                    <div class="stbs-aq-meta">
                        <span>渠道：${escapeHtml(it.engineName || '默认')}</span>
                        <span>时间：${escapeHtml(fmtTime(it.createdAt))}</span>
                        ${durSec ? `<span>耗时：${escapeHtml(durSec)}</span>` : ''}
                        <span>归位：${escapeHtml(it.autoPlace ? `${it.targetName} · ${it.slotLabel}` : '仅留记录')}</span>
                    </div>
                    ${it.errorMessage ? `<div class="stbs-aq-err">${escapeHtml(it.errorMessage)}</div>` : ''}
                    ${it.prompt ? `
                        <div class="stbs-aq-pbox">
                            <div class="stbs-row"><span class="stbs-muted">正向提示词</span><button type="button" class="stbs-btn stbs-btn-sm stbs-aq-cp">复制</button></div>
                            <div class="stbs-aq-ptext">${escapeHtml(it.prompt)}</div>
                        </div>
                    ` : ''}
                    ${it.negativePrompt ? `<div class="stbs-aq-pbox"><span class="stbs-muted">反向提示词</span><div class="stbs-aq-ptext">${escapeHtml(it.negativePrompt)}</div></div>` : ''}
                </div>
            ` : ''}
        `;

        const thumb = row.querySelector('.stbs-aq-thumb');
        if (it.resultRef) {
            const apply = (u) => { thumb.style.backgroundImage = `url("${u}")`; thumb.classList.add('has-img'); };
            const cached = resolveIdbAvatarUrl(it.resultRef, apply);
            if (cached) apply(cached);
            thumb.onclick = (e) => { e.stopPropagation(); openAvatarLightbox({ ref: it.resultRef, title: `${it.targetName} · ${it.slotLabel}`, notify }); };
        }
        row.querySelector('.stbs-aq-eye').onclick = () => {
            if (expandedIds.has(it.id)) expandedIds.delete(it.id); else expandedIds.add(it.id);
            renderModalContent();
        };
        const retryBtn = row.querySelector('.stbs-aq-retry');
        if (retryBtn) retryBtn.onclick = () => retryAvatarTask(it.id);
        const rerollBtn = row.querySelector('.stbs-aq-reroll');
        if (rerollBtn) rerollBtn.onclick = () => { expandedIds.delete(it.id); retryAvatarTask(it.id, { keepImage: true }); };
        const cancelBtn = row.querySelector('.stbs-aq-cancel');
        if (cancelBtn) cancelBtn.onclick = () => cancelAvatarTask(it.id);
        const delBtn = row.querySelector('.stbs-aq-del');
        if (delBtn) delBtn.onclick = () => { expandedIds.delete(it.id); removeAvatarTask(it.id); };
        const cpBtn = row.querySelector('.stbs-aq-cp');
        if (cpBtn) cpBtn.onclick = async () => { await copyTextToClipboard(it.prompt || ''); cpBtn.textContent = '已复制'; setTimeout(() => { cpBtn.textContent = '复制'; }, 1200); };
        listEl.appendChild(row);
    });
}

/**
 * 原地更新已渲染队列行的进度文字与百分比（不重建 DOM）。
 * 仅当每条记录的行元素都已存在时才生效；返回 false 表示需要回退到整体重绘。
 * 这样生图过程中鼠标悬浮在「重新生成 / 查看详情」等按钮上时，按钮不会被反复销毁重建，从而消除图标闪烁。
 */
export function patchAvatarQueueRowsInPlace(snap) {
    const listEl = document.getElementById('stbs-aq-list');
    if (!listEl) return false;
    const rows = listEl.querySelectorAll('.stbs-aq-row');
    const records = snap?.records || [];
    if (rows.length !== records.length) return false;
    const byId = new Map();
    rows.forEach((r) => { if (r.dataset.qid) byId.set(r.dataset.qid, r); });
    for (const it of records) {
        const row = byId.get(it.id);
        if (!row) return false;
        const pill = row.querySelector('.stbs-aq-pill');
        if (!pill) return false;
        const info = (it.status === 'running')
            ? { cls: 'is-running', text: it.progressPct ? `${it.progressPct}%` : '生成中' }
            : (it.status === 'queued' ? { cls: 'is-queued', text: '排队中' }
                : (it.status === 'success' ? { cls: 'is-ok', text: '成功' }
                    : (it.status === 'aborted' ? { cls: 'is-abort', text: it.errorCode || '已终止' }
                        : { cls: 'is-err', text: it.errorCode || '异常' })));
        // 状态与目标不一致（如排队 -> 运行中，按钮集合会变）时必须整体重绘
        if (!pill.classList.contains(info.cls)) return false;
        if (pill.textContent !== info.text) pill.textContent = info.text;
    }
    return true;
}
