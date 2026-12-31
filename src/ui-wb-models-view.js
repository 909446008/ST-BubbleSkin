/**
 * ST-BubbleSkin · 工作台「模型」App 视图（P2b，D22 方案列表-检查器 + D23 视觉）
 * 左栏：搜索 + 新增、语言模型方案列表（默认 / 当前窗口标记）
 * 右栏：当前方案（名称 / 接口类型 / 地址与密钥 / 模型拉取与手输 / 测试连接 / 在新窗口打开 / 删除）
 *       + 底部「功能模型分配」：按功能路由到不同方案
 * 写回复用 ai-client.js；方案级多开由壳层 profileId 支持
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
import { WB_ICO, wbSegHtml, wbMoreHtml } from './ui-wb-kit.js';
import { attachWbSideResizer } from './ui-wb-kit.js';

const view = { selId: '', q: '', moreOpen: false, showKey: false, busy: '', testMap: {} };

export function renderWorkbenchModelsView(host, props = {}) {
    if (!host) return;
    const {
        profileId = '',
        notify = () => {},
        refresh = () => {},
        openProfileWindow = null,
    } = props;

    host.innerHTML = '';
    host.classList.add('has-wbv');
    const root = document.createElement('div');
    root.className = 'wbv';
    root.innerHTML = `
        <aside class="wbv-side">
            <div class="wbv-toolbar">
                <input class="stbs-input" id="wbv-md-search" placeholder="搜索方案" autocomplete="off" />
                <button type="button" class="stbs-btn stbs-btn-sm" id="wbv-md-add">${WB_ICO.plus} 新增</button>
            </div>
            <div class="wbv-list" id="wbv-md-list"></div>
            <div class="wbv-foot"><span class="wbv-note" id="wbv-md-stat"></span></div>
        </aside>
        <section class="wbv-main" id="wbv-md-main"></section>
    `;
    host.appendChild(root);
    attachWbSideResizer(root);
    const listEl = root.querySelector('#wbv-md-list');
    const mainEl = root.querySelector('#wbv-md-main');
    const searchEl = root.querySelector('#wbv-md-search');

    function currentProfile(auto = true) {
        const s = getSettings();
        const list = getAiProfiles();
        if (!view.selId || !list.some((p) => p.id === view.selId)) {
            const fromWin = profileId && list.find((p) => p.id === profileId);
            view.selId = auto ? ((fromWin || list.find((p) => p.id === s.aiDefaultProfileId) || list[0])?.id || '') : (fromWin?.id || '');
        }
        return list.find((p) => p.id === view.selId) || (auto ? (list[0] || null) : null);
    }

    function filtered() {
        const q = view.q.trim().toLowerCase();
        const s = getSettings();
        return getAiProfiles().filter((p) => !q || `${p.name} ${p.provider} ${p.model || ''}`.toLowerCase().includes(q));
    }

    function paintList(auto = true) {
        const s = getSettings();
        const cur = currentProfile(auto);
        const list = filtered();
        listEl.innerHTML = '';
        if (!list.length) listEl.innerHTML = '<div class="wbch-empty-inline">没有匹配的方案</div>';
        list.forEach((p) => {
            const row = document.createElement('div');
            row.className = `wbv-item ${cur && p.id === cur.id ? 'is-sel' : ''}`;
            row.dataset.pid = p.id;
            row.innerHTML = `
                <span class="wbv-item-txt">
                    <b class="wbv-item-name">${escapeHtml(p.name)}${p.id === s.aiDefaultProfileId ? '<em class="wbch-tag wbch-tag-user">默认</em>' : ''}${p.id === profileId ? '<em class="wbch-tag">本窗</em>' : ''}</b>
                    <small class="wbv-item-sub">${p.provider === 'custom_openai' ? '自定义接口' : '当前聊天接口'}${p.provider === 'custom_openai' && p.model ? ` · ${escapeHtml(p.model)}` : ''}</small>
                </span>
            `;
            row.onclick = () => { view.selId = p.id; view.moreOpen = false; view.showKey = false; paint(); };
            listEl.appendChild(row);
        });
        root.querySelector('#wbv-md-stat').textContent = `共 ${getAiProfiles().length} 个方案 · 默认：${escapeHtml(getAiProfiles().find((p) => p.id === s.aiDefaultProfileId)?.name || '未设')}`;
    }

    function paintMain() {
        const s = getSettings();
        const profiles = getAiProfiles();
        const cur = currentProfile();
        mainEl.innerHTML = '';
        if (!cur) {
            mainEl.innerHTML = '<div class="wbch-empty"><b>还没有模型方案</b><span>点击左侧「+ 新增」创建一个</span></div>';
            return;
        }
        const isCustom = cur.provider === 'custom_openai';
        const isDefault = s.aiDefaultProfileId === cur.id;
        const fetched = Array.isArray(cur.fetchedModels) ? cur.fetchedModels : [];
        const testRes = view.testMap[cur.id] || null;
        const busy = view.busy;
        mainEl.innerHTML = `
            <div class="wbch-head">
                <button type="button" class="wbch-back" data-act="back" aria-label="返回列表">${WB_ICO.chevL}</button>
                <div class="wbch-head-txt">
                    <div class="wbch-head-name">
                        <b>${escapeHtml(cur.name)}</b>
                        ${isDefault ? '<em class="wbch-tag wbch-tag-user">默认模型</em>' : ''}
                        ${cur.id === profileId ? '<em class="wbch-tag">本窗口</em>' : ''}
                    </div>
                    <div class="wbch-head-sub">${isCustom ? '自定义接口（OpenAI 兼容）' : '当前聊天接口'}${testRes ? ` · <span class="wbv-pill ${testRes.ok ? 'is-ok' : 'is-err'}">${testRes.ok ? `已连接 ${testRes.latencyMs} ms` : escapeHtml(testRes.error || '连接失败')}</span>` : ''}</div>
                </div>
                <div class="wbch-head-acts">
                    <button type="button" class="wbch-primary" data-act="test" ${busy ? 'disabled' : ''}>${busy === 'test' ? '测试中…' : '测试连接'}</button>
                    ${wbMoreHtml([
                        { act: 'setdef', label: isDefault ? '已是默认模型' : '设为默认模型', hidden: isDefault },
                        { act: 'newwin', label: '在新窗口打开', hidden: cur.id === profileId || typeof openProfileWindow !== 'function' },
                        { act: 'del', label: '删除方案', danger: true, hidden: profiles.length <= 1 },
                    ], view.moreOpen, 'wbv-md-more')}
                </div>
            </div>

            <div class="wbch-sec">
                <div class="wbch-sec-t">方案</div>
                <label class="wbch-field wbch-field-wide"><span>方案名称</span><input class="stbs-input" data-f="name" value="${escapeHtml(cur.name)}" autocomplete="off" /></label>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>接口类型</span><small>自定义接口走 OpenAI 兼容协议；当前聊天接口复用酒馆已配置的模型</small></div>
                    <div class="wbv-row-v">${wbSegHtml([['custom_openai', '自定义接口'], ['st_quiet', '当前聊天接口']], cur.provider === 'st_quiet' ? 'st_quiet' : 'custom_openai', 'data-prov')}</div>
                </div>
            </div>

            ${isCustom ? `
            <div class="wbch-sec">
                <div class="wbch-sec-t">接口配置</div>
                <label class="wbch-field wbch-field-wide"><span>接口地址</span><input class="stbs-input" data-f="url" placeholder="https://example.com/v1" value="${escapeHtml(cur.apiUrl || '')}" autocomplete="off" /></label>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>API 密钥</span><small>只保存在本地设置中</small></div>
                    <div class="wbv-row-v" style="flex:1; max-width:70%;">
                        <input class="stbs-input" data-f="key" type="${view.showKey ? 'text' : 'password'}" placeholder="API 密钥" value="${escapeHtml(cur.apiKey || '')}" style="flex:1; min-width:0;" autocomplete="off" />
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="eye">${view.showKey ? '隐藏' : '显示'}</button>
                    </div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>模型</span><small>${fetched.length ? `已拉取 ${fetched.length} 个可用模型` : '点击拉取列表，或直接在下方手动输入'}</small></div>
                    <div class="wbv-row-v">
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="fetch" ${busy ? 'disabled' : ''}>${busy === 'fetch' ? '获取中…' : '拉取模型'}</button>
                    </div>
                </div>
                <div class="wbv-grid">
                    <select class="stbs-select" data-f="msel" ${fetched.length === 0 ? 'disabled' : ''}>
                        ${fetched.length === 0 ? '<option value="">拉取后选择</option>' : `<option value="">选择已拉取的模型</option>${fetched.map((m) => `<option value="${escapeHtml(m)}" ${cur.model === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}`}
                    </select>
                    <input class="stbs-input" data-f="model" placeholder="或手动输入模型名" value="${escapeHtml(cur.model || '')}" autocomplete="off" />
                </div>
            </div>
            ` : ''}

            <div class="wbch-sec">
                <div class="wbch-sec-t">功能模型分配<span class="wbch-sec-sub">默认统一跟随默认模型，也可按功能单独指定</span></div>
                <div class="wbv-grid">
                    ${AI_TASK_META.map((t) => `
                        <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:4px;">
                            <span style="min-width:0;">${escapeHtml(t.label)}</span>
                            <select class="stbs-select" data-route="${t.id}">
                                <option value="">跟随默认模型</option>
                                ${profiles.map((p) => `<option value="${escapeHtml(p.id)}" ${s.aiRoutes?.[t.id] === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                            </select>
                        </label>
                    `).join('')}
                </div>
            </div>
        `;

        const persist = () => saveSettings();
        const nameEl = mainEl.querySelector('[data-f="name"]');
        nameEl.onchange = () => {
            const next = nameEl.value.trim();
            if (!next || next === cur.name) { nameEl.value = cur.name; return; }
            cur.name = next;
            saveSettings();
            refresh();
            return;
        };
        nameEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); nameEl.blur(); } };

        mainEl.querySelectorAll('[data-prov]').forEach((b) => {
            b.onclick = () => {
                if (cur.provider === b.dataset.prov) return;
                cur.provider = b.dataset.prov;
                saveSettings();
                paint();
            };
        });
        const urlEl = mainEl.querySelector('[data-f="url"]');
        if (urlEl) urlEl.onchange = () => { cur.apiUrl = urlEl.value.trim(); persist(); };
        const keyEl = mainEl.querySelector('[data-f="key"]');
        if (keyEl) keyEl.onchange = () => { cur.apiKey = keyEl.value.trim(); persist(); };
        const msel = mainEl.querySelector('[data-f="msel"]');
        if (msel) msel.onchange = () => { if (!msel.value) return; cur.model = msel.value; const mi = mainEl.querySelector('[data-f="model"]'); if (mi) mi.value = msel.value; persist(); };
        const minp = mainEl.querySelector('[data-f="model"]');
        if (minp) minp.onchange = () => { cur.model = minp.value.trim(); persist(); paint(); };

        mainEl.querySelectorAll('[data-route]').forEach((sel) => {
            sel.onchange = () => {
                if (!s.aiRoutes) s.aiRoutes = {};
                s.aiRoutes[sel.dataset.route] = sel.value;
                saveSettings();
            };
        });

        const handlers = {
            back: () => { view.selId = ''; view.moreOpen = false; paint(); },
            eye: () => { view.showKey = !view.showKey; paint(); },
            fetch: async () => {
                const u = mainEl.querySelector('[data-f="url"]')?.value.trim() ?? '';
                const k = mainEl.querySelector('[data-f="key"]')?.value.trim() ?? '';
                cur.apiUrl = u; cur.apiKey = k; saveSettings();
                view.busy = 'fetch';
                paint();
                try {
                    const ids = await fetchAvailableModels(cur.apiUrl, cur.apiKey, cur.id);
                    notify(`已获取 ${ids.length} 个模型`, 'success');
                } catch (err) {
                    notify(err.message, 'error');
                } finally {
                    view.busy = '';
                    paint();
                }
            },
            test: async () => {
                const u = mainEl.querySelector('[data-f="url"]')?.value.trim() ?? cur.apiUrl ?? '';
                const k = mainEl.querySelector('[data-f="key"]')?.value.trim() ?? cur.apiKey ?? '';
                const m = mainEl.querySelector('[data-f="model"]')?.value.trim() ?? cur.model ?? '';
                cur.apiUrl = u; cur.apiKey = k; cur.model = m; saveSettings();
                view.busy = 'test';
                paint();
                try {
                    const res = await testAiConnection(cur.id);
                    view.testMap[cur.id] = res;
                    notify(`已连接 · ${res.latencyMs} ms`, 'success');
                } catch (err) {
                    view.testMap[cur.id] = { ok: false, error: err.message };
                    notify(err.message, 'error');
                } finally {
                    view.busy = '';
                    paint();
                }
            },
            setdef: () => {
                view.moreOpen = false;
                s.aiDefaultProfileId = cur.id;
                saveSettings();
                refresh();
                notify(`默认模型已设为：${cur.name}`);
            },
            newwin: () => {
                view.moreOpen = false;
                if (typeof openProfileWindow === 'function') openProfileWindow(cur.id);
            },
            del: (e, el) => {
                bindSoftConfirm(el, () => {
                    deleteAiProfile(cur.id);
                    view.selId = '';
                    notify('已删除方案');
                    refresh();
                });
            },
        };
        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'more') return;
            const fn = handlers[act];
            if (fn) el.onclick = (e) => fn(e, el);
        });
        mainEl.querySelector('#wbv-md-more-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            view.moreOpen = !view.moreOpen;
            const menu = mainEl.querySelector('#wbv-md-more');
            if (menu) menu.hidden = !view.moreOpen;
            e.currentTarget.setAttribute('aria-expanded', String(view.moreOpen));
        });
    }

    function paint() {
        const narrow = (root.clientWidth || host.clientWidth || 999) < 560;
        const enteringNarrow = narrow && view._narrow !== true;
        view._narrow = narrow;
        if (enteringNarrow) view.selId = '';
        root.classList.toggle('is-narrow', narrow);
        paintList(!narrow);
        const list = filtered();
        const hasSel = Boolean(view.selId && list.some((p) => p.id === view.selId));
        root.classList.toggle('has-sel', hasSel);
        paintMain();
    }

    searchEl.value = view.q;
    searchEl.oninput = () => { view.q = searchEl.value; paintList(); };
    root.querySelector('#wbv-md-add').onclick = () => {
        const added = createAiProfile({ provider: 'custom_openai' });
        view.selId = added.id;
        view.moreOpen = false;
        paint();
    };

    if (typeof ResizeObserver !== 'undefined') {
        try {
            if (host.__wbvMdRO) host.__wbvMdRO.disconnect();
            let last = null;
            const ro = new ResizeObserver(() => {
                const n = (root.clientWidth || 0) < 560;
                if (n === last) return;
                last = n;
                paint();
            });
            ro.observe(root);
            host.__wbvMdRO = ro;
        } catch { /* ignore */ }
    }
    paint();
}
