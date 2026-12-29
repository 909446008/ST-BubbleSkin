/**
 * ST-BubbleSkin · AI 助手 -> 生图引擎（Metheus-Qing / OpenAI 兼容 / 第三方 NovelAI）
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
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
import { generateAvatarImage } from './image-gen.js';

let editingImgId = '';

export function renderAiImageEngineSub(body, { notify, renderModalContent }) {
    const s = getSettings();
    const profiles = getImageProfiles();
    if (!editingImgId || !profiles.some((p) => p.id === editingImgId)) {
        editingImgId = s.imageDefaultProfileId || profiles[0].id;
    }
    const cur = profiles.find((p) => p.id === editingImgId) || profiles[0];

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>生图引擎（${profiles.length}）</span>
            <div style="display:flex; gap:5px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-img-add">+ 新增方案</button>
            </div>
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

            <div style="display:flex; flex-direction:column; gap:4px;">
                <div class="stbs-row">
                    <span class="stbs-muted">固定正向头部提示词（尺寸与构图）</span>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ig-reset-head">恢复内置</button>
                </div>
                <textarea class="stbs-textarea" id="stbs-ig-head" style="min-height:60px;">${escapeHtml(cur.headPrompt || '')}</textarea>
            </div>

            <div style="display:flex; flex-direction:column; gap:4px;">
                <span class="stbs-muted">固定反向提示词</span>
                <textarea class="stbs-textarea" id="stbs-ig-neg" style="min-height:54px;">${escapeHtml(cur.negativePrompt || '')}</textarea>
            </div>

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
    card.querySelector('#stbs-ig-url').onchange = (e) => { cur.apiUrl = e.target.value.trim(); saveSettings(); };
    const keyEl = card.querySelector('#stbs-ig-key');
    keyEl.onchange = () => { cur.apiKey = keyEl.value.trim(); saveSettings(); };
    card.querySelector('#stbs-ig-eye').onclick = (e) => { const sh = keyEl.type === 'password'; keyEl.type = sh ? 'text' : 'password'; e.target.textContent = sh ? '隐藏' : '显示'; };
    card.querySelector('#stbs-ig-model').onchange = (e) => { cur.model = e.target.value.trim(); saveSettings(); };
    card.querySelector('#stbs-ig-w').onchange = (e) => { cur.width = Math.max(256, Number(e.target.value) || 512); saveSettings(); };
    card.querySelector('#stbs-ig-h').onchange = (e) => { cur.height = Math.max(256, Number(e.target.value) || 512); saveSettings(); };
    card.querySelector('#stbs-ig-steps').onchange = (e) => { cur.steps = Math.max(1, Number(e.target.value) || 20); saveSettings(); };
    card.querySelector('#stbs-ig-cfg').onchange = (e) => { cur.cfg = Number(e.target.value) || 5; saveSettings(); };
    card.querySelector('#stbs-ig-head').onchange = (e) => { cur.headPrompt = e.target.value; saveSettings(); };
    card.querySelector('#stbs-ig-neg').onchange = (e) => { cur.negativePrompt = e.target.value; saveSettings(); };
    card.querySelector('#stbs-ig-reset-head').onclick = () => {
        const isTags = cur.promptStyle === 'tags';
        cur.headPrompt = isTags ? DEFAULT_HEAD_TAGS : DEFAULT_HEAD_NATURAL;
        cur.negativePrompt = isTags ? DEFAULT_NEG_TAGS : DEFAULT_NEG_NATURAL;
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
