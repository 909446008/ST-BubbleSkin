/**
 * ST-BubbleSkin · 规则 -> 提示词缝合工坊
 * 将目标气泡格式协议 + 主提示词（如预设原文）+ 参考/副提示词（如世界书心声规则）无冲突融合，
 * 并以中英对照的白话反馈拆解每一处修改、原英文块含义与调整思路。
 */

import { escapeHtml } from './utils.js';
import { stitchPromptsWithAI, copyTextToClipboard } from './prompt-studio.js';

const stitchState = {
    baseMode: 'standard',
    langPref: 'follow',
    mainPrompt: '',
    extraPrompt: '',
    userNote: '',
    result: null,
};

const ACTION_CLASS = {
    保留: 'keep',
    替换: 'replace',
    新增: 'add',
    精简: 'trim',
};

export function renderPromptStitchPanel(body, { createAiStatusBanner, openStitchPromptEditor, notify }) {
    body.appendChild(createAiStatusBanner('promptStitch'));

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>提示词缝合</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-st-edit-sys">编辑缝合指令</button>
        </div>
        <div class="stbs-row">
            <span style="font-size:12px; color:var(--stbs-ui-muted);">目标格式</span>
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-st-base ${stitchState.baseMode === 'standard' ? 'active' : ''}" data-b="standard">标准块格式</button>
                <button type="button" class="stbs-pill stbs-st-base ${stitchState.baseMode === 'active' ? 'active' : ''}" data-b="active">当前已启用规则</button>
            </div>
        </div>
        <div class="stbs-row">
            <span style="font-size:12px; color:var(--stbs-ui-muted);">输出语言</span>
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-st-lang ${stitchState.langPref === 'follow' ? 'active' : ''}" data-l="follow">跟随主提示词</button>
                <button type="button" class="stbs-pill stbs-st-lang ${stitchState.langPref === 'zh' ? 'active' : ''}" data-l="zh">中文</button>
                <button type="button" class="stbs-pill stbs-st-lang ${stitchState.langPref === 'en' ? 'active' : ''}" data-l="en">英文</button>
            </div>
        </div>
        <div class="stbs-st-field">
            <label class="stbs-st-lb" for="stbs-st-main">主提示词（选填，保留原有骨架与无关规则）</label>
            <textarea class="stbs-textarea" id="stbs-st-main" style="min-height:84px;" placeholder="贴入现有预设里的格式/叙事控制块（如 &lt;ta_rule_format_control&gt;...），留空则生成独立规范">${escapeHtml(stitchState.mainPrompt)}</textarea>
        </div>
        <div class="stbs-st-field">
            <label class="stbs-st-lb" for="stbs-st-extra">参考 / 副提示词（选填，提取创作条件并清洗冲突旧格式）</label>
            <textarea class="stbs-textarea" id="stbs-st-extra" style="min-height:84px;" placeholder="贴入世界书里的心声/对白要求，自动提取触发条件与质量规范、替换掉旧标签">${escapeHtml(stitchState.extraPrompt)}</textarea>
        </div>
        <div class="stbs-st-field">
            <label class="stbs-st-lb" for="stbs-st-note">额外要求（选填）</label>
            <input class="stbs-input" id="stbs-st-note" placeholder="如：心声控制在 15–40 字、保留原 XML 外壳、重点讲清英文条款改动" value="${escapeHtml(stitchState.userNote)}" />
        </div>
        <div class="stbs-row">
            <div style="display:flex; gap:6px;">
                <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-st-run">开始缝合</button>
                <button type="button" class="stbs-btn" id="stbs-st-clear">清空</button>
            </div>
            <span id="stbs-st-status" class="stbs-muted"></span>
        </div>
        <div id="stbs-st-out" style="display:flex; flex-direction:column; gap:8px;"></div>
    `;
    body.appendChild(card);

    const outSlot = card.querySelector('#stbs-st-out');
    const stEl = card.querySelector('#stbs-st-status');
    const mainEl = card.querySelector('#stbs-st-main');
    const extraEl = card.querySelector('#stbs-st-extra');
    const noteEl = card.querySelector('#stbs-st-note');

    const syncInputs = () => {
        stitchState.mainPrompt = mainEl.value;
        stitchState.extraPrompt = extraEl.value;
        stitchState.userNote = noteEl.value;
    };
    mainEl.oninput = syncInputs;
    extraEl.oninput = syncInputs;
    noteEl.oninput = syncInputs;

    card.querySelector('#stbs-st-edit-sys').onclick = () => openStitchPromptEditor();
    card.querySelectorAll('.stbs-st-base').forEach((b) => {
        b.onclick = () => {
            stitchState.baseMode = b.dataset.b;
            card.querySelectorAll('.stbs-st-base').forEach((x) => x.classList.toggle('active', x === b));
        };
    });
    card.querySelectorAll('.stbs-st-lang').forEach((b) => {
        b.onclick = () => {
            stitchState.langPref = b.dataset.l;
            card.querySelectorAll('.stbs-st-lang').forEach((x) => x.classList.toggle('active', x === b));
        };
    });

    const renderResult = () => {
        outSlot.innerHTML = '';
        const res = stitchState.result;
        if (!res) return;
        const box = document.createElement('div');
        box.className = 'stbs-st-res';
        box.innerHTML = `
            <div class="stbs-row">
                <b>缝合成品</b>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-st-copy">复制成品</button>
            </div>
            <textarea class="stbs-textarea" id="stbs-st-final" style="min-height:170px;">${escapeHtml(res.stitchedPrompt)}</textarea>
            ${res.summary ? `<div class="stbs-st-summary">${escapeHtml(res.summary)}</div>` : ''}
            ${res.changes?.length ? `
                <div class="stbs-st-changes">
                    <div class="stbs-st-subhead">改动明细（中英对照）</div>
                    ${res.changes.map((c) => `
                        <div class="stbs-st-chg">
                            <span class="stbs-st-act stbs-st-act-${ACTION_CLASS[c.action] || 'keep'}">${escapeHtml(c.action)}</span>
                            <div class="stbs-st-chg-body">
                                <b>${escapeHtml(c.section)}</b>
                                <div>${escapeHtml(c.detail)}</div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            ` : ''}
            ${res.rationale ? `
                <div class="stbs-st-rationale">
                    <div class="stbs-st-subhead">调整思路</div>
                    <div>${escapeHtml(res.rationale)}</div>
                </div>
            ` : ''}
        `;
        const finalTa = box.querySelector('#stbs-st-final');
        finalTa.oninput = () => { res.stitchedPrompt = finalTa.value; };
        box.querySelector('#stbs-st-copy').onclick = async () => {
            const ok = await copyTextToClipboard(finalTa.value);
            notify(ok ? '已复制缝合结果' : '复制失败，请手动复制', ok ? 'success' : 'warning');
        };
        outSlot.appendChild(box);
    };

    card.querySelector('#stbs-st-clear').onclick = () => {
        stitchState.mainPrompt = '';
        stitchState.extraPrompt = '';
        stitchState.userNote = '';
        stitchState.result = null;
        mainEl.value = ''; extraEl.value = ''; noteEl.value = '';
        stEl.textContent = '';
        renderResult();
    };

    card.querySelector('#stbs-st-run').onclick = async (e) => {
        syncInputs();
        const btn = e.currentTarget;
        btn.disabled = true;
        stEl.textContent = '正在分析冲突并缝合…';
        try {
            stitchState.result = await stitchPromptsWithAI({
                baseMode: stitchState.baseMode,
                mainPrompt: stitchState.mainPrompt,
                extraPrompt: stitchState.extraPrompt,
                userNote: stitchState.userNote,
                langPref: stitchState.langPref,
            });
            stEl.textContent = '缝合完成';
            renderResult();
        } catch (err) {
            stEl.textContent = `失败：${err.message}`;
            notify(err.message, 'error');
        } finally {
            btn.disabled = false;
        }
    };

    renderResult();
}
