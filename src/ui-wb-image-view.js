/**
 * ST-BubbleSkin · 工作台「生图」App 视图（P2b，D22 方案列表-检查器 + D23 视觉）
 * 左栏：搜索 + 新增、生图引擎方案列表（默认 / 本窗标记）
 * 右栏：方案设置（引擎协议 / 提示词风格 / 桥接状态 / 接口参数 / 固定提示词 / 测试生图）
 * 写回复用 image-profiles.js 与 image-gen.js；方案级多开由壳层 profileId 支持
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
import { generateAvatarImage, detectBaibaiStatus, detectZhihuijiStatus } from './image-gen.js';
import { WB_ICO, wbSegHtml, wbMoreHtml, wbSwHtml } from './ui-wb-kit.js';
import { attachWbSideResizer } from './ui-wb-kit.js';

const view = { selId: '', q: '', moreOpen: false, showKey: false, busy: '', testOut: '', testImg: '' };

const ENGINE_OPTS = [
    ['metheus', 'Metheus-Qing'],
    ['baibai', '原版柏宝绘'],
    ['zhihuiji', '智绘姬'],
    ['openai', 'OpenAI 兼容'],
    ['nai', '第三方 NovelAI'],
];

export function renderWorkbenchImageView(host, props = {}) {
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
                <input class="stbs-input" id="wbv-ig-search" placeholder="搜索方案" autocomplete="off" />
                <button type="button" class="stbs-btn stbs-btn-sm" id="wbv-ig-add">${WB_ICO.plus} 新增</button>
            </div>
            <div class="wbv-list" id="wbv-ig-list"></div>
            <div class="wbv-foot"><span class="wbv-note" id="wbv-ig-stat"></span></div>
        </aside>
        <section class="wbv-main" id="wbv-ig-main"></section>
    `;
    host.appendChild(root);
    attachWbSideResizer(root);
    const listEl = root.querySelector('#wbv-ig-list');
    const mainEl = root.querySelector('#wbv-ig-main');
    const searchEl = root.querySelector('#wbv-ig-search');

    function currentProfile(auto = true) {
        const s = getSettings();
        const list = getImageProfiles();
        if (!view.selId || !list.some((p) => p.id === view.selId)) {
            const fromWin = profileId && list.find((p) => p.id === profileId);
            view.selId = auto ? ((fromWin || list.find((p) => p.id === s.imageDefaultProfileId) || list[0])?.id || '') : (fromWin?.id || '');
        }
        return list.find((p) => p.id === view.selId) || (auto ? (list[0] || null) : null);
    }

    function filtered() {
        const q = view.q.trim().toLowerCase();
        return getImageProfiles().filter((p) => !q || `${p.name} ${p.engine}`.toLowerCase().includes(q));
    }

    function engineLabel(engine) {
        return (ENGINE_OPTS.find(([id]) => id === engine) || ['', engine || '未设置'])[1];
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
                    <b class="wbv-item-name">${escapeHtml(p.name)}${p.id === s.imageDefaultProfileId ? '<em class="wbch-tag wbch-tag-user">默认</em>' : ''}${p.id === profileId ? '<em class="wbch-tag">本窗</em>' : ''}</b>
                    <small class="wbv-item-sub">${escapeHtml(engineLabel(p.engine))}${p.model ? ` · ${escapeHtml(p.model)}` : ''}</small>
                </span>
            `;
            row.onclick = () => { view.selId = p.id; view.moreOpen = false; view.showKey = false; view.testOut = ''; view.testImg = ''; paint(); };
            listEl.appendChild(row);
        });
        root.querySelector('#wbv-ig-stat').textContent = `共 ${getImageProfiles().length} 个方案 · 默认：${escapeHtml(getImageProfiles().find((p) => p.id === s.imageDefaultProfileId)?.name || '未设')}`;
    }

    function paintMain() {
        const s = getSettings();
        const profiles = getImageProfiles();
        const cur = currentProfile(false);
        mainEl.innerHTML = '';
        if (!cur) {
            mainEl.innerHTML = '<div class="wbch-empty"><b>选择一个生图方案</b><span>或点击左侧「+ 新增」创建</span></div>';
            return;
        }
        const isBaibai = cur.engine === 'baibai';
        const isZhihuiji = cur.engine === 'zhihuiji';
        const isBridge = isBaibai || isZhihuiji;
        let bridgeStatus = null;
        try { bridgeStatus = isBaibai ? detectBaibaiStatus() : (isZhihuiji ? detectZhihuijiStatus() : null); } catch { /* ignore */ }
        const isDefault = s.imageDefaultProfileId === cur.id;
        const busy = view.busy;
        const autoRead = s.imageAutoReadContext !== false;
        const wDefault = isZhihuiji ? 832 : 512;

        mainEl.innerHTML = `
            <div class="wbch-head">
                <button type="button" class="wbch-back" data-act="back" aria-label="返回列表">${WB_ICO.chevL}</button>
                <div class="wbch-head-txt">
                    <div class="wbch-head-name">
                        <b>${escapeHtml(cur.name)}</b>
                        ${isDefault ? '<em class="wbch-tag wbch-tag-user">默认引擎</em>' : ''}
                        ${cur.id === profileId ? '<em class="wbch-tag">本窗口</em>' : ''}
                    </div>
                    <div class="wbch-head-sub">${escapeHtml(engineLabel(cur.engine))} · 提示词风格：${cur.promptStyle === 'tags' ? 'Tag 标签' : '自然语言'}</div>
                </div>
                <div class="wbch-head-acts">
                    ${wbMoreHtml([
                        { act: 'setdef', label: '设为默认引擎', hidden: isDefault },
                        { act: 'newwin', label: '在新窗口打开', hidden: cur.id === profileId || typeof openProfileWindow !== 'function' },
                        { act: 'del', label: '删除方案', danger: true, hidden: profiles.length <= 1 },
                    ], view.moreOpen, 'wbv-ig-more')}
                </div>
            </div>

            <div class="wbch-sec">
                <div class="wbch-sec-t">方案</div>
                <label class="wbch-field wbch-field-wide"><span>方案名称</span><input class="stbs-input" data-f="name" value="${escapeHtml(cur.name)}" autocomplete="off" /></label>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>写提示词时自动读取角色卡与对话描写</span><small>关闭后仅用角色名与手填补充</small></div>
                    <div class="wbv-row-v">${wbSwHtml(autoRead, 'data-act="autoread"', autoRead ? '已开启' : '已关闭')}</div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>引擎协议</span></div>
                    <div class="wbv-row-v"><select class="stbs-select" data-f="engine">
                        ${ENGINE_OPTS.map(([id, lb]) => `<option value="${id}" ${cur.engine === id ? 'selected' : ''}>${lb}</option>`).join('')}
                    </select></div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>提示词风格</span></div>
                    <div class="wbv-row-v">${wbSegHtml([['natural', '自然语言'], ['tags', 'Tag 标签']], cur.promptStyle === 'tags' ? 'tags' : 'natural', 'data-pstyle')}</div>
                </div>
            </div>

            ${isBridge && bridgeStatus ? `
            <div class="wbch-sec">
                <div class="wbch-sec-t">桥接状态</div>
                <div class="wbv-card">
                    <div class="wbv-card-t">
                        <span class="wbv-pill ${bridgeStatus.ready ? 'is-ok' : 'is-err'}">${bridgeStatus.ready ? '已连接' : '未就绪'}</span>
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="recheck">刷新状态</button>
                    </div>
                    <div class="wbv-note"><b>${escapeHtml(bridgeStatus.label || '')}</b> · ${escapeHtml(bridgeStatus.detail || '')}</div>
                </div>
                ${isBaibai ? `
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>同步存入柏宝绘图库</span></div>
                    <div class="wbv-row-v">${wbSwHtml(Boolean(cur.saveToHostGallery), 'data-act="savehost"')}</div>
                </div>` : `
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>目标尺寸</span></div>
                    <div class="wbv-row-v">
                        <input type="number" class="stbs-input is-num" data-f="w" value="${Number(cur.width) || 832}" title="宽度" />
                        <span class="wbv-note">×</span>
                        <input type="number" class="stbs-input is-num" data-f="h" value="${Number(cur.height) || 832}" title="高度" />
                    </div>
                </div>`}
            </div>
            ` : `
            <div class="wbch-sec">
                <div class="wbch-sec-t">接口配置</div>
                <label class="wbch-field wbch-field-wide"><span>接口地址</span><input class="stbs-input" data-f="url" placeholder="${cur.engine === 'metheus' ? '/_metheus/img/generate' : '完整生图接口地址'}" value="${escapeHtml(cur.apiUrl || '')}" autocomplete="off" /></label>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>API 密钥</span></div>
                    <div class="wbv-row-v" style="flex:1; max-width:70%;">
                        <input class="stbs-input" data-f="key" type="${view.showKey ? 'text' : 'password'}" placeholder="${cur.engine === 'metheus' ? 'X-Metheus-Token' : (cur.engine === 'nai' ? '第三方 NovelAI API Key' : 'API Key')}" value="${escapeHtml(cur.apiKey || '')}" style="flex:1; min-width:0;" autocomplete="off" />
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="eye">${view.showKey ? '隐藏' : '显示'}</button>
                    </div>
                </div>
                <div class="wbv-grid">
                    <label class="wbch-field" style="flex-direction:column;align-items:stretch;gap:4px;"><span style="min-width:0;">模型名</span><input class="stbs-input" data-f="model" placeholder="如 MOSS / nai-diffusion-4" value="${escapeHtml(cur.model || '')}" autocomplete="off" /></label>
                    <div class="wbv-row wbv-row-stack">
                        <div class="wbv-row-k"><span>目标尺寸</span></div>
                        <div class="wbv-row-v" style="max-width:none;">
                            <input type="number" class="stbs-input is-num" data-f="w" value="${Number(cur.width) || wDefault}" title="宽度" />
                            <span class="wbv-note">×</span>
                            <input type="number" class="stbs-input is-num" data-f="h" value="${Number(cur.height) || wDefault}" title="高度" />
                        </div>
                    </div>
                    <div class="wbv-row">
                        <div class="wbv-row-k"><span>步数</span></div>
                        <div class="wbv-row-v"><input type="number" class="stbs-input is-num" data-f="steps" value="${Number(cur.steps) || 20}" /></div>
                    </div>
                    <div class="wbv-row">
                        <div class="wbv-row-k"><span>CFG</span></div>
                        <div class="wbv-row-v"><input type="number" step="0.5" class="stbs-input is-num" data-f="cfg" value="${Number(cur.cfg) || 5}" /></div>
                    </div>
                </div>
            </div>
            `}

            <div class="wbch-sec">
                <div class="wbch-sec-t">固定正向头部提示词
                    <button type="button" class="wbch-link" data-act="resethead">${isBridge ? '填入内置模板' : '恢复内置'}</button>
                </div>
                <textarea class="stbs-textarea wbv-textarea" data-f="head" style="min-height:72px;" placeholder="${isBridge ? '留空则完全沿用原扩展内的固定提示词' : ''}">${escapeHtml(cur.headPrompt || '')}</textarea>
                ${!isZhihuiji ? `
                <div class="wbv-card-t" style="margin-top:4px;"><span>固定反向提示词</span></div>
                <textarea class="stbs-textarea wbv-textarea" data-f="neg" style="min-height:60px;" placeholder="${isBridge ? '留空则沿用原扩展内的负面提示词' : ''}">${escapeHtml(cur.negativePrompt || '')}</textarea>` : ''}
            </div>

            <div class="wbch-sec">
                <div class="wbch-sec-t">测试生图</div>
                <div class="wbv-row" style="align-items:stretch; flex-direction:column; gap:6px;">
                    <div class="wbv-actions" style="flex-wrap:nowrap;">
                        <input class="stbs-input" id="wbv-ig-test-p" placeholder="测试词（如：银发少女，温柔微笑）" style="flex:1; min-width:0; height:30px; font-size:12px;" autocomplete="off" />
                        <button type="button" class="wbch-primary" data-act="test" ${busy ? 'disabled' : ''}>${busy === 'test' ? '生成中…' : '测试生图'}</button>
                    </div>
                    <div id="wbv-ig-test-out" class="wbv-actions">
                        ${view.testImg ? `<img src="${escapeHtml(view.testImg)}" style="width:72px;height:72px;border-radius:10px;object-fit:cover;border:1px solid var(--wb-line);" alt="测试结果" />` : ''}
                        ${view.testOut ? `<span class="wbv-note">${escapeHtml(view.testOut)}</span>` : ''}
                    </div>
                </div>
            </div>
        `;

        const nameEl = mainEl.querySelector('[data-f="name"]');
        nameEl.onchange = () => {
            const next = nameEl.value.trim();
            if (!next || next === cur.name) { nameEl.value = cur.name; return; }
            cur.name = next; saveSettings(); refresh();
        };
        nameEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); nameEl.blur(); } };
        const engSel = mainEl.querySelector('[data-f="engine"]');
        engSel.onchange = () => { cur.engine = engSel.value; saveSettings(); view.testOut = ''; view.testImg = ''; paint(); };
        mainEl.querySelectorAll('[data-pstyle]').forEach((b) => {
            b.onclick = () => { cur.promptStyle = b.dataset.pstyle; saveSettings(); paint(); };
        });
        const bindVal = (sel, fn) => { const el = mainEl.querySelector(sel); if (el) el.onchange = (e) => { fn(e.target.value); saveSettings(); }; };
        bindVal('[data-f="url"]', (v) => { cur.apiUrl = v.trim(); });
        bindVal('[data-f="key"]', (v) => { cur.apiKey = v.trim(); });
        bindVal('[data-f="model"]', (v) => { cur.model = v.trim(); });
        bindVal('[data-f="w"]', (v) => { cur.width = Math.max(256, Number(v) || wDefault); });
        bindVal('[data-f="h"]', (v) => { cur.height = Math.max(256, Number(v) || wDefault); });
        bindVal('[data-f="steps"]', (v) => { cur.steps = Math.max(1, Number(v) || 20); });
        bindVal('[data-f="cfg"]', (v) => { cur.cfg = Number(v) || 5; });
        bindVal('[data-f="head"]', (v) => { cur.headPrompt = v; });
        bindVal('[data-f="neg"]', (v) => { cur.negativePrompt = v; });

        const handlers = {
            back: () => { view.selId = ''; view.moreOpen = false; paint(); },
            eye: () => { view.showKey = !view.showKey; paint(); },
            autoread: () => { s.imageAutoReadContext = !(s.imageAutoReadContext !== false); saveSettings(); paint(); },
            recheck: () => paint(),
            savehost: () => { cur.saveToHostGallery = !cur.saveToHostGallery; saveSettings(); paint(); },
            resethead: () => {
                const isTags = cur.promptStyle === 'tags';
                cur.headPrompt = isTags ? DEFAULT_HEAD_TAGS : DEFAULT_HEAD_NATURAL;
                if (!isZhihuiji) cur.negativePrompt = isTags ? DEFAULT_NEG_TAGS : DEFAULT_NEG_NATURAL;
                saveSettings(); paint();
            },
            test: async () => {
                const pTxt = mainEl.querySelector('#wbv-ig-test-p')?.value.trim() || (cur.promptStyle === 'tags' ? '1girl, silver hair, gentle smile' : '银发少女，温柔微笑');
                view.busy = 'test'; view.testOut = '正在生成…'; view.testImg = '';
                paint();
                try {
                    const blob = await generateAvatarImage({
                        profileId: cur.id,
                        prompt: pTxt,
                        onProgress: (msg) => {
                            const out = mainEl.querySelector('#wbv-ig-test-out');
                            view.testOut = msg;
                            if (out) out.innerHTML = `<span class="wbv-note">${escapeHtml(msg)}</span>`;
                        },
                    });
                    if (view.testImg) { try { URL.revokeObjectURL(view.testImg); } catch { /* ignore */ } }
                    view.testImg = URL.createObjectURL(blob);
                    view.testOut = '生成成功';
                } catch (err) {
                    view.testOut = err.message || '生成失败';
                } finally {
                    view.busy = '';
                    paint();
                }
            },
            setdef: () => {
                view.moreOpen = false;
                s.imageDefaultProfileId = cur.id; saveSettings(); refresh();
                notify(`默认生图引擎：${cur.name}`);
            },
            newwin: () => { view.moreOpen = false; if (typeof openProfileWindow === 'function') openProfileWindow(cur.id); },
            del: (e, el) => {
                bindSoftConfirm(el, () => {
                    deleteImageProfile(cur.id);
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
        mainEl.querySelector('#wbv-ig-more-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            view.moreOpen = !view.moreOpen;
            const menu = mainEl.querySelector('#wbv-ig-more');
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
    root.querySelector('#wbv-ig-add').onclick = () => {
        const a = createImageProfile('metheus');
        view.selId = a.id;
        view.moreOpen = false;
        paint();
    };

    if (typeof ResizeObserver !== 'undefined') {
        try {
            if (host.__wbvIgRO) host.__wbvIgRO.disconnect();
            let last = null;
            const ro = new ResizeObserver(() => {
                const n = (root.clientWidth || 0) < 560;
                if (n === last) return;
                last = n;
                paint();
            });
            ro.observe(root);
            host.__wbvIgRO = ro;
        } catch { /* ignore */ }
    }
    paint();
}
