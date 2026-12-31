/**
 * ST-BubbleSkin · 轻量「头像生图工坊」浮层（单张 / 批量情绪双页签 + 实时后台预览条）
 * - 工作台里以「工具窗」打开（不遮挡、可并存、不锁死其它操作）；旧面板/手机维持居中弹层
 * - 点击「开始生成」后任务进入全局后台队列，浮层保留供即时观看，关闭即转入后台
 */

import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { getSettings } from './settings.js';
import { getMoodBuckets } from './palettes.js';
import { getImageProfiles } from './image-profiles.js';
import { buildAvatarPromptWithAI } from './image-gen.js';
import { resolveIdbAvatarUrl } from './avatar-store.js';
import { enqueueAvatarTasks, subscribeAvatarQueue, getAvatarQueueSnapshot, cancelAvatarTask } from './avatar-queue.js';
import { renderStudioBatchPane } from './ui-mood-portrait.js';
import { openAvatarLightbox } from './ui-avatar-lightbox.js';
import { getOverlayRoot } from './overlay-root.js';
import { openVisionExtractTool, takeVisionDraft } from './ui-vision-extract.js';
import { makeCopyIconButton } from './ui-copy-btn.js';
import { openToolWindow } from './ui-workbench-tools.js';

let studioMask = null;
let studioUnsub = null;
let studioEscHandler = null;

export function closeAvatarStudioModal() {
    if (studioUnsub) { studioUnsub(); studioUnsub = null; }
    if (studioEscHandler) { document.removeEventListener('keydown', studioEscHandler); studioEscHandler = null; }
    if (studioMask) { studioMask.remove(); studioMask = null; }
}

function tabsHtml(activeTab) {
    return `
        <div class="stbs-seg-groove stbs-studio-tabs">
            <button type="button" class="${activeTab === 'single' ? 'active' : ''}" data-st="single">单张生图</button>
            <button type="button" class="${activeTab === 'batch' ? 'active' : ''}" data-st="batch">批量情绪</button>
        </div>`;
}

/** 把工坊的交互逻辑挂到任意容器上（弹层 / 工具窗共用） */
function initStudio({ rootEl, bodyEl, liveEl, opts, initialTab, close, openVision }) {
    const { kind, profile, norm = '', displayName = '', genderText = '未知', ensureOv, notify, onOpenQueueTab = null, visionDraft = null } = opts;
    let activeTab = initialTab === 'batch' ? 'batch' : 'single';
    const trackedIds = new Set();
    const draft = visionDraft || takeVisionDraft(norm);

    const renderLiveStrip = (snap) => {
        const items = snap.records.filter((r) => trackedIds.has(r.id)).slice().reverse();
        if (items.length === 0) { liveEl.style.display = 'none'; liveEl.innerHTML = ''; return; }
        liveEl.style.display = 'flex';
        const active = items.filter((r) => r.status === 'queued' || r.status === 'running').length;
        liveEl.innerHTML = `
            <div class="stbs-row">
                <span class="stbs-muted">${active > 0 ? `后台生成中 · 剩余 ${active} 张（可随时关闭此窗）` : `本次 ${items.length} 张已结束`}</span>
                ${onOpenQueueTab ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-studio-goq">查看完整队列</button>' : ''}
            </div>
            <div class="stbs-mp-results"></div>
        `;
        const goq = liveEl.querySelector('.stbs-studio-goq');
        if (goq) goq.onclick = () => { close(); onOpenQueueTab(); };
        const grid = liveEl.querySelector('.stbs-mp-results');
        items.forEach((it) => {
            const cell = document.createElement('div');
            cell.className = 'stbs-mp-cell';
            cell.dataset.state = it.status === 'success' ? 'done' : it.status;
            cell.title = it.status === 'error' ? `${it.errorCode}：${it.errorMessage}` : (it.progressText || it.slotLabel);
            cell.innerHTML = `<div class="stbs-mp-thumb"></div><span>${escapeHtml(it.slotLabel)}</span>`;
            const th = cell.querySelector('.stbs-mp-thumb');
            if (it.resultRef) {
                const apply = (u) => { th.style.backgroundImage = `url("${u}")`; };
                const c = resolveIdbAvatarUrl(it.resultRef, apply);
                if (c) apply(c);
                cell.style.cursor = 'pointer';
                cell.onclick = () => openAvatarLightbox({ ref: it.resultRef, title: `${it.targetName} · ${it.slotLabel}`, notify });
            } else if (it.status === 'queued' || it.status === 'running') {
                th.innerHTML = `<span style="font-size:10px;opacity:.85;">${it.status === 'running' ? (it.progressPct ? `${it.progressPct}%` : '…') : '排队'}</span>`;
                cell.onclick = () => cancelAvatarTask(it.id);
                cell.title = '点击取消或终止此张';
            } else {
                th.innerHTML = `<span style="font-size:10px;color:#f87171;">${escapeHtml(it.errorCode || '已停')}</span>`;
            }
            grid.appendChild(cell);
        });
    };

    const renderSinglePane = () => {
        const imgProfiles = getImageProfiles();
        const buckets = getMoodBuckets();
        const defId = getSettings().imageDefaultProfileId || imgProfiles[0]?.id || '';
        const autoRead = getSettings().imageAutoReadContext !== false;
        bodyEl.innerHTML = `
            <div class="stbs-studio-sec">
                <div class="stbs-grid-2">
                    <label class="stbs-studio-field">
                        <span>生图引擎</span>
                        <select class="stbs-select stbs-ag-eng">
                            ${imgProfiles.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === defId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="stbs-studio-field">
                        <span>保存位置</span>
                        <select class="stbs-select stbs-ag-target">
                            <option value="__main__">主头像</option>
                            ${buckets.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
                        </select>
                    </label>
                </div>
                <label class="stbs-switch" style="font-size:12px;">
                    <input type="checkbox" class="stbs-ag-auto" ${autoRead ? 'checked' : ''} /> 自动读取角色卡与近期描写
                </label>
            </div>
            <div class="stbs-studio-sec">
                <label class="stbs-studio-field">
                    <span>补充外貌参考（选填）</span>
                    <textarea class="stbs-textarea stbs-ag-info" style="min-height:48px;" placeholder="发色、瞳色、服饰等补充细节">${escapeHtml(draft ? [
                        ...Object.values(draft.appearance || {}),
                        draft.style ? `画风：${draft.style}` : '',
                    ].filter(Boolean).join('，') : '')}</textarea>
                </label>
                <label class="stbs-studio-field">
                    <span class="stbs-field-copy"><span>生图提示词</span><span data-cp-slot></span></span>
                    <textarea class="stbs-textarea stbs-ag-prompt" style="min-height:74px;" placeholder="留空则生成时自动由 AI 编写"></textarea>
                </label>
            </div>
            <div class="stbs-row">
                <span class="stbs-muted stbs-ag-status"></span>
                <div style="display:flex; gap:6px;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-ag-write">AI 写词</button>
                    <button type="button" class="stbs-btn stbs-btn-primary stbs-ag-run">开始生成</button>
                </div>
            </div>
        `;
        const stEl = bodyEl.querySelector('.stbs-ag-status');
        const pTa = bodyEl.querySelector('.stbs-ag-prompt');
        bodyEl.querySelector('[data-cp-slot]')?.appendChild(makeCopyIconButton({ getText: () => pTa.value, notify, title: '复制生图提示词' }));
        const getSlotMeta = () => {
            const tv = bodyEl.querySelector('.stbs-ag-target').value;
            if (tv === '__main__') return { id: '__main__', label: '主头像', moodName: '平静自然' };
            const nm = buckets.find((b) => b.id === tv)?.name || tv;
            return { id: tv, label: nm, moodName: nm };
        };
        bodyEl.querySelector('.stbs-ag-write').onclick = async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true; stEl.textContent = '写词中…';
            try {
                pTa.value = await buildAvatarPromptWithAI({
                    norm,
                    displayName,
                    moodName: getSlotMeta().moodName,
                    profileId: bodyEl.querySelector('.stbs-ag-eng').value,
                    customInfo: bodyEl.querySelector('.stbs-ag-info').value,
                    autoReadContext: bodyEl.querySelector('.stbs-ag-auto').checked,
                });
                stEl.textContent = '已生成提示词';
            } catch (err) {
                stEl.textContent = `写词失败：${err.message}`;
            } finally {
                btn.disabled = false;
            }
        };
        bodyEl.querySelector('.stbs-ag-run').onclick = () => {
            const target = ensureOv();
            const slot = getSlotMeta();
            const created = enqueueAvatarTasks([{
                targetKind: kind,
                targetProfileId: target.id || '',
                targetNorm: norm,
                targetName: displayName,
                slotId: slot.id,
                slotLabel: slot.label,
                autoPlace: true,
                profileId: bodyEl.querySelector('.stbs-ag-eng').value,
                prompt: pTa.value.trim(),
                aiWriteIfEmpty: !pTa.value.trim(),
                customInfo: bodyEl.querySelector('.stbs-ag-info').value,
                autoReadContext: bodyEl.querySelector('.stbs-ag-auto').checked,
                moodName: slot.moodName,
            }]);
            created.forEach((c) => trackedIds.add(c.id));
            stEl.textContent = '已加入后台队列，可随时关闭此窗';
            renderLiveStrip(getAvatarQueueSnapshot());
        };
    };

    const renderBody = () => {
        rootEl.querySelectorAll('.stbs-studio-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.st === activeTab));
        if (activeTab === 'single') renderSinglePane();
        else renderStudioBatchPane(bodyEl, {
            kind, profile, norm, displayName, genderText, ensureOv, notify,
            onRerenderPane: renderBody,
            onEnqueued: (list) => { list.forEach((c) => trackedIds.add(c.id)); renderLiveStrip(getAvatarQueueSnapshot()); },
            visionDraft: draft,
            onOpenVision: openVision,
        });
    };

    rootEl.querySelectorAll('.stbs-studio-tabs button').forEach((b) => {
        b.onclick = () => { activeTab = b.dataset.st; renderBody(); };
    });
    renderBody();
    const unsub = subscribeAvatarQueue((snap) => renderLiveStrip(snap));
    renderLiveStrip(getAvatarQueueSnapshot());
    return { unsub, renderBody };
}

export function openAvatarStudioModal({
    initialTab = 'single', // single | batch
    kind = 'character',
    profile = null,
    norm = '',
    displayName = '',
    genderText = '未知',
    ensureOv,
    notify,
    onOpenQueueTab = null,
    visionDraft = null,
}) {
    closeAvatarStudioModal();
    const mask = document.createElement('div');
    mask.className = 'stbs-av-lightbox-mask';
    if (document.documentElement.classList.contains('stbs-ui-theme-light')) mask.classList.add('stbs-ui-light');
    mask.innerHTML = `
        <div class="stbs-av-lightbox-card stbs-studio-dlg" role="dialog" aria-label="头像生图工坊">
            <div class="stbs-av-lightbox-head">
                <div class="stbs-studio-head-l">
                    <span class="stbs-av-lightbox-title">${escapeHtml(displayName || '角色')} · 生图</span>
                    ${tabsHtml(initialTab === 'batch' ? 'batch' : 'single')}
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-studio-vi">识图填写</button>
                </div>
                <button type="button" class="stbs-av-lightbox-close" aria-label="关闭">×</button>
            </div>
            <div class="stbs-studio-body"></div>
            <div class="stbs-studio-live" style="display:none;"></div>
        </div>
    `;
    getOverlayRoot().appendChild(mask);
    studioMask = mask;
    studioEscHandler = (e) => { if (!shouldIgnoreEscClose(e)) closeAvatarStudioModal(); };
    document.addEventListener('keydown', studioEscHandler);
    mask.onclick = (e) => { if (e.target === mask) closeAvatarStudioModal(); };
    mask.querySelector('.stbs-av-lightbox-close').onclick = closeAvatarStudioModal;

    const openVision = () => {
        closeAvatarStudioModal();
        return openVisionExtractTool({
            norm, displayName, genderText, ensureOv, notify,
            hostAppId: 'chars',
            onUseForBatch: () => openAvatarStudioModal({
                initialTab: 'batch', kind, profile: ensureOv(), norm, displayName, genderText,
                ensureOv, notify, onOpenQueueTab,
            }),
            onUseForSingle: () => openAvatarStudioModal({
                initialTab: 'single', kind, profile: ensureOv(), norm, displayName, genderText,
                ensureOv, notify, onOpenQueueTab,
            }),
        });
    };
    mask.querySelector('.stbs-studio-vi')?.addEventListener('click', openVision);

    const ctrl = initStudio({
        rootEl: mask,
        bodyEl: mask.querySelector('.stbs-studio-body'),
        liveEl: mask.querySelector('.stbs-studio-live'),
        opts: { kind, profile, norm, displayName, genderText, ensureOv, notify, onOpenQueueTab, visionDraft },
        initialTab,
        close: closeAvatarStudioModal,
        openVision,
    });
    studioUnsub = ctrl.unsub;
}

/**
 * 工作台内打开头像工坊：作为工具窗（不遮挡、可与其它窗口并排）；不在工作台时退回居中弹层
 */
export function openAvatarStudioTool(opts = {}) {
    const wbRoot = typeof document !== 'undefined' ? document.getElementById('stbs-workbench-root') : null;
    if (!wbRoot) return openAvatarStudioModal(opts);
    const { initialTab = 'single', kind = 'character', profile = null, norm = '', displayName = '', genderText = '未知', ensureOv, notify, onOpenQueueTab = null, visionDraft = null } = opts;
    if (typeof ensureOv !== 'function') return null;
    const initial = initialTab === 'batch' ? 'batch' : 'single';
    let unsub = null;
    const openVision = () => {
        return openVisionExtractTool({
            norm, displayName, genderText, ensureOv, notify,
            hostAppId: 'chars',
            onUseForBatch: () => openAvatarStudioTool({ ...opts, initialTab: 'batch', profile: ensureOv(), visionDraft: undefined }),
            onUseForSingle: () => openAvatarStudioTool({ ...opts, initialTab: 'single', profile: ensureOv(), visionDraft: undefined }),
        });
    };
    return openToolWindow({
        toolId: 'avatar-studio',
        target: String(norm || 'unknown').replace(/[\s:]/g, '_') + '_' + initial,
        title: `${displayName || '角色'} · 生图`,
        hostAppId: 'chars',
        hostKey: '',
        width: 470,
        height: 700,
        draftKind: '',
        notify,
        onClose: () => { try { unsub?.(); } catch { /* ignore */ } unsub = null; },
        mount: (body, ctx) => {
            body.innerHTML = `
                <div class="stbs-studio-tool">
                    <div class="stbs-row" style="gap:8px; flex-wrap:wrap;">
                        ${tabsHtml(initial)}
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-studio-vi" style="margin-left:auto;">识图填写</button>
                    </div>
                    <div class="stbs-studio-body"></div>
                    <div class="stbs-studio-live" style="display:none;"></div>
                </div>
            `;
            body.querySelector('.stbs-studio-vi')?.addEventListener('click', openVision);
            const ctrl = initStudio({
                rootEl: body,
                bodyEl: body.querySelector('.stbs-studio-body'),
                liveEl: body.querySelector('.stbs-studio-live'),
                opts: { kind, profile, norm, displayName, genderText, ensureOv, notify, onOpenQueueTab, visionDraft },
                initialTab: initial,
                close: () => { try { ctx.close(); } catch { /* ignore */ } },
                openVision,
            });
            unsub = ctrl.unsub;
        },
    });
}
