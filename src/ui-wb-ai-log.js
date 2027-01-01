/**
 * ST-BubbleSkin · 工作台「日志」App（模型提示词与调用记录）
 * 双插件统一收口：来源徽章区分气泡美化 / LifeLink，三端自适应列表 ⇄ 详情。
 */

import { escapeHtml } from './utils.js';
import { listAiCalls, clearAiCalls, promptTextOf } from './ai-call-log.js';
import { WB_ICO, wbHeadHtml } from './ui-wb-kit.js';

const state = { source: '', q: '', selId: '', narrowDetail: false };

function fmtTime(ts) {
    const d = new Date(Number(ts) || Date.now());
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function fmtDuration(ms) {
    const n = Number(ms) || 0;
    return n >= 1000 ? `${(n / 1000).toFixed(1)} 秒` : `${n} ms`;
}

function copyText(text, notify) {
    try {
        navigator.clipboard?.writeText(String(text || ''));
        notify?.('已复制');
    } catch { notify?.('复制失败', 'error'); }
}

export function renderWorkbenchAiLogView(root, { mode = 'dark', notify }) {
    const narrow = (root.clientWidth || 0) < 760;
    const all = listAiCalls();
    const list = all.filter((r) => (!state.source || r.source === state.source)
        && (!state.q || `${r.task} ${r.model} ${r.response}`.toLowerCase().includes(state.q.toLowerCase())));
    const sel = list.find((r) => r.id === state.selId) || list[0] || null;
    state.selId = sel?.id || '';

    root.innerHTML = `
        <div class="wbv-log ${narrow ? 'is-narrow' : ''} ${narrow && state.narrowDetail && sel ? 'is-detail' : ''}">
            <div class="wbv-log-list">
                <div class="wbv-log-tools">
                    <input class="stbs-input wbv-log-q" placeholder="搜索任务 / 模型 / 回复" value="${escapeHtml(state.q)}" />
                    <button type="button" class="stbs-btn stbs-btn-sm" data-lg="clear" title="清空日志">清空</button>
                </div>
                <div class="wbv-log-filters">
                    ${[['', '全部'], ['BubbleSkin', '气泡美化'], ['LifeLink', 'LifeLink']].map(([k, label]) =>
                        `<button type="button" class="wbv-log-filter ${state.source === k ? 'is-on' : ''}" data-lg-src="${k}">${label}</button>`).join('')}
                    <span class="wbv-log-count">${list.length} 条</span>
                </div>
                <div class="wbv-log-items">
                    ${list.length ? list.map((r) => `
                        <button type="button" class="wbv-log-item ${r.id === state.selId ? 'is-on' : ''}" data-lg-sel="${escapeHtml(r.id)}">
                            <div class="wbv-log-row1">
                                <span class="wbv-log-src is-${r.source === 'LifeLink' ? 'll' : 'bs'}">${r.source === 'LifeLink' ? 'LifeLink' : '气泡美化'}</span>
                                <b>${escapeHtml(r.task || '未命名任务')}</b>
                                <span class="wbv-log-status ${r.status === 'error' ? 'is-err' : ''}">${r.status === 'error' ? '失败' : '成功'}</span>
                            </div>
                            <div class="wbv-log-row2">
                                <span>${fmtTime(r.at)}</span>
                                <span>${fmtDuration(r.durationMs)}</span>
                                <span>${r.inputTokens || 0} → ${r.outputTokens || 0} tok</span>
                            </div>
                        </button>`).join('') : '<div class="wbv-log-empty">暂无调用记录</div>'}
                </div>
            </div>
            <div class="wbv-log-detail">
                ${sel ? `
                    ${narrow ? '<button type="button" class="stbs-btn stbs-btn-sm" data-lg="back">‹ 返回</button>' : ''}
                    ${wbHeadHtml({
                        name: `<b>${escapeHtml(sel.task || '未命名任务')}</b> <span class="wbv-log-src is-${sel.source === 'LifeLink' ? 'll' : 'bs'}">${sel.source === 'LifeLink' ? 'LifeLink' : '气泡美化'}</span>`,
                        sub: `${fmtTime(sel.at)} · ${fmtDuration(sel.durationMs)} · 输入 ${sel.inputTokens || 0} tok / 输出 ${sel.outputTokens || 0} tok · ${escapeHtml(sel.model || '宿主模型')}`,
                        acts: `<button type="button" class="stbs-btn stbs-btn-sm" data-lg="copy-prompt">复制提示词</button><button type="button" class="stbs-btn stbs-btn-sm" data-lg="copy-reply">复制回复</button>`,
                    })}
                    <div class="wbv-log-sec">
                        <div class="wbv-log-sec-t">完整提示词（本次发送给模型）</div>
                        <pre class="wbv-log-code">${escapeHtml(promptTextOf(sel.prompt))}</pre>
                    </div>
                    <div class="wbv-log-sec">
                        <div class="wbv-log-sec-t">${sel.status === 'error' ? '错误信息' : '模型回复'}</div>
                        <pre class="wbv-log-code">${escapeHtml(sel.status === 'error' ? sel.error : (sel.response || '（空回复）'))}</pre>
                    </div>
                ` : `<div class="wbv-log-empty">${narrow ? '选择一条调用查看详情' : '还没有模型调用记录。发起一次 AI 任务后，完整提示词与回复会显示在这里。'}</div>`}
            </div>
        </div>
    `;

    const q = root.querySelector('.wbv-log-q');
    if (q) q.oninput = () => { state.q = q.value; renderWorkbenchAiLogView(root, { mode, notify }); const n = root.querySelector('.wbv-log-q'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } };
    root.querySelectorAll('[data-lg-src]').forEach((b) => { b.onclick = () => { state.source = b.dataset.lgSrc; state.selId = ''; renderWorkbenchAiLogView(root, { mode, notify }); }; });
    root.querySelectorAll('[data-lg-sel]').forEach((b) => { b.onclick = () => { state.selId = b.dataset.lgSel; state.narrowDetail = true; renderWorkbenchAiLogView(root, { mode, notify }); }; });
    root.querySelectorAll('[data-lg]').forEach((b) => {
        b.onclick = () => {
            const act = b.dataset.lg;
            if (act === 'clear') { clearAiCalls(); state.selId = ''; notify?.('已清空调用日志'); renderWorkbenchAiLogView(root, { mode, notify }); }
            else if (act === 'back') { state.narrowDetail = false; renderWorkbenchAiLogView(root, { mode, notify }); }
            else if (act === 'copy-prompt') copyText(sel ? promptTextOf(sel.prompt) : '', notify);
            else if (act === 'copy-reply') copyText(sel ? (sel.response || sel.error || '') : '', notify);
        };
    });
}
