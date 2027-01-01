/**
 * ST-BubbleSkin · P3 样例对照（规则 App「解析测试」工具窗）
 * - 只读：测试文本与解析结果只在内存，不写 settings、不改规则、不写回样例
 * - 复用真实解析器 testParseText，与「原文 / 解析对照」同一解析口径
 * - 修改测试文本或规则变更（config:changed 命中 rules）时实时重解析
 */

import { escapeHtml } from './utils.js';
import { getSettings, DEMO_CHAR_NAME, DEMO_CHAR_2_NAME } from './settings.js';
import { buildDynamicDefaultSample } from './preview-sample.js';
import { testParseText } from './parser.js';
import { openToolWindow } from './ui-workbench-tools.js';
import { on as onBus } from './view-bus.js';

function currentSampleText() {
    const s = getSettings();
    if (s.previewSampleText && s.previewSampleText.trim()) return s.previewSampleText;
    const demo1 = s.demoProfile?.displayName || DEMO_CHAR_NAME;
    const demo2 = s.demoProfile2?.displayName || DEMO_CHAR_2_NAME;
    return buildDynamicDefaultSample(s.ruleGroups, demo1, demo2);
}

function itemKindLabel(item) {
    if (item.kind === 'narration') return '旁白';
    return item.type === 'thought' ? '心声' : '对白';
}

function itemHtml(item, idx) {
    if (item.kind === 'narration') {
        return `
            <div class="stbs-ps-item is-narration" data-ps-idx="${idx}" data-ps-type="narration">
                <div class="stbs-ps-item-head">
                    <span class="stbs-ps-tag is-narration">旁白</span>
                    <span class="stbs-ps-no">#${idx + 1}</span>
                </div>
                <div class="stbs-ps-text">${escapeHtml(item.body || '')}</div>
            </div>
        `;
    }
    const typeCls = item.type === 'thought' ? 'is-thought' : 'is-dialogue';
    const typeKey = item.type === 'thought' ? 'thought' : 'dialogue';
    const meta = [];
    if (item.name) meta.push(`<span class="stbs-ps-name">${escapeHtml(item.name)}</span>`);
    if (item.mood) meta.push(`<span class="stbs-ps-mood">${escapeHtml(item.mood)}</span>`);
    if (item.ruleName) meta.push(`<span class="stbs-ps-rule">命中：${escapeHtml(item.ruleName)}</span>`);
    return `
        <div class="stbs-ps-item ${typeCls}" data-ps-idx="${idx}" data-ps-type="${typeKey}">
            <div class="stbs-ps-item-head">
                <span class="stbs-ps-tag ${typeCls}">${itemKindLabel(item)}</span>
                <span class="stbs-ps-no">#${idx + 1}</span>
                ${item.unclosed ? '<span class="stbs-ps-tag is-warn">未闭合</span>' : ''}
            </div>
            ${meta.length ? `<div class="stbs-ps-meta">${meta.join('')}</div>` : ''}
            <div class="stbs-ps-text">${escapeHtml(item.body || '')}</div>
        </div>
    `;
}

function renderResult(listEl, sumEl, rawText) {
    if (!rawText || !rawText.trim()) {
        sumEl.innerHTML = '';
        listEl.innerHTML = '<div class="stbs-ps-empty">粘贴一段原文，或点「带入样例」查看当前样例的解析结果</div>';
        return;
    }
    let parsed;
    try {
        parsed = testParseText(rawText, getSettings().ruleGroups) || [];
    } catch (err) {
        sumEl.innerHTML = `<span class="stbs-ps-stat is-warn">解析失败：${escapeHtml(err?.message || String(err))}</span>`;
        listEl.innerHTML = '';
        return;
    }
    let dlg = 0, tht = 0, nar = 0, unclosed = 0;
    for (const it of parsed) {
        if (it.kind === 'narration') { nar++; continue; }
        if (it.type === 'thought') tht++; else dlg++;
        if (it.unclosed) unclosed++;
    }
    sumEl.innerHTML = `
        <span class="stbs-ps-stat">共 ${parsed.length} 条</span>
        <span class="stbs-ps-stat">对白 ${dlg}</span>
        <span class="stbs-ps-stat">心声 ${tht}</span>
        <span class="stbs-ps-stat">旁白 ${nar}</span>
        ${unclosed ? `<span class="stbs-ps-stat is-warn">未闭合 ${unclosed}</span>` : ''}
    `;
    if (!parsed.length) {
        listEl.innerHTML = '<div class="stbs-ps-empty">未解析出任何内容</div>';
        return;
    }
    listEl.innerHTML = parsed.map(itemHtml).join('');
}

function mountParseSample(body, onDispose) {
    let raw = '';
    try { raw = currentSampleText(); } catch { raw = ''; }

    body.innerHTML = `
        <div class="stbs-ps">
            <div class="stbs-ps-head">
                <div class="stbs-ps-title">样例原文</div>
                <div class="stbs-ps-acts">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-ps="use-current">带入样例</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-ps="clear">清空</button>
                </div>
            </div>
            <textarea class="stbs-textarea stbs-ps-input" data-ps="input" spellcheck="false" placeholder="粘贴一段正文，按当前规则解析"></textarea>
            <div class="stbs-ps-note">修改只作用于本窗口，不写入样例与规则；未命中规则的行按旁白输出。</div>
            <div class="stbs-ps-summary" data-ps="summary"></div>
            <div class="stbs-ps-list" data-ps="list"></div>
        </div>
    `;

    const input = body.querySelector('[data-ps="input"]');
    const sumEl = body.querySelector('[data-ps="summary"]');
    const listEl = body.querySelector('[data-ps="list"]');
    input.value = raw;
    renderResult(listEl, sumEl, raw);

    let timer = null;
    const applyNow = () => {
        if (timer) { clearTimeout(timer); timer = null; }
        raw = input.value;
        renderResult(listEl, sumEl, raw);
    };
    input.addEventListener('input', () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; raw = input.value; renderResult(listEl, sumEl, raw); }, 120);
    });
    body.querySelector('[data-ps="use-current"]')?.addEventListener('click', () => {
        try { raw = currentSampleText(); } catch { raw = ''; }
        input.value = raw;
        applyNow();
    });
    body.querySelector('[data-ps="clear"]')?.addEventListener('click', () => {
        raw = '';
        input.value = '';
        applyNow();
    });

    // 规则在别处被改（config:changed → rules / all）时，按同一份测试文本重解析
    const off = onBus('config:changed', (payload) => {
        const domains = Array.isArray(payload?.domains) ? payload.domains : [];
        if (!domains.includes('all') && !domains.includes('rules')) return;
        if (!document.body.contains(listEl)) return;
        renderResult(listEl, sumEl, raw);
    });
    onDispose?.(() => {
        if (timer) { clearTimeout(timer); timer = null; }
        try { off(); } catch { /* ignore */ }
    });
}

/**
 * 打开（或置顶）规则 App 的「解析测试」工具窗。
 * @param {object} [opts]
 * @param {Function} [opts.notify]
 * @returns {string|null} 工具窗 instanceKey
 */
export function openParseSampleTool(opts = {}) {
    let offBus = null;
    return openToolWindow({
        toolId: 'parse-sample',
        target: 'main',
        title: '解析测试',
        hostAppId: 'rules',
        width: 560,
        height: 640,
        notify: opts.notify,
        mount: (body) => mountParseSample(body, (fn) => { offBus = fn; }),
        onClose: () => {
            try { offBus?.(); } catch { /* ignore */ }
            offBus = null;
        },
    });
}
