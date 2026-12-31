/**
 * ST-BubbleSkin · AI 助手 -> 生图引擎
 * 支持：Metheus-Qing / 原版柏宝绘（桥接） / 智绘姬（桥接） / OpenAI 兼容 / 第三方 NovelAI
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { makeCopyIconButton } from './ui-copy-btn.js';
import { getSettings, saveSettings } from './settings.js';
import {
    DEFAULT_HEAD_NATURAL,
    DEFAULT_NEG_NATURAL,
    DEFAULT_HEAD_TAGS,
    DEFAULT_NEG_TAGS,
    getImageProfiles,
    createImageProfile,
    deleteImageProfile,
} from './image-profiles.js';
import { generateAvatarImage, detectBaibaiStatus, detectZhihuijiStatus } from './image-gen.js';

let editingImgId = '';

export function getEditingImageProfileId() { return editingImgId; }

/**
 * profileId 可选：传入且命中现有方案时按该方案读取/编辑并同步当前方案；
 * 缺省（或未命中）回退模块级 editingImgId，保持旧面板行为。
 */
export function renderAiImageEngineSub(body, { notify, renderModalContent, profileId } = {}) {
    const s = getSettings();
    const profiles = getImageProfiles();
    const requestedId = typeof profileId === 'string' && profileId ? profileId : '';
    if (requestedId && profiles.some((p) => p.id === requestedId)) {
        editingImgId = requestedId;
    } else if (!editingImgId || !profiles.some((p) => p.id === editingImgId)) {
        editingImgId = s.imageDefaultProfileId || profiles[0].id;
    }
    const cur = profiles.find((p) => p.id === editingImgId) || profiles[0];
    const isBaibai = cur.engine === 'baibai';
    const isZhihuiji = cur.engine === 'zhihuiji';
    const isBridge = isBaibai || isZhihuiji;
    const bridgeStatus = isBaibai ? detectBaibaiStatus() : (isZhihuiji ? detectZhihuijiStatus() : null);

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>生图引擎（${profiles.length}）</span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-img-add">+ 新增方案</button>
        </div>
        <label class="stbs-switch">
            <input type="checkbox" id="stbs-img-autoread" ${s.imageAutoReadContext !== false ? 'checked' : ''} />
            写头像提示词时自动读取角色卡与对话描写
        </label>
        <div class="stbs-pills" id="stbs-img-tabs">
            ${profiles.map((p) => `<button type="button" class="stbs-pill ${p.id === cur.id ? 'active' : ''}" data-pid="${escapeHtml(p.id)}">${escapeHtml(p.name)}${p.id === s.imageDefaultProfileId ? ' · 默认' : ''}</button>`).join('')}
        </div>

        <div class="stbs-rule-item" style="gap:9px;">
            <div class="stbs-row">
                <input class="stbs-input" id="stbs-ig-name" placeholder="方案名称" value="${escapeHtml(cur.name)}" style="flex:1; min-width:120px;" />
                <div style="display:flex; gap:5px;">
                    ${cur.id !== s.imageDefaultProfileId ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ig-def">设为默认</button>' : '<span class="stbs-pill active">默认引擎</span>'}
                    ${profiles.length > 1 ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger" id="stbs-ig-del">删除</button>' : ''}
                </div>
            </div>

            <div class="stbs-grid-2">
                <label style="display:flex; flex-direction:column; gap:3px; font-size:12px;">
                    <span class="stbs-muted">引擎协议</span>
                    <select class="stbs-select" id="stbs-ig-eng">
                        <option value="metheus" ${cur.engine === 'metheus' ? 'selected' : ''}>Metheus-Qing（直连/柏宝绘）</option>
                        <option value="baibai" ${isBaibai ? 'selected' : ''}>原版柏宝绘（复用扩展）</option>
                        <option value="zhihuiji" ${isZhihuiji ? 'selected' : ''}>智绘姬（复用扩展）</option>
                        <option value="openai" ${cur.engine === 'openai' ? 'selected' : ''}>OpenAI 兼容生图</option>
                        <option value="nai" ${cur.engine === 'nai' ? 'selected' : ''}>第三方 NovelAI</option>
                    </select>
                </label>
                <label style="display:flex; flex-direction:column; gap:3px; font-size:12px;">
                    <span class="stbs-muted">提示词风格</span>
                    <select class="stbs-select" id="stbs-ig-pstyle">
                        <option value="natural" ${cur.promptStyle !== 'tags' ? 'selected' : ''}>自然语言（如 MOSS / GPT）</option>
                        <option value="tags" ${cur.promptStyle === 'tags' ? 'selected' : ''}>Tag 标签（如 NovelAI / SD）</option>
                    </select>
                </label>
            </div>

            ${isBridge ? `
                <div class="stbs-ai-banner" style="padding:8px 10px;">
                    <div style="display:flex; flex-direction:column; gap:2px; min-width:0;">
                        <span class="${bridgeStatus.ready ? 'stbs-status-ok' : 'stbs-status-err'}">● ${escapeHtml(bridgeStatus.label)}</span>
                        <span class="stbs-muted">${escapeHtml(bridgeStatus.detail)}</span>
                    </div>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ig-recheck">刷新状态</button>
                </div>
                ${isBaibai ? `<label class="stbs-switch"><input type="checkbox" id="stbs-ig-save-host" ${cur.saveToHostGallery ? 'checked' : ''} /> 同步存入柏宝绘图库</label>` : `
                    <div class="stbs-row">
                        <span class="stbs-muted" style="font-size:12px;">目标尺寸</span>
                        <div style="display:flex; gap:5px; align-items:center;">
                            <input type="number" class="stbs-input" id="stbs-ig-w" value="${Number(cur.width) || 832}" style="width:76px;" title="宽度" />
                            <span class="stbs-muted">×</span>
                            <input type="number" class="stbs-input" id="stbs-ig-h" value="${Number(cur.height) || 832}" style="width:76px;" title="高度" />
                        </div>
                    </div>
                `}
            ` : `
                <input class="stbs-input" id="stbs-ig-url" placeholder="${cur.engine === 'metheus' ? '/_metheus/img/generate' : '完整生图接口地址'}" value="${escapeHtml(cur.apiUrl || '')}" />
                <div class="stbs-row">
                    <input class="stbs-input" id="stbs-ig-key" type="password" placeholder="${cur.engine === 'metheus' ? 'X-Metheus-Token（鉴权密钥）' : (cur.engine === 'nai' ? '第三方 NovelAI API Key' : 'API Key')}" value="${escapeHtml(cur.apiKey || '')}" style="flex:1;" />
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ig-eye">显示</button>
                </div>
                <div class="stbs-grid-2">
                    <input class="stbs-input" id="stbs-ig-model" placeholder="模型名（如 MOSS / nai-diffusion-4）" value="${escapeHtml(cur.model || '')}" />
                    <div style="display:flex; gap:5px; align-items:center;">
                        <input type="number" class="stbs-input" id="stbs-ig-w" value="${Number(cur.width) || 512}" title="宽度" />
                        <span class="stbs-muted">×</span>
                        <input type="number" class="stbs-input" id="stbs-ig-h" value="${Number(cur.height) || 512}" title="高度" />
                    </div>
                    <label class="stbs-row" style="font-size:12px;"><span class="stbs-muted">步数</span><input type="number" class="stbs-input" id="stbs-ig-steps" value="${Number(cur.steps) || 20}" style="width:82px;" /></label>
                    <label class="stbs-row" style="font-size:12px;"><span class="stbs-muted">CFG</span><input type="number" step="0.5" class="stbs-input" id="stbs-ig-cfg" value="${Number(cur.cfg) || 5}" style="width:82px;" /></label>
                </div>
            `}

            <div style="display:flex; flex-direction:column; gap:4px;">
                <div class="stbs-row">
                    <span class="stbs-muted">固定正向头部提示词${isBridge ? '（可选）' : ''}</span>
                    <span data-cp-head></span>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ig-reset-head">${isBridge ? '填入内置模板' : '恢复内置'}</button>
                </div>
                <textarea class="stbs-textarea" id="stbs-ig-head" style="min-height:54px;" placeholder="${isBridge ? '留空则完全沿用原扩展内的固定提示词' : ''}">${escapeHtml(cur.headPrompt || '')}</textarea>
            </div>

            ${!isZhihuiji ? `
                <div style="display:flex; flex-direction:column; gap:4px;">
                    <span class="stbs-muted">固定反向提示词${isBridge ? '（可选）' : ''}</span>
                    <span data-cp-neg></span>
                    <textarea class="stbs-textarea" id="stbs-ig-neg" style="min-height:48px;" placeholder="${isBridge ? '留空则沿用原扩展内的负面提示词' : ''}">${escapeHtml(cur.negativePrompt || '')}</textarea>
                </div>
            ` : ''}

            <div class="stbs-row" style="padding-top:6px; border-top:1px solid var(--stbs-ui-border-soft);">
                <input class="stbs-input" id="stbs-ig-test-p" placeholder="测试词（如：银发少女，温柔微笑）" style="flex:1; min-width:130px;" />
                <button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" id="stbs-ig-test">测试生图</button>
            </div>
            <div id="stbs-ig-test-out" style="display:flex; align-items:center; gap:10px;"></div>
        </div>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-img-autoread').onchange = (e) => { s.imageAutoReadContext = e.target.checked; saveSettings(); };
    card.querySelector('#stbs-img-add').onclick = () => { const a = createImageProfile('metheus'); editingImgId = a.id; renderModalContent(); };
    card.querySelectorAll('#stbs-img-tabs .stbs-pill').forEach((b) => { b.onclick = () => { editingImgId = b.dataset.pid; renderModalContent(); }; });
    card.querySelector('#stbs-ig-name').onchange = (e) => { cur.name = e.target.value.trim() || cur.name; saveSettings(); renderModalContent(); };
    const defBtn = card.querySelector('#stbs-ig-def');
    if (defBtn) defBtn.onclick = () => { s.imageDefaultProfileId = cur.id; saveSettings(); renderModalContent(); notify(`默认生图引擎：${cur.name}`); };
    const delBtn = card.querySelector('#stbs-ig-del');
    if (delBtn) bindSoftConfirm(delBtn, () => { deleteImageProfile(cur.id); editingImgId = ''; renderModalContent(); notify('已删除方案'); });

    card.querySelector('#stbs-ig-eng').onchange = (e) => { cur.engine = e.target.value; saveSettings(); renderModalContent(); };
    card.querySelector('#stbs-ig-pstyle').onchange = (e) => { cur.promptStyle = e.target.value; saveSettings(); };
    const recheckBtn = card.querySelector('#stbs-ig-recheck');
    if (recheckBtn) recheckBtn.onclick = () => renderModalContent();
    const saveHostChk = card.querySelector('#stbs-ig-save-host');
    if (saveHostChk) saveHostChk.onchange = (e) => { cur.saveToHostGallery = e.target.checked; saveSettings(); };
    const bindVal = (sel, fn) => { const el = card.querySelector(sel); if (el) el.onchange = (e) => { fn(e.target.value); saveSettings(); }; };
    bindVal('#stbs-ig-url', (v) => { cur.apiUrl = v.trim(); });
    bindVal('#stbs-ig-key', (v) => { cur.apiKey = v.trim(); });
    bindVal('#stbs-ig-model', (v) => { cur.model = v.trim(); });
    bindVal('#stbs-ig-w', (v) => { cur.width = Math.max(256, Number(v) || 512); });
    bindVal('#stbs-ig-h', (v) => { cur.height = Math.max(256, Number(v) || 512); });
    bindVal('#stbs-ig-steps', (v) => { cur.steps = Math.max(1, Number(v) || 20); });
    bindVal('#stbs-ig-cfg', (v) => { cur.cfg = Number(v) || 5; });
    bindVal('#stbs-ig-head', (v) => { cur.headPrompt = v; });
    bindVal('#stbs-ig-neg', (v) => { cur.negativePrompt = v; });
    body.querySelector('[data-cp-head]')?.appendChild(makeCopyIconButton({ getText: () => body.querySelector('#stbs-ig-head').value, notify, title: '复制固定正向头部提示词' }));
    body.querySelector('[data-cp-neg]')?.appendChild(makeCopyIconButton({ getText: () => body.querySelector('#stbs-ig-neg')?.value || '', notify, title: '复制固定反向提示词' }));

    const eyeBtn = card.querySelector('#stbs-ig-eye');
    const keyEl = card.querySelector('#stbs-ig-key');
    if (eyeBtn && keyEl) eyeBtn.onclick = (e) => { const sh = keyEl.type === 'password'; keyEl.type = sh ? 'text' : 'password'; e.target.textContent = sh ? '隐藏' : '显示'; };
    card.querySelector('#stbs-ig-reset-head').onclick = () => {
        const isTags = cur.promptStyle === 'tags';
        cur.headPrompt = isTags ? DEFAULT_HEAD_TAGS : DEFAULT_HEAD_NATURAL;
        if (!isZhihuiji) cur.negativePrompt = isTags ? DEFAULT_NEG_TAGS : DEFAULT_NEG_NATURAL;
        saveSettings(); renderModalContent();
    };
    card.querySelector('#stbs-ig-test').onclick = async (e) => {
        const btn = e.currentTarget;
        const out = card.querySelector('#stbs-ig-test-out');
        const pTxt = card.querySelector('#stbs-ig-test-p').value.trim() || (cur.promptStyle === 'tags' ? '1girl, silver hair, gentle smile' : '银发少女，温柔微笑');
        btn.disabled = true; out.innerHTML = '<span class="stbs-muted">正在生成…</span>';
        try {
            const blob = await generateAvatarImage({
                profileId: cur.id,
                prompt: pTxt,
                onProgress: (msg) => { out.innerHTML = `<span class="stbs-muted">${escapeHtml(msg)}</span>`; },
            });
            const u = URL.createObjectURL(blob);
            out.innerHTML = `<img src="${u}" style="width:72px;height:72px;border-radius:50%;object-fit:cover;border:1px solid var(--stbs-ui-border);" /><span class="stbs-status-ok">生成成功</span>`;
        } catch (err) {
            out.innerHTML = `<span class="stbs-status-err">${escapeHtml(err.message)}</span>`;
        } finally {
            btn.disabled = false;
        }
    };
}
