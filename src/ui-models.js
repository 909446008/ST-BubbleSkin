/**
 * ST-BubbleSkin · AI 助手 -> 模型配置（多模型方案管理 + 按功能路由）
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import {
    AI_TASK_META,
    getAiProfiles,
    createAiProfile,
    deleteAiProfile,
    fetchAvailableModels,
    testAiConnection,
} from './ai-client.js';
import { renderLifeLinkConfigSection } from './ui-link-config.js';

let editingProfileId = '';
let lastTestMap = {};

export function getEditingAiProfileId() { return editingProfileId; }

/**
 * profileId 可选：传入且命中现有方案时按该方案读取/编辑并同步当前方案；
 * 缺省（或未命中）回退模块级 editingProfileId，保持旧面板行为。
 */
export function renderAiModelHubSub(body, { notify, renderModalContent, profileId } = {}) {
    const s = getSettings();
    const profiles = getAiProfiles();
    const requestedId = typeof profileId === 'string' && profileId ? profileId : '';
    if (requestedId && profiles.some((p) => p.id === requestedId)) {
        editingProfileId = requestedId;
    } else if (!editingProfileId || !profiles.some((p) => p.id === editingProfileId)) {
        editingProfileId = s.aiDefaultProfileId || profiles[0].id;
    }
    const cur = profiles.find((p) => p.id === editingProfileId) || profiles[0];
    const isCustom = cur.provider === 'custom_openai';
    const fetched = Array.isArray(cur.fetchedModels) ? cur.fetchedModels : [];
    const testRes = lastTestMap[cur.id] || null;

    // 1) 模型方案列表 + 编辑器
    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>语言模型方案（${profiles.length}）</span>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-llm-add">+ 新增方案</button>
        </div>
        <div class="stbs-pills" id="stbs-llm-tabs">
            ${profiles.map((p) => `<button type="button" class="stbs-pill ${p.id === cur.id ? 'active' : ''}" data-pid="${escapeHtml(p.id)}">${escapeHtml(p.name)}${p.id === s.aiDefaultProfileId ? ' · 默认' : ''}</button>`).join('')}
        </div>
        <div class="stbs-rule-item" style="gap:9px;">
            <div class="stbs-row">
                <input class="stbs-input" id="stbs-llm-name" placeholder="方案名称" value="${escapeHtml(cur.name)}" style="flex:1; min-width:120px;" />
                <div style="display:flex; gap:6px;">
                    ${cur.id !== s.aiDefaultProfileId ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-llm-set-def">设为默认</button>' : '<span class="stbs-pill active">默认模型</span>'}
                    ${profiles.length > 1 ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger" id="stbs-llm-del">删除</button>' : ''}
                </div>
            </div>
            <div class="stbs-row">
                <span style="font-size:12px; color:var(--stbs-ui-muted);">接口类型</span>
                <select class="stbs-select" id="stbs-llm-prov" style="width:auto; min-width:190px;">
                    <option value="custom_openai" ${isCustom ? 'selected' : ''}>自定义接口（OpenAI 兼容）</option>
                    <option value="st_quiet" ${!isCustom ? 'selected' : ''}>当前聊天接口</option>
                </select>
            </div>
            <div id="stbs-llm-custom" style="display:${isCustom ? 'flex' : 'none'}; flex-direction:column; gap:8px;">
                <input class="stbs-input" id="stbs-llm-url" placeholder="接口地址，如 https://example.com/v1" value="${escapeHtml(cur.apiUrl || '')}" />
                <div class="stbs-row">
                    <input class="stbs-input" id="stbs-llm-key" type="password" placeholder="API 密钥" value="${escapeHtml(cur.apiKey || '')}" style="flex:1;" />
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-llm-eye">显示</button>
                </div>
                <div class="stbs-row">
                    <span class="stbs-muted">模型${fetched.length ? `（${fetched.length} 个可用）` : ''}</span>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-llm-fetch">获取模型</button>
                </div>
                <div class="stbs-grid-2">
                    <select class="stbs-select" id="stbs-llm-msel" ${fetched.length === 0 ? 'disabled' : ''}>
                        ${fetched.length === 0
                            ? '<option value="">点击「获取模型」加载</option>'
                            : `<option value="">选择模型</option>${fetched.map((m) => `<option value="${escapeHtml(m)}" ${cur.model === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}`}
                    </select>
                    <input class="stbs-input" id="stbs-llm-minp" placeholder="或输入模型名称" value="${escapeHtml(cur.model || '')}" />
                </div>
            </div>
            <div class="stbs-row" style="padding-top:6px; border-top:1px solid var(--stbs-ui-border-soft);">
                <button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" id="stbs-llm-test">测试连接</button>
                <div id="stbs-llm-status" style="flex:1; font-size:12px;">
                    ${testRes ? (testRes.ok ? `<span class="stbs-status-ok">已连接 · ${testRes.latencyMs} ms</span>` : `<span class="stbs-status-err">${escapeHtml(testRes.error)}</span>`) : ''}
                </div>
            </div>
        </div>
    `;
    body.appendChild(card);

    card.querySelector('#stbs-llm-add').onclick = () => {
        const added = createAiProfile({ provider: 'custom_openai' });
        editingProfileId = added.id;
        renderModalContent();
    };
    card.querySelectorAll('#stbs-llm-tabs .stbs-pill').forEach((btn) => {
        btn.onclick = () => { editingProfileId = btn.dataset.pid; renderModalContent(); };
    });
    card.querySelector('#stbs-llm-name').onchange = (e) => { cur.name = e.target.value.trim() || cur.name; saveSettings(); renderModalContent(); };
    const setDefBtn = card.querySelector('#stbs-llm-set-def');
    if (setDefBtn) setDefBtn.onclick = () => { s.aiDefaultProfileId = cur.id; saveSettings(); renderModalContent(); notify(`默认模型已设为：${cur.name}`); };
    const delBtn = card.querySelector('#stbs-llm-del');
    if (delBtn) bindSoftConfirm(delBtn, () => { deleteAiProfile(cur.id); editingProfileId = ''; renderModalContent(); notify('已删除方案'); });
    card.querySelector('#stbs-llm-prov').onchange = (e) => { cur.provider = e.target.value; saveSettings(); renderModalContent(); };

    const urlEl = card.querySelector('#stbs-llm-url');
    const keyEl = card.querySelector('#stbs-llm-key');
    const msel = card.querySelector('#stbs-llm-msel');
    const minp = card.querySelector('#stbs-llm-minp');
    const statusEl = card.querySelector('#stbs-llm-status');

    urlEl.onchange = () => { cur.apiUrl = urlEl.value.trim(); saveSettings(); };
    keyEl.onchange = () => { cur.apiKey = keyEl.value.trim(); saveSettings(); };
    card.querySelector('#stbs-llm-eye').onclick = (e) => {
        const show = keyEl.type === 'password';
        keyEl.type = show ? 'text' : 'password';
        e.target.textContent = show ? '隐藏' : '显示';
    };
    msel.onchange = () => { if (!msel.value) return; cur.model = msel.value; minp.value = msel.value; saveSettings(); };
    minp.onchange = () => { cur.model = minp.value.trim(); if (fetched.includes(cur.model)) msel.value = cur.model; saveSettings(); };

    card.querySelector('#stbs-llm-fetch').onclick = async (e) => {
        const btn = e.currentTarget;
        cur.apiUrl = urlEl.value.trim(); cur.apiKey = keyEl.value.trim(); saveSettings();
        btn.disabled = true; btn.textContent = '获取中…';
        try {
            const ids = await fetchAvailableModels(cur.apiUrl, cur.apiKey, cur.id);
            notify(`已获取 ${ids.length} 个模型`, 'success');
            renderModalContent();
        } catch (err) {
            btn.disabled = false; btn.textContent = '获取模型';
            statusEl.innerHTML = `<span class="stbs-status-err">${escapeHtml(err.message)}</span>`;
            notify(err.message, 'error');
        }
    };
    card.querySelector('#stbs-llm-test').onclick = async (e) => {
        const btn = e.currentTarget;
        cur.apiUrl = urlEl.value.trim(); cur.apiKey = keyEl.value.trim(); cur.model = minp.value.trim(); saveSettings();
        btn.disabled = true; btn.textContent = '测试中…';
        try {
            const res = await testAiConnection(cur.id);
            lastTestMap[cur.id] = res;
            statusEl.innerHTML = `<span class="stbs-status-ok">已连接 · ${res.latencyMs} ms</span>`;
            notify(`已连接 · ${res.latencyMs} ms`, 'success');
        } catch (err) {
            lastTestMap[cur.id] = { ok: false, error: err.message };
            statusEl.innerHTML = `<span class="stbs-status-err">${escapeHtml(err.message)}</span>`;
            notify(err.message, 'error');
        } finally {
            btn.disabled = false; btn.textContent = '测试连接';
        }
    };

    // 2) 按功能路由（默认统一跟随默认模型，也可分开指定）
    const routeCard = document.createElement('div');
    routeCard.className = 'stbs-card';
    routeCard.innerHTML = `
        <div class="stbs-card-title"><span>功能模型分配</span></div>
        <div class="stbs-grid-2">
            ${AI_TASK_META.map((t) => `
                <label style="display:flex; flex-direction:column; gap:4px; font-size:12px;">
                    <span class="stbs-muted">${escapeHtml(t.label)}</span>
                    <select class="stbs-select stbs-route-sel" data-task="${t.id}">
                        <option value="">跟随默认模型</option>
                        ${profiles.map((p) => `<option value="${escapeHtml(p.id)}" ${s.aiRoutes?.[t.id] === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                    </select>
                </label>
            `).join('')}
        </div>
    `;
    body.appendChild(routeCard);
    routeCard.querySelectorAll('.stbs-route-sel').forEach((sel) => {
        sel.onchange = () => {
            if (!s.aiRoutes) s.aiRoutes = {};
            s.aiRoutes[sel.dataset.task] = sel.value;
            saveSettings();
        };
    });

    const linkHost = document.createElement('div');
    linkHost.className = 'stbs-linkcfg-host';
    body.appendChild(linkHost);
    renderLifeLinkConfigSection(linkHost, { notify });
}
