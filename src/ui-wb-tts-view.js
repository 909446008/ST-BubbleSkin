/**
 * ST-BubbleSkin · 工作台「语音」App 视图（P2b 表单型，D22 左栏分段 + 右栏分组卡片）
 * 分段：开关 / 引擎 / 音色 / 语速；试听与当前通道状态常驻左栏底部
 * 写回复用 tts.js（getTtsConfig / getEffectiveTtsChannel / speakNow / stopSpeak）
 */

import { escapeHtml } from './utils.js';
import { saveSettings } from './settings.js';
import {
    getTtsConfig,
    getEffectiveTtsChannel,
    FEMALE_VOICES,
    MALE_VOICES,
    ALL_TTS_VOICES,
    speakNow,
    stopSpeak,
} from './tts.js';
import { WB_ICO, wbSegHtml, wbSwHtml } from './ui-wb-kit.js';
import { attachWbSideResizer } from './ui-wb-kit.js';

const view = { tab: 'switch', status: '', statusKind: '' };

const TABS = [
    ['switch', '行为', '朗读开关与自动播放'],
    ['engine', '引擎', '语音通道与接口'],
    ['voice', '音色', '男女声与分声池'],
    ['rate', '语速', '基础语速与语调'],
];

export function renderWorkbenchTtsView(host, props = {}) {
    if (!host) return;
    const { notify = () => {}, onRerenderAll = () => {} } = props;
    host.innerHTML = '';
    host.classList.add('has-wbv');
    const root = document.createElement('div');
    root.className = 'wbv';
    root.innerHTML = `
        <aside class="wbv-side">
            <div class="wbv-tabs" style="padding:10px 10px 6px;"><span class="wbv-note">语音朗读</span></div>
            <div class="wbv-list" id="wbv-tts-nav"></div>
            <div class="wbv-foot" style="flex-direction:column; align-items:stretch; gap:6px;">
                <div class="wbv-note" id="wbv-tts-channel"></div>
                <div class="wbv-actions" id="wbv-tts-tests" style="flex-wrap:nowrap;">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="test-f">试听女声</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="test-m">试听男声</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="stop">停止</button>
                </div>
                <div class="wbv-note" id="wbv-tts-status"></div>
            </div>
        </aside>
        <section class="wbv-main" id="wbv-tts-main"></section>
    `;
    host.appendChild(root);
    attachWbSideResizer(root);
    const navEl = root.querySelector('#wbv-tts-nav');
    const mainEl = root.querySelector('#wbv-tts-main');

    function voiceOpts(list, cur) {
        return list.map((v) => `<option value="${escapeHtml(v.id)}" ${v.id === cur ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('');
    }

    function paintNav() {
        navEl.innerHTML = '';
        TABS.forEach(([id, label, desc]) => {
            const row = document.createElement('div');
            row.className = `wbv-item ${view.tab === id ? 'is-sel' : ''}`;
            row.dataset.tab = id;
            row.innerHTML = `
                <span class="wbv-item-txt">
                    <b class="wbv-item-name">${label}</b>
                    <small class="wbv-item-sub">${desc}</small>
                </span>
                <span class="wbv-item-thumb" style="width:14px;height:14px;background:none;color:var(--stbs-ui-muted);">${WB_ICO.chevR}</span>
            `;
            row.onclick = () => { view.tab = id; paint(); };
            navEl.appendChild(row);
        });
        root.querySelector('#wbv-tts-channel').textContent = `当前通道：${getEffectiveTtsChannel().label}`;
        const statusEl = root.querySelector('#wbv-tts-status');
        statusEl.textContent = view.status;
        statusEl.style.color = view.statusKind === 'ok' ? 'var(--wb-ok)' : (view.statusKind === 'err' ? 'var(--wb-danger)' : '');
    }

    function paintMain() {
        const t = getTtsConfig();
        mainEl.innerHTML = '';
        if (view.tab === 'switch') {
            mainEl.innerHTML = `
                <div class="wbch-head">
                    <div class="wbch-head-txt"><div class="wbch-head-name"><b>朗读行为</b></div><div class="wbch-head-sub">控制哪些内容会被朗读、什么时候自动播</div></div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">开关</div>
                    ${swRow('启用气泡朗读', t.enabled, 'enabled', '总开关，关闭后所有气泡都不朗读')}
                    ${swRow('新楼层自动连播', t.autoPlayNewFloor, 'autoPlayNewFloor', '新消息到达后自动排队播放')}
                    ${swRow('朗读心声', t.readThoughts, 'readThoughts', '心声气泡同样朗读')}
                    ${swRow('随心情微调语速', t.moodModulation, 'moodModulation', '根据情绪色标微调停顿与语速')}
                    ${swRow('失败降级浏览器语音', t.fallbackToBrowser, 'fallbackToBrowser', '接口失败时改用本地浏览器语音')}
                </div>
                <div class="wbv-note">修改即时保存并作用于桌面预览。</div>
            `;
        } else if (view.tab === 'engine') {
            const eng = t.engine;
            const cfg = eng === 'openai_edge' ? `
                <div class="wbv-actions" style="margin-bottom:2px;">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-pre="/_edgetts/v1/audio/speech">同源代理</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-pre="https://api.openai.com/v1/audio/speech">OpenAI 标准</button>
                </div>
                <label class="wbch-field wbch-field-wide"><span>接口地址</span><input class="stbs-input" data-f="apiUrl" placeholder="/_edgetts/v1/audio/speech" value="${escapeHtml(t.apiUrl || '')}" autocomplete="off" /></label>
                <label class="wbch-field wbch-field-wide"><span>密钥（同源可留空）</span><input class="stbs-input" type="password" data-f="apiKey" placeholder="可选 Bearer Token" value="${escapeHtml(t.apiKey || '')}" autocomplete="off" /></label>
            ` : (eng === 'http_template' ? `
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>请求方式</span></div>
                    <div class="wbv-row-v">${wbSegHtml([['GET', 'GET'], ['POST', 'POST']], t.httpMethod === 'POST' ? 'POST' : 'GET', 'data-hm')}</div>
                </div>
                <label class="wbch-field wbch-field-wide wbch-field-col"><span>URL 模板池（每行一个，自动轮询）</span>
                    <textarea class="stbs-textarea" data-f="httpTemplateUrl" style="min-height:64px;" placeholder="https://example.com/tts?text={{text}}&voice={{voice}}">${escapeHtml(t.httpTemplateUrl || '')}</textarea>
                </label>
                ${t.httpMethod === 'POST' ? `<label class="wbch-field wbch-field-wide"><span>JSON Body 模板</span><input class="stbs-input" data-f="httpTemplateBody" value="${escapeHtml(t.httpTemplateBody || '')}" autocomplete="off" /></label>` : ''}
            ` : '<div class="wbv-note">使用浏览器内置语音，Edge 浏览器自动优先匹配微软自然音色。</div>');
            mainEl.innerHTML = `
                <div class="wbch-head">
                    <div class="wbch-head-txt"><div class="wbch-head-name"><b>语音引擎</b></div><div class="wbch-head-sub">${escapeHtml(getEffectiveTtsChannel().label)}</div></div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">引擎</div>
                    ${wbSegHtml([['openai_edge', 'Edge / OpenAI 接口'], ['http_template', '自定义免费站'], ['browser', '浏览器内置']], eng, 'data-eng')}
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">引擎配置</div>
                    <div style="display:flex; flex-direction:column; gap:8px;">${cfg}</div>
                </div>
            `;
        } else if (view.tab === 'voice') {
            mainEl.innerHTML = `
                <div class="wbch-head">
                    <div class="wbch-head-txt"><div class="wbch-head-name"><b>音色分配</b></div><div class="wbch-head-sub">默认男女声、分声池与未知性别兜底</div></div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">分配方式</div>
                    ${wbSegHtml([['simple', '一男一女'], ['pool', '按角色分声池']], t.voiceMode === 'pool' ? 'pool' : 'simple', 'data-vm')}
                    <div class="wbv-note">按角色分声池时，每个角色可在「角色」App 检查器里单独指定音色、语速与语调。</div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">默认音色</div>
                    <label class="wbch-field wbch-field-wide"><span>默认女声</span><select class="stbs-select" data-f="femaleVoice">${voiceOpts(FEMALE_VOICES, t.femaleVoice)}</select></label>
                    <label class="wbch-field wbch-field-wide"><span>默认男声</span><select class="stbs-select" data-f="maleVoice">${voiceOpts(MALE_VOICES, t.maleVoice)}</select></label>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">未知性别</div>
                    <div class="wbv-row">
                        <div class="wbv-row-k"><span>策略</span></div>
                        <div class="wbv-row-v"><select class="stbs-select" data-f="unknownMode">
                            <option value="fallback" ${t.unknownMode === 'fallback' ? 'selected' : ''}>使用保底音色</option>
                            <option value="hash" ${t.unknownMode === 'hash' ? 'selected' : ''}>按名固定分配</option>
                        </select></div>
                    </div>
                    <label class="wbch-field wbch-field-wide"><span>保底音色</span><select class="stbs-select" data-f="unknownVoice">${voiceOpts(ALL_TTS_VOICES, t.unknownVoice)}</select></label>
                </div>
            `;
        } else {
            const spd = Number(t.speed) || 1;
            const pit = Number(t.pitch) || 0;
            mainEl.innerHTML = `
                <div class="wbch-head">
                    <div class="wbch-head-txt"><div class="wbch-head-name"><b>基础语速与语调</b></div><div class="wbch-head-sub">角色未单独设置时使用</div></div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">语速</div>
                    <div class="wbv-row">
                        <div class="wbv-row-k"><span>基础语速</span></div>
                        <div class="wbv-row-v" style="flex:1; max-width:none;">
                            <input type="range" data-f="speed" min="0.7" max="1.4" step="0.05" value="${spd}" style="flex:1; accent-color:var(--wb-accent);" />
                            <em class="wbv-note" data-v="speed" style="font-style:normal; min-width:44px; text-align:right;">${spd.toFixed(2)}×</em>
                        </div>
                    </div>
                    <div class="wbch-sec-t" style="margin-top:8px;">语调</div>
                    <div class="wbv-row">
                        <div class="wbv-row-k"><span>基础语调</span></div>
                        <div class="wbv-row-v" style="flex:1; max-width:none;">
                            <input type="range" data-f="pitch" min="-10" max="10" step="1" value="${pit}" style="flex:1; accent-color:var(--wb-accent);" />
                            <em class="wbv-note" data-v="pitch" style="font-style:normal; min-width:44px; text-align:right;">${pit >= 0 ? '+' : ''}${pit}Hz</em>
                        </div>
                    </div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">试听</div>
                    <div class="wbv-actions">
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="test-f">试听女声</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="test-m">试听男声</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="stop">停止</button>
                    </div>
                    <div class="wbv-note">试听使用当前引擎与默认音色，不受角色专属设置影响。</div>
                </div>
            `;
        }
        bindMain();
    }

    function swRow(label, on, key, hint) {
        return `<div class="wbv-row"><div class="wbv-row-k"><span>${label}</span><small>${hint}</small></div><div class="wbv-row-v">${wbSwHtml(Boolean(on), `data-sw="${key}"`)}</div></div>`;
    }

    function bindMain() {
        const t = getTtsConfig();
        mainEl.querySelectorAll('.wbch-back').forEach((b) => { b.onclick = () => { view.tab = 'switch'; paint(); }; });

        mainEl.querySelectorAll('[data-sw]').forEach((btn) => {
            btn.onclick = () => {
                const k = btn.dataset.sw;
                t[k] = !t[k];
                saveSettings();
                if (k === 'enabled') onRerenderAll();
                paint();
            };
        });

        mainEl.querySelectorAll('[data-eng]').forEach((b) => {
            b.onclick = () => { t.engine = b.dataset.eng; saveSettings(); paint(); };
        });
        mainEl.querySelectorAll('[data-hm]').forEach((b) => {
            b.onclick = () => { t.httpMethod = b.dataset.hm; saveSettings(); paint(); };
        });
        mainEl.querySelectorAll('[data-pre]').forEach((b) => {
            b.onclick = () => { t.apiUrl = b.dataset.pre; saveSettings(); paint(); };
        });
        mainEl.querySelectorAll('[data-vm]').forEach((b) => {
            b.onclick = () => { t.voiceMode = b.dataset.vm; saveSettings(); paint(); };
        });

        const bindVal = (sel, fn) => {
            mainEl.querySelectorAll(sel).forEach((el) => { el.onchange = (e) => { fn(e.target.value); saveSettings(); }; });
        };
        bindVal('[data-f="apiUrl"]', (v) => { t.apiUrl = v.trim(); });
        bindVal('[data-f="apiKey"]', (v) => { t.apiKey = v.trim(); });
        bindVal('[data-f="httpTemplateUrl"]', (v) => { t.httpTemplateUrl = v.trim(); });
        bindVal('[data-f="httpTemplateBody"]', (v) => { t.httpTemplateBody = v; });
        bindVal('[data-f="femaleVoice"]', (v) => { t.femaleVoice = v; });
        bindVal('[data-f="maleVoice"]', (v) => { t.maleVoice = v; });
        bindVal('[data-f="unknownMode"]', (v) => { t.unknownMode = v; });
        bindVal('[data-f="unknownVoice"]', (v) => { t.unknownVoice = v; });

        const spdEl = mainEl.querySelector('[data-f="speed"]');
        if (spdEl) spdEl.oninput = (e) => {
            t.speed = Number(e.target.value) || 1;
            const v = mainEl.querySelector('[data-v="speed"]');
            if (v) v.textContent = `${t.speed.toFixed(2)}×`;
            saveSettings();
        };
        const pitEl = mainEl.querySelector('[data-f="pitch"]');
        if (pitEl) pitEl.oninput = (e) => {
            t.pitch = Math.round(Number(e.target.value) || 0);
            const v = mainEl.querySelector('[data-v="pitch"]');
            if (v) v.textContent = `${t.pitch >= 0 ? '+' : ''}${t.pitch}Hz`;
            saveSettings();
        };

        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'test-f') el.onclick = () => runTest('林晚', 'female', '雨下大了，先进来喝杯热茶吧。');
            else if (act === 'test-m') el.onclick = () => runTest('沈砚', 'male', '放心，这件事交给我来处理。');
            else if (act === 'stop') el.onclick = () => { stopSpeak(); view.status = '已停止'; view.statusKind = ''; paintNav(); };
        });
    }

    function runTest(name, gender, text) {
        const t0 = performance.now();
        view.status = '合成试听中…';
        view.statusKind = '';
        paintNav();
        speakNow({
            name, gender, text,
            onStart: () => { view.status = `播放中 · ${Math.round(performance.now() - t0)} ms`; view.statusKind = 'ok'; paintNav(); },
            onEnd: () => { if (view.status.startsWith('播放中')) { view.status = '试听完成'; view.statusKind = ''; paintNav(); } },
            onError: (err) => {
                view.status = `试听失败：${err?.message || '请求失败'}`;
                view.statusKind = 'err';
                paintNav();
                notify?.(`试听失败：${err?.message}`, 'error');
            },
        });
    }

    function paint() {
        const narrow = (root.clientWidth || host.clientWidth || 999) < 560;
        root.classList.toggle('is-stack', narrow);
        paintNav();
        paintMain();
    }

    // 左栏底部试听按钮（事件委托绑定一次）
    root.querySelectorAll('#wbv-tts-tests [data-act]').forEach((el) => {
        const act = el.dataset.act;
        el.onclick = () => {
            if (act === 'test-f') runTest('林晚', 'female', '雨下大了，先进来喝杯热茶吧。');
            else if (act === 'test-m') runTest('沈砚', 'male', '放心，这件事交给我来处理。');
            else if (act === 'stop') { stopSpeak(); view.status = '已停止'; view.statusKind = ''; paintNav(); }
        };
    });

    if (typeof ResizeObserver !== 'undefined') {
        try {
            if (host.__wbvTtsRO) host.__wbvTtsRO.disconnect();
            let last = null;
            const ro = new ResizeObserver(() => {
                const n = (root.clientWidth || 0) < 560;
                if (n === last) return;
                last = n;
                paint();
            });
            ro.observe(root);
            host.__wbvTtsRO = ro;
        } catch { /* ignore */ }
    }
    paint();
}
