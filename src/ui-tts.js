/**
 * ST-BubbleSkin · 语音朗读设置卡片（三引擎傻瓜配置 + 音色策略 + 一键试听 + 自建教程）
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

export function renderTtsSettingsCard(container, { rerenderAll, notify }) {
    const t = getTtsConfig();
    const card = document.createElement('div');
    card.className = 'stbs-card';

    const voiceOpts = (list, cur) => list.map((v) =>
        `<option value="${escapeHtml(v.id)}" ${v.id === cur ? 'selected' : ''}>${escapeHtml(v.label)}</option>`,
    ).join('');

    const ch = getEffectiveTtsChannel();
    card.innerHTML = `
        <div class="stbs-card-h">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span>语音朗读</span>
                <span class="stbs-muted" style="font-size:11.5px; font-weight:500;">当前通道：${escapeHtml(ch.label)}</span>
            </div>
            <div style="display:flex; gap:6px;">
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-tts-test-f">试听女声</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-tts-test-m">试听男声</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-tts-stop">停止</button>
            </div>
        </div>
        <div class="stbs-base-switches">
            <label class="stbs-chk"><input type="checkbox" id="stbs-tts-en" ${t.enabled ? 'checked' : ''}/> 启用气泡朗读</label>
            <label class="stbs-chk"><input type="checkbox" id="stbs-tts-auto" ${t.autoPlayNewFloor ? 'checked' : ''}/> 新楼层自动连播</label>
            <label class="stbs-chk"><input type="checkbox" id="stbs-tts-tht" ${t.readThoughts ? 'checked' : ''}/> 朗读心声</label>
            <label class="stbs-chk"><input type="checkbox" id="stbs-tts-mood" ${t.moodModulation ? 'checked' : ''}/> 随心情微调语速</label>
            <label class="stbs-chk"><input type="checkbox" id="stbs-tts-fb" ${t.fallbackToBrowser ? 'checked' : ''}/> 失败降级浏览器语音</label>
        </div>

        <div class="stbs-row" style="margin-top:8px;">
            <span class="stbs-lbl">语音引擎</span>
            <div class="stbs-pills" id="stbs-tts-eng">
                <button type="button" class="stbs-pill ${t.engine === 'openai_edge' ? 'active' : ''}" data-e="openai_edge">Edge / OpenAI 接口</button>
                <button type="button" class="stbs-pill ${t.engine === 'http_template' ? 'active' : ''}" data-e="http_template">自定义免费站</button>
                <button type="button" class="stbs-pill ${t.engine === 'browser' ? 'active' : ''}" data-e="browser">浏览器内置</button>
            </div>
        </div>

        <div id="stbs-tts-eng-cfg" style="margin-top:6px;"></div>

        <div class="stbs-row" style="margin-top:8px;">
            <span class="stbs-lbl">音色分配</span>
            <div class="stbs-pills" id="stbs-tts-vmode">
                <button type="button" class="stbs-pill ${t.voiceMode === 'simple' ? 'active' : ''}" data-vm="simple">一男一女</button>
                <button type="button" class="stbs-pill ${t.voiceMode === 'pool' ? 'active' : ''}" data-vm="pool">按角色分声池</button>
            </div>
        </div>

        <div class="stbs-grid-2" style="margin-top:6px; gap:8px;">
            <label class="stbs-field"><span>默认女声</span><select class="stbs-select" id="stbs-tts-fv">${voiceOpts(FEMALE_VOICES, t.femaleVoice)}</select></label>
            <label class="stbs-field"><span>默认男声</span><select class="stbs-select" id="stbs-tts-mv">${voiceOpts(MALE_VOICES, t.maleVoice)}</select></label>
        </div>

        <div class="stbs-grid-2" style="margin-top:6px; gap:8px;">
            <label class="stbs-field">
                <span>未知性别策略</span>
                <select class="stbs-select" id="stbs-tts-unkmode">
                    <option value="fallback" ${t.unknownMode === 'fallback' ? 'selected' : ''}>使用保底音色</option>
                    <option value="hash" ${t.unknownMode === 'hash' ? 'selected' : ''}>按名固定分配</option>
                </select>
            </label>
            <label class="stbs-field"><span>保底音色</span><select class="stbs-select" id="stbs-tts-uv">${voiceOpts(ALL_TTS_VOICES, t.unknownVoice)}</select></label>
        </div>

        <div class="stbs-row" style="margin-top:6px;">
            <span class="stbs-lbl">基础语速</span>
            <input type="range" id="stbs-tts-spd" min="0.7" max="1.4" step="0.05" value="${Number(t.speed) || 1}" style="flex:1;" />
            <span class="stbs-muted" id="stbs-tts-spdv" style="min-width:44px; text-align:right;">${(Number(t.speed) || 1).toFixed(2)}×</span>
        </div>
        <div class="stbs-row" style="margin-top:6px;">
            <span class="stbs-lbl">基础语调</span>
            <input type="range" id="stbs-tts-pit" min="-10" max="10" step="1" value="${Number(t.pitch) || 0}" style="flex:1;" />
            <span class="stbs-muted" id="stbs-tts-pitv" style="min-width:44px; text-align:right;">${(Number(t.pitch) || 0) >= 0 ? '+' : ''}${Number(t.pitch) || 0}Hz</span>
        </div>
    `;

    const engCfg = card.querySelector('#stbs-tts-eng-cfg');
    const renderEngCfg = () => {
        if (t.engine === 'openai_edge') {
            engCfg.innerHTML = `
                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:6px;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-tts-pre" data-u="/_edgetts/v1/audio/speech">同源代理</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-tts-pre" data-u="https://api.openai.com/v1/audio/speech">OpenAI 标准</button>
                </div>
                <div class="stbs-grid-2" style="gap:8px;">
                    <label class="stbs-field"><span>接口地址</span><input class="stbs-input" id="stbs-tts-url" placeholder="/_edgetts/v1/audio/speech" value="${escapeHtml(t.apiUrl)}" /></label>
                    <label class="stbs-field"><span>密钥（同源可留空）</span><input class="stbs-input" type="password" id="stbs-tts-key" placeholder="可选 Bearer Token" value="${escapeHtml(t.apiKey)}" /></label>
                </div>
            `;
            engCfg.querySelectorAll('.stbs-tts-pre').forEach((b) => { b.onclick = () => { t.apiUrl = b.dataset.u; saveSettings(); renderEngCfg(); }; });
            engCfg.querySelector('#stbs-tts-url').onchange = (e) => { t.apiUrl = e.target.value.trim(); saveSettings(); };
            engCfg.querySelector('#stbs-tts-key').onchange = (e) => { t.apiKey = e.target.value.trim(); saveSettings(); };
        } else if (t.engine === 'http_template') {
            engCfg.innerHTML = `
                <label class="stbs-field"><span>请求方式</span><select class="stbs-select" id="stbs-tts-hm"><option value="GET" ${t.httpMethod === 'GET' ? 'selected' : ''}>GET</option><option value="POST" ${t.httpMethod === 'POST' ? 'selected' : ''}>POST</option></select></label>
                <label class="stbs-field" style="margin-top:6px;"><span>URL 模板池（每行一个，自动轮询）</span><textarea class="stbs-textarea" id="stbs-tts-hu" rows="2" placeholder="https://example.com/tts?text={{text}}&voice={{voice}}">${escapeHtml(t.httpTemplateUrl)}</textarea></label>
                ${t.httpMethod === 'POST' ? `<label class="stbs-field" style="margin-top:6px;"><span>JSON Body 模板</span><input class="stbs-input" id="stbs-tts-hb" value="${escapeHtml(t.httpTemplateBody)}" /></label>` : ''}
            `;
            engCfg.querySelector('#stbs-tts-hm').onchange = (e) => { t.httpMethod = e.target.value; saveSettings(); renderEngCfg(); };
            engCfg.querySelector('#stbs-tts-hu').onchange = (e) => { t.httpTemplateUrl = e.target.value.trim(); saveSettings(); };
            const hb = engCfg.querySelector('#stbs-tts-hb');
            if (hb) hb.onchange = (e) => { t.httpTemplateBody = e.target.value; saveSettings(); };
        } else {
            engCfg.innerHTML = '<div class="stbs-muted">使用浏览器内置语音，Edge 浏览器自动优先匹配微软自然音色。</div>';
        }
    };
    renderEngCfg();

    card.querySelector('#stbs-tts-en').onchange = (e) => { t.enabled = e.target.checked; saveSettings(); rerenderAll?.(); };
    card.querySelector('#stbs-tts-auto').onchange = (e) => { t.autoPlayNewFloor = e.target.checked; saveSettings(); };
    card.querySelector('#stbs-tts-tht').onchange = (e) => { t.readThoughts = e.target.checked; saveSettings(); };
    card.querySelector('#stbs-tts-mood').onchange = (e) => { t.moodModulation = e.target.checked; saveSettings(); };
    card.querySelector('#stbs-tts-fb').onchange = (e) => { t.fallbackToBrowser = e.target.checked; saveSettings(); };

    card.querySelectorAll('#stbs-tts-eng button').forEach((b) => {
        b.onclick = () => {
            t.engine = b.dataset.e; saveSettings();
            card.querySelectorAll('#stbs-tts-eng button').forEach((x) => x.classList.toggle('active', x === b));
            renderEngCfg();
        };
    });
    card.querySelectorAll('#stbs-tts-vmode button').forEach((b) => {
        b.onclick = () => {
            t.voiceMode = b.dataset.vm; saveSettings();
            card.querySelectorAll('#stbs-tts-vmode button').forEach((x) => x.classList.toggle('active', x === b));
        };
    });

    card.querySelector('#stbs-tts-fv').onchange = (e) => { t.femaleVoice = e.target.value; saveSettings(); };
    card.querySelector('#stbs-tts-mv').onchange = (e) => { t.maleVoice = e.target.value; saveSettings(); };
    card.querySelector('#stbs-tts-unkmode').onchange = (e) => { t.unknownMode = e.target.value; saveSettings(); };
    card.querySelector('#stbs-tts-uv').onchange = (e) => { t.unknownVoice = e.target.value; saveSettings(); };
    card.querySelector('#stbs-tts-spd').oninput = (e) => {
        t.speed = Number(e.target.value) || 1;
        card.querySelector('#stbs-tts-spdv').textContent = `${t.speed.toFixed(2)}×`;
        saveSettings();
    };
    card.querySelector('#stbs-tts-pit').oninput = (e) => {
        t.pitch = Math.round(Number(e.target.value) || 0);
        card.querySelector('#stbs-tts-pitv').textContent = `${t.pitch >= 0 ? '+' : ''}${t.pitch}Hz`;
        saveSettings();
    };

    const statusEl = document.createElement('div');
    statusEl.className = 'stbs-muted';
    statusEl.style.marginTop = '6px';
    card.appendChild(statusEl);

    const runTest = (name, gender, text) => {
        const t0 = performance.now();
        statusEl.textContent = '合成试听中…';
        statusEl.style.color = '';
        speakNow({
            name, gender, text,
            onStart: () => { statusEl.textContent = `播放中 · ${Math.round(performance.now() - t0)} ms`; statusEl.style.color = '#22c55e'; },
            onEnd: () => { if (statusEl.textContent.startsWith('播放中')) statusEl.textContent = '试听完成'; },
            onError: (err) => { statusEl.textContent = `试听失败：${err?.message || '请求失败'}`; statusEl.style.color = '#ef4444'; notify?.(`试听失败：${err?.message}`, 'error'); },
        });
    };
    card.querySelector('#stbs-tts-test-f').onclick = () => runTest('林晚', 'female', '雨下大了，先进来喝杯热茶吧。');
    card.querySelector('#stbs-tts-test-m').onclick = () => runTest('沈砚', 'male', '放心，这件事交给我来处理。');
    card.querySelector('#stbs-tts-stop').onclick = () => { stopSpeak(); statusEl.textContent = '已停止'; statusEl.style.color = ''; };

    container.appendChild(card);
}
