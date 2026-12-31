/**
 * ST-BubbleSkin · 识图填资料工具窗（选择 / 拖入 / 粘贴图片 → 外貌衣着 + 画风草稿）
 * - 主出口：把草稿交给批量情绪 / 单张生图，不先落盘
 * - 可选出口：显式按钮把草稿覆盖或追加到角色外貌、角色画风
 * - 识别结果可编辑、可重新识别；关闭即丢弃未应用草稿
 */

import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { APPEARANCE_FIELDS } from './mood-portrait.js';
import { getOverlayRoot } from './overlay-root.js';
import { openToolWindow } from './ui-workbench-tools.js';
import { makeCopyIconButton } from './ui-copy-btn.js';
import { copyTextToClipboard } from './prompt-studio.js';
import {
    VISION_STYLE_FIELD,
    listVisionAiProfiles,
    compressImageToDataUrl,
    recognizePortraitFromImage,
} from './vision-extract.js';

const pendingDrafts = new Map(); // norm -> { ...draft, owner, consumed }
const resultCache = new Map(); // norm -> { dataUrl, appearance, style, warnings }，关窗后仍可恢复

function formatAppearanceForCopy(appearance = {}) {
    return APPEARANCE_FIELDS
        .map((f) => (String(appearance[f.key] || '').trim() ? `${f.label}：${String(appearance[f.key]).trim()}` : ''))
        .filter(Boolean)
        .join('\n');
}

function formatAllForCopy(appearance = {}, style = '') {
    const a = formatAppearanceForCopy(appearance);
    const s = String(style || '').trim();
    return [a ? `【外貌与衣着】\n${a}` : '', s ? `【画风与渲染】\n${s}` : ''].filter(Boolean).join('\n\n');
}

export function peekVisionDraft(norm) {
    const d = pendingDrafts.get(String(norm || ''));
    return d && !d.consumed ? { ...d } : null;
}

export function takeVisionDraft(norm) {
    const key = String(norm || '');
    const d = pendingDrafts.get(key);
    if (!d || d.consumed) return null;
    d.consumed = true;
    return { ...d };
}

function mergeAppearance(old, next, append) {
    if (!append) return { ...next };
    const out = { ...(old || {}) };
    for (const [k, v] of Object.entries(next || {})) {
        const pre = String(out[k] || '').trim();
        const val = String(v || '').trim();
        if (!val) continue;
        out[k] = !pre ? val : (pre.includes(val) ? pre : `${pre}，${val}`);
    }
    return out;
}

function readAppearanceFrom(body) {
    const out = {};
    body.querySelectorAll('[data-vi-k]').forEach((inp) => {
        if (inp.value.trim()) out[inp.dataset.viK] = inp.value.trim();
    });
    return out;
}

function renderVisionPanel(body, opts) {
    const {
        norm, displayName, genderText, ensureOv, notify,
        onApplied, onChanged, onUseForBatch, onUseForSingle,
        owner, onClose,
    } = opts;

    const profiles = listVisionAiProfiles();
    const state = {
        dataUrl: '',
        profileId: profiles[0]?.id || '',
        busy: false,
        hasResult: false,
        warnings: [],
    };

    body.innerHTML = `
        <div class="stbs-vi">
            <div class="stbs-vi-drop" data-vi-drop>
                <div class="stbs-vi-thumb" data-vi-thumb><span>点击选择图片，或拖入、粘贴图片</span></div>
                <input type="file" accept="image/*" data-vi-file hidden />
                <div class="stbs-vi-drop-note">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-vi-pick" data-vi-pick>选择图片</button>
                    <span>手机可从相册选择或拍照，电脑上也可拖入或粘贴</span>
                </div>
            </div>
            <div class="stbs-vi-row">
                <select class="stbs-select stbs-vi-eng" data-vi-eng ${profiles.length ? '' : 'disabled'}>
                    ${profiles.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}${p.model ? ` · ${escapeHtml(p.model)}` : ''}</option>`).join('') || '<option value="">未配置识图模型</option>'}
                </select>
                <button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" data-vi-run ${profiles.length ? '' : 'disabled'}>开始识别</button>
            </div>
            ${profiles.length ? '' : '<div class="stbs-vi-hint">识图需要支持图片输入的自定义模型方案，可在模型 App 配置后重试。</div>'}
            <div class="stbs-vi-status" data-vi-status></div>
            <div class="stbs-vi-result" data-vi-result hidden>
                <div class="stbs-vi-sec-t"><span>外貌与衣着</span><span class="stbs-vi-sec-s">可修改</span><span class="stbs-vi-sec-acts" data-vi-cp-app></span></div>
                <div class="stbs-vi-fields">
                    ${APPEARANCE_FIELDS.map((f) => `
                        <label class="stbs-vi-field">
                            <span>${escapeHtml(f.label)}</span>
                            <input class="stbs-input" data-vi-k="${f.key}" placeholder="${escapeHtml(f.placeholder)}" />
                        </label>
                    `).join('')}
                </div>
                <div class="stbs-vi-sec-t"><span>画风与渲染</span><span class="stbs-vi-sec-s">可修改</span><span class="stbs-vi-sec-acts" data-vi-cp-style></span></div>
                <textarea class="stbs-textarea stbs-vi-style" data-vi-style style="min-height:54px;" placeholder="识别出的画风词，可调整"></textarea>
                <div class="stbs-vi-warn" data-vi-warn hidden></div>
                <div class="stbs-vi-acts">
                    <button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" data-vi-mood>生成情绪图</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-vi-single>生成单张头像</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-vi-copy-all>复制全部</button>
                </div>
                <div class="stbs-vi-acts stbs-vi-save">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-vi-ov="replace">覆盖角色外貌</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-vi-ov="append">追加角色外貌</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-vi-st="replace">覆盖画风</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-vi-st="append">追加画风</button>
                </div>
                <div class="stbs-vi-foot">识别结果仅作预览，不自动写入；关闭即丢弃未应用内容。</div>
            </div>
        </div>
    `;

    const dropEl = body.querySelector('[data-vi-drop]');
    const thumbEl = body.querySelector('[data-vi-thumb]');
    const fileInp = body.querySelector('[data-vi-file]');
    const engSel = body.querySelector('[data-vi-eng]');
    const runBtn = body.querySelector('[data-vi-run]');
    const statusEl = body.querySelector('[data-vi-status]');
    const resultEl = body.querySelector('[data-vi-result]');
    const warnEl = body.querySelector('[data-vi-warn]');

    const setStatus = (txt, kind = '') => {
        statusEl.textContent = txt || '';
        statusEl.dataset.kind = kind;
    };
    body.querySelector('[data-vi-cp-app]')?.appendChild(makeCopyIconButton({
        getText: () => formatAppearanceForCopy(readAppearanceFrom(body)),
        notify,
        title: '复制外貌与衣着',
    }));
    body.querySelector('[data-vi-cp-style]')?.appendChild(makeCopyIconButton({
        getText: () => body.querySelector('[data-vi-style]').value.trim(),
        notify,
        title: '复制画风与渲染',
    }));
    body.querySelector('[data-vi-copy-all]').onclick = async () => {
        const txt = formatAllForCopy(readAppearanceFrom(body), body.querySelector('[data-vi-style]').value);
        let ok = false;
        try { ok = await copyTextToClipboard(txt); } catch { ok = false; }
        notify(ok ? '已复制外貌与画风' : '复制失败', ok ? 'success' : 'warning');
    };

    const showWarns = (warns) => {
        const list = Array.isArray(warns) ? warns.filter(Boolean) : [];
        warnEl.hidden = list.length === 0;
        warnEl.textContent = list.join('；');
    };
    const showResult = (data, isNew) => {
        state.hasResult = true;
        body.querySelectorAll('[data-vi-k]').forEach((inp) => {
            inp.value = String(data.appearance?.[inp.dataset.viK] || '');
        });
        body.querySelector('[data-vi-style]').value = String(data.style || '');
        showWarns(data.warnings);
        resultEl.hidden = false;
        runBtn.textContent = isNew ? '重新识别' : '开始识别';
    };
    const collectDraft = () => ({
        norm: String(norm || ''),
        displayName: String(displayName || ''),
        appearance: readAppearanceFrom(body),
        style: body.querySelector('[data-vi-style]').value.trim(),
        warnings: state.warnings,
        owner,
        consumed: false,
    });

    const cached = resultCache.get(String(norm || ''));
    if (cached && cached.appearance && Object.keys(cached.appearance).length) {
        state.dataUrl = String(cached.dataUrl || '');
        state.warnings = cached.warnings || [];
        if (state.dataUrl) {
            thumbEl.style.backgroundImage = `url("${state.dataUrl}")`;
            thumbEl.textContent = '';
            thumbEl.classList.add('has-img');
        }
        showResult(cached, true);
        setStatus('已恢复上次识别结果，可继续修改或重新识别');
    }

    const loadFile = async (file) => {
        if (!file || state.busy) return;
        try {
            state.dataUrl = await compressImageToDataUrl(file);
            thumbEl.style.backgroundImage = `url("${state.dataUrl}")`;
            thumbEl.textContent = '';
            thumbEl.classList.add('has-img');
            setStatus('图片已就绪，点「开始识别」提取外貌与画风');
        } catch (err) {
            setStatus(err.message || '图片读取失败', 'err');
        }
    };

    dropEl.onclick = (e) => { if (!e.target.closest('button')) fileInp.click(); };
    body.querySelector('[data-vi-pick]').onclick = (e) => { e.stopPropagation(); fileInp.click(); };
    fileInp.onchange = () => { const f = fileInp.files?.[0]; fileInp.value = ''; loadFile(f); };
    dropEl.ondragover = (e) => { e.preventDefault(); dropEl.classList.add('is-over'); };
    dropEl.ondragleave = () => dropEl.classList.remove('is-over');
    dropEl.ondrop = (e) => {
        e.preventDefault();
        dropEl.classList.remove('is-over');
        loadFile(e.dataTransfer?.files?.[0]);
    };
    engSel.onchange = () => { state.profileId = engSel.value; };

    const onPaste = (e) => {
        if (!body.isConnected) return;
        const items = Array.from(e.clipboardData?.items || []);
        const img = items.find((it) => String(it.type || '').startsWith('image/'));
        if (!img) return;
        const file = img.getAsFile?.();
        if (!file) return;
        e.preventDefault();
        loadFile(file);
    };
    document.addEventListener('paste', onPaste);
    const cleanupPaste = () => document.removeEventListener('paste', onPaste);

    runBtn.onclick = async () => {
        if (state.busy) return;
        if (!state.dataUrl) { setStatus('请先选择、拖入或粘贴一张图片', 'err'); return; }
        state.busy = true;
        runBtn.disabled = true;
        runBtn.textContent = '识别中…';
        setStatus('正在识别外貌与画风…（可关闭此窗查看别处，结果会保留）');
        try {
            const data = await recognizePortraitFromImage({
                dataUrl: state.dataUrl,
                displayName,
                genderText,
                profileId: engSel.value || state.profileId,
            });
            state.warnings = data.warnings || [];
            resultCache.set(String(norm || ''), {
                dataUrl: state.dataUrl,
                appearance: data.appearance,
                style: data.style,
                warnings: state.warnings,
            });
            showResult(data, true);
            setStatus('识别完成，可直接修改、复制或用于生图');
        } catch (err) {
            setStatus(`${err.message || '识别失败'}（若当前方案不支持图片输入，请切换识图模型）`, 'err');
        } finally {
            state.busy = false;
            runBtn.disabled = false;
            runBtn.textContent = state.hasResult ? '重新识别' : '开始识别';
        }
    };

    body.querySelector('[data-vi-mood]').onclick = () => {
        if (!state.hasResult) return;
        const draft = collectDraft();
        pendingDrafts.set(String(norm || ''), draft);
        try { onUseForBatch?.(draft); } catch (err) { console.error('[stbs vision] 情绪图出口失败', err); }
    };
    body.querySelector('[data-vi-single]').onclick = () => {
        if (!state.hasResult) return;
        const draft = collectDraft();
        pendingDrafts.set(String(norm || ''), draft);
        try { onUseForSingle?.(draft); } catch (err) { console.error('[stbs vision] 单张生图出口失败', err); }
    };

    body.querySelectorAll('[data-vi-ov]').forEach((btn) => {
        btn.onclick = () => {
            if (!state.hasResult) return;
            try {
                const t = ensureOv();
                const append = btn.dataset.viOv === 'append';
                t.appearance = mergeAppearance(t.appearance, readAppearanceFrom(body), append);
                saveSettings();
                notify(append ? '已追加到角色外貌' : '已覆盖角色外貌');
                onApplied?.();
                onChanged?.();
                setStatus(append ? '已追加到角色外貌' : '已覆盖角色外貌');
            } catch (err) {
                setStatus(err.message || '保存失败', 'err');
            }
        };
    });
    body.querySelectorAll('[data-vi-st]').forEach((btn) => {
        btn.onclick = () => {
            if (!state.hasResult) return;
            const nextStyle = body.querySelector('[data-vi-style]').value.trim();
            if (!nextStyle) { setStatus('画风词为空', 'err'); return; }
            try {
                const t = ensureOv();
                const append = btn.dataset.viSt === 'append';
                const old = String(t[VISION_STYLE_FIELD] || '').trim();
                t[VISION_STYLE_FIELD] = append ? (old ? (old.includes(nextStyle) ? old : `${old}，${nextStyle}`) : nextStyle) : nextStyle;
                saveSettings();
                notify(append ? '已追加角色画风' : '已覆盖角色画风');
                onApplied?.();
                onChanged?.();
                setStatus(append ? '已追加角色画风' : '已覆盖角色画风');
            } catch (err) {
                setStatus(err.message || '保存失败', 'err');
            }
        };
    });
    return cleanupPaste;
}

function cleanupPending(norm, owner) {
    const d = pendingDrafts.get(String(norm || ''));
    if (d && d.owner === owner && !d.consumed) pendingDrafts.delete(String(norm || ''));
}

/**
 * 打开识图工具窗；工作台内复用浮动工具窗，旧面板 / 手机端降级为独立浮层。
 */
export function openVisionExtractTool(opts = {}) {
    const {
        norm = '', displayName = '', genderText = '未知',
        ensureOv, notify = () => {}, onApplied, onChanged,
        hostAppId = 'chars', hostKey = '', target = '',
        onUseForBatch, onUseForSingle,
    } = opts;
    if (typeof ensureOv !== 'function') return null;
    const title = `识图填资料 · ${displayName || '角色'}`;
    const wbRoot = document.getElementById('stbs-workbench-root');
    let cleanup = null;
    let draftOwner = '';

    if (wbRoot) {
        return openToolWindow({
            toolId: 'vision-extract',
            target: String(target || norm || 'unknown').replace(/[\s:]/g, '_'),
            title,
            hostAppId,
            hostKey,
            width: 440,
            height: 680,
            draftKind: '',
            notify,
            onClose: () => {
                try { cleanup?.(); } catch { /* ignore */ }
                cleanup = null;
                cleanupPending(norm, draftOwner);
            },
            mount: (body, ctx) => {
                draftOwner = ctx.key;
                cleanup = renderVisionPanel(body, {
                    norm, displayName, genderText, ensureOv, notify,
                    onApplied, onChanged, onUseForBatch, onUseForSingle,
                    owner: ctx.key,
                    onClose: () => ctx.close(),
                });
            },
        });
    }

    const root = getOverlayRoot();
    if (!root) return null;
    const mask = document.createElement('div');
    mask.className = 'stbs-av-lightbox-mask stbs-vi-mask';
    if (document.documentElement.classList.contains('stbs-ui-theme-light')) mask.classList.add('stbs-ui-light');
    mask.innerHTML = `
        <div class="stbs-av-lightbox-card stbs-studio-dlg stbs-vi-card" role="dialog" aria-label="${escapeHtml(title)}">
            <div class="stbs-av-lightbox-head">
                <span class="stbs-av-lightbox-title">${escapeHtml(title)}</span>
                <button type="button" class="stbs-av-lightbox-close" aria-label="关闭">×</button>
            </div>
            <div class="stbs-studio-body stbs-vi-pop-body"></div>
        </div>
    `;
    root.appendChild(mask);
    const close = () => {
        try { cleanup?.(); } catch { /* ignore */ }
        cleanup = null;
        cleanupPending(norm, 'pop');
        document.removeEventListener('keydown', esc);
        mask.remove();
    };
    const esc = (e) => { if (!shouldIgnoreEscClose(e)) close(); };
    document.addEventListener('keydown', esc);
    mask.onclick = (e) => { if (e.target === mask) close(); };
    mask.querySelector('.stbs-av-lightbox-close').onclick = close;
    cleanup = renderVisionPanel(mask.querySelector('.stbs-vi-pop-body'), {
        norm, displayName, genderText, ensureOv, notify,
        onApplied, onChanged, onUseForBatch, onUseForSingle,
        owner: 'pop',
        onClose: close,
    });
    return 'pop';
}
