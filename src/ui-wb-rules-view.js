/**
 * ST-BubbleSkin · 工作台「规则」App 视图（P2b 表单型，D22 左栏分段 + 右栏分组卡片）
 * 分段：格式提示词 / 提示词缝合 / 多行块 / 单行对白 / 单行心声
 * 右栏底部统一「原文 / 解析效果」并排对照；写回复用 prompt-studio / format-inject / parser / settings
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { makeCopyIconButton } from './ui-copy-btn.js';
import {
    getSettings, saveSettings, restoreStandardRuleOnly,
    DEFAULT_BLOCK_DIALOGUE_TYPES, DEFAULT_BLOCK_THOUGHT_TYPES,
} from './settings.js';
import {
    getDynamicDefaultFormatPrompt,
    getEffectiveFormatPrompt,
    setFormatPromptOverride,
    isCustomFormatPrompt,
    copyTextToClipboard,
} from './prompt-studio.js';
import { compileHumanTemplateToRule } from './parser.js';
import { renderPromptStitchPanel } from './ui-prompt-stitch.js';
import {
    injectFormatPromptToWorldInfo,
    injectFormatPromptToAuthorNote,
    removeFormatPromptFromWorldInfo,
    removeFormatPromptFromAuthorNote,
    getFormatInjectStatus,
} from './format-inject.js';
import { createWallpaperPreview } from './ui-wallpaper-preview.js';
import { openParseSampleTool } from './ui-wb-parse-sample.js';
import { WB_ICO, wbSegHtml, wbMoreHtml, wbSwHtml, wbEmptyHtml, wbEmptyTextHtml, renderWbTabNav, createWbStackShell } from './ui-wb-kit.js';

const view = {
    tab: 'prompt',        // prompt | stitch | block | dialogueRules | thoughtRules
    addOpen: false,
    addKind: 'block',
    editKey: '',
    moreOpen: false,
    addMode: 'human',
    aiOpen: false,
};

const TAB_DEFS = [
    ['prompt', '格式提示词', '注入酒馆的格式约束'],
    ['stitch', '提示词缝合', '多份格式提示词融合'],
    ['block', '多行块规则', '对白与心声共用'],
    ['dialogueRules', '单行对白规则', '单行正则解析'],
    ['thoughtRules', '单行心声规则', '单行正则解析'],
];

// P4b 窗口直达：规则卡高亮短暂保留，窗口重挂 / RO 重绘后仍能补上（只作用于当前规则窗）
let wgFocusFlash = { key: '', until: 0, mainEl: null, timer: null };

function applyRuleFocusFlash(mainEl) {
    const f = wgFocusFlash;
    if (!mainEl || !f.key || Date.now() > f.until) return null;
    const card = mainEl.querySelector(`[data-rkey="${f.key.replace(/"/g, '\\"')}"]`);
    if (card) card.classList.add('is-wg-focus');
    return card;
}

function setRuleFocusFlash(key, mainEl) {
    if (wgFocusFlash.timer) clearTimeout(wgFocusFlash.timer);
    wgFocusFlash = { key, until: Date.now() + 2600, mainEl, timer: null };
    wgFocusFlash.timer = setTimeout(() => {
        const cur = wgFocusFlash;
        cur.key = '';
        try { cur.mainEl?.querySelectorAll('.wbv-card.is-wg-focus').forEach((x) => x.classList.remove('is-wg-focus')); } catch { /* ignore */ }
    }, 2600);
    return applyRuleFocusFlash(mainEl);
}

export function renderWorkbenchRulesView(host, props = {}) {
    if (!host) return;
    const {
        mode = 'dark',
        notify = () => {},
        onRerenderAll = () => {},
        triggerRuleReparse = () => {},
        renderLiveCanvas = () => {},
        createAiStatusBanner = null,
        openInlineAiFormat = null,
        openStitchPromptEditor = null,
    } = props;

    // P4b 窗口直达：组件卡点规则 → 切到对应分段并定位规则卡（focus 由窗口管理器消费一次）
    let pendingRuleFocus = '';
    if (props.focus && props.focus.kind === 'rule') {
        const f = props.focus;
        const tabMap = { prompt: 'prompt', stitch: 'stitch', block: 'block', dialogueRules: 'dialogueRules', thoughtRules: 'thoughtRules' };
        if (tabMap[f.tab]) view.tab = tabMap[f.tab];
        if (f.ruleId && ['block', 'dialogueRules', 'thoughtRules'].includes(view.tab)) pendingRuleFocus = `${view.tab}:${f.ruleId}`;
        view.addOpen = false; view.moreOpen = false; view.aiOpen = false; view.editKey = '';
    }
    try { host.__wbvRulesPreview?.destroy?.(); } catch { /* ignore */ }
    host.innerHTML = '';
    host.classList.add('has-wbv');
    const root = document.createElement('div');
    root.className = 'wbv';
    root.innerHTML = `
        <aside class="wbv-side">
            <div class="wbv-tabs" style="padding:10px 10px 6px;"><span class="wbv-note">解析与提示词</span></div>
            <div class="wbv-list" id="wbv-rule-nav"></div>
            <div class="wbv-foot"><span class="wbv-note" id="wbv-rule-stat"></span></div>
        </aside>
        <section class="wbv-main" id="wbv-rule-main"></section>
    `;
    host.appendChild(root);
    const shell = createWbStackShell({ root, host, paint: () => paint(), roKey: '__wbvRuleRO' });
    shell.mount();
    const navEl = root.querySelector('#wbv-rule-nav');
    const mainEl = root.querySelector('#wbv-rule-main');

    function ruleStats() {
        const rg = getSettings().ruleGroups || {};
        const blks = rg.blockRules || [];
        const dlgs = rg.dialogueRules || [];
        const thts = rg.thoughtRules || [];
        const cnt = (arr) => `${arr.filter((r) => r && r.enabled).length}/${arr.length}`;
        return { blks, dlgs, thts, summary: { block: cnt(blks), dialogueRules: cnt(dlgs), thoughtRules: cnt(thts) } };
    }

    function paintNav() {
        const st = ruleStats();
        renderWbTabNav(navEl, TAB_DEFS, view.tab, (id) => {
            view.tab = id; view.addOpen = false; view.editKey = ''; view.moreOpen = false; view.aiOpen = false; paint();
        }, {
            withChevron: false,
            tagOf: (id) => (st.summary[id] !== undefined ? `<em class="wbch-tag">${st.summary[id]}</em>` : ''),
            subOf: (id, label, desc) => (st.summary[id] !== undefined ? `${st.summary[id]} 启用 · ${desc}` : desc),
        });
        const all = st.blks.length + st.dlgs.length + st.thts.length;
        root.querySelector('#wbv-rule-stat').textContent = `共 ${all} 条解析规则`;
    }

    // ---------- 并排对照 ----------
    function renderCompare() {
        const s = getSettings();
        const wrap = document.createElement('div');
        wrap.className = 'wbch-sec';
        wrap.innerHTML = `
            <div class="wbch-sec-t">原文 / 解析对照<span class="wbch-sec-sub">改规则或改原文后即时重解析</span></div>
            <div class="wbv-split">
                <div style="display:flex; flex-direction:column; gap:5px; min-width:0;">
                    <div class="wbv-pane-title">原文样例</div>
                    <textarea class="stbs-textarea wbv-textarea" data-cf="sample" style="min-height:150px;">${escapeHtml(s.previewSampleText || '')}</textarea>
                    <div class="wbv-note">留空则使用动态默认样例</div>
                </div>
                <div style="display:flex; flex-direction:column; gap:5px; min-width:0;">
                    <div class="wbv-pane-title">解析效果</div>
                    <div class="wbv-parse-preview" data-cf="preview"></div>
                </div>
            </div>
        `;
        const ta = wrap.querySelector('[data-cf="sample"]');
        const pvHost = wrap.querySelector('[data-cf="preview"]');
        if (ta) {
            let timer = null;
            ta.oninput = () => {
                if (timer) clearTimeout(timer);
                timer = setTimeout(() => {
                    timer = null;
                    const cur = getSettings();
                    cur.previewSampleText = ta.value;
                    saveSettings();
                    try { host.__wbvRulesPreview?.redrawNow?.('rules-sample'); } catch { /* ignore */ }
                }, 400);
            };
            ta.onchange = () => {
                const cur = getSettings();
                cur.previewSampleText = ta.value;
                saveSettings();
                try { host.__wbvRulesPreview?.redrawNow?.('rules-sample'); } catch { /* ignore */ }
            };
        }
        return { wrap, pvHost };
    }

    function mountPreview(pvHost) {
        if (!pvHost) return;
        try {
            const preview = createWallpaperPreview({
                host: pvHost,
                getEffMode: () => (mode === 'light' ? 'light' : 'dark'),
                getScenario: () => ({ mode: 'default' }),
                getDrafts: () => ({}),
            });
            preview.mount(pvHost);
            preview.redrawNow('rules');
            host.__wbvRulesPreview = preview;
        } catch (err) { console.warn('[wbv rules] 预览挂载失败', err); }
    }

    // ---------- 格式提示词 ----------
    function paintPrompt() {
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt">
                    <div class="wbch-head-name"><b>格式提示词</b></div>
                    <div class="wbch-head-sub">告诉酒馆 AI 用哪套格式输出气泡、心声与旁白</div>
                </div>
                <div class="wbch-head-acts">
                    <span data-cp-slot></span>
                    <button type="button" class="wbch-primary" data-act="ai-format">${view.aiOpen ? '收起 AI 定制' : 'AI 定制'}</button>
                    ${wbMoreHtml([
                        { act: 'restore', label: '恢复默认提示词', hidden: !isCustomFormatPrompt() },
                        { act: 'inj-world', label: '注入世界书' },
                        { act: 'inj-note', label: '注入作者注释' },
                        { act: 'inj-preset', label: '复制到预设' },
                    ], view.moreOpen, 'wbv-rule-more')}
                </div>
            </div>
            <div id="wbv-rule-inject-status" class="wbv-actions"></div>
            <div id="wbv-rule-ai-slot"></div>
            <div class="wbch-sec">
                <textarea class="stbs-textarea wbv-textarea" data-f="fmt" style="min-height:220px;"></textarea>
                <div class="wbv-note">修改自动保存；与默认提示词一致时视为跟随默认。</div>
            </div>
        `;
        const ta = mainEl.querySelector('[data-f="fmt"]');
        ta.value = getEffectiveFormatPrompt();
        mainEl.querySelector('[data-cp-slot]')?.appendChild(makeCopyIconButton({ getText: () => ta.value, notify: props.notify, title: '复制格式提示词' }));
        const statusEl = mainEl.querySelector('#wbv-rule-inject-status');
        const paintStatus = () => {
            const stt = getFormatInjectStatus(ta.value.trim());
            const chips = [];
            if (stt.world) chips.push(`<span class="wbv-pill ${stt.worldOutdated ? 'is-err' : 'is-ok'}">世界书${stt.worldOutdated ? ' · 有更新' : ' · 已注入'}</span><button type="button" class="stbs-btn stbs-btn-sm" data-inj-act="update-world">更新世界书</button><button type="button" class="stbs-btn stbs-btn-sm" data-inj-act="remove-world">移除世界书</button>`);
            if (stt.note) chips.push(`<span class="wbv-pill ${stt.noteOutdated ? 'is-err' : 'is-ok'}">作者注释${stt.noteOutdated ? ' · 有更新' : ' · 已注入'}</span><button type="button" class="stbs-btn stbs-btn-sm" data-inj-act="update-note">更新作者注释</button><button type="button" class="stbs-btn stbs-btn-sm" data-inj-act="remove-note">移除作者注释</button>`);
            statusEl.innerHTML = chips.join('');
            statusEl.style.display = chips.length ? 'flex' : 'none';
            const rb = mainEl.querySelector('#wbv-rule-more [data-act="restore"]');
            if (rb) rb.hidden = !isCustomFormatPrompt();
        };
        paintStatus();

        let saveTimer = null;
        ta.addEventListener('input', () => {
            if (saveTimer) clearTimeout(saveTimer);
            saveTimer = setTimeout(() => {
                saveTimer = null;
                setFormatPromptOverride(ta.value.trim() === getDynamicDefaultFormatPrompt().trim() ? '' : ta.value);
                paintStatus();
                try { host.__wbvRulesPreview?.redrawNow?.('rules-format'); } catch { /* ignore */ }
            }, 350);
        });

        statusEl.onclick = async (e) => {
            const act = e.target.closest('[data-inj-act]')?.dataset.injAct;
            if (!act) return;
            const text = ta.value.trim();
            if (act === 'update-world') {
                const r = await injectFormatPromptToWorldInfo(text);
                notify(r.ok ? '已更新世界书' : `更新失败：${r.message}`, r.ok ? 'success' : 'error');
            } else if (act === 'remove-world') {
                const r = await removeFormatPromptFromWorldInfo();
                notify(r.ok ? '已移除世界书' : `移除失败：${r.message}`, r.ok ? 'success' : 'error');
            } else if (act === 'update-note') {
                const r = await injectFormatPromptToAuthorNote(text);
                notify(r.ok ? '已更新作者注释' : `更新失败：${r.message}`, r.ok ? 'success' : 'error');
            } else if (act === 'remove-note') {
                await removeFormatPromptFromAuthorNote();
                notify('已移除作者注释', 'success');
            }
            paintStatus();
        };

        const aiSlot = mainEl.querySelector('#wbv-rule-ai-slot');
        if (view.aiOpen) {
            try {
                openInlineAiFormat?.(aiSlot, {
                    onApplyPrompt: (promptText) => {
                        setFormatPromptOverride(promptText);
                        ta.value = getEffectiveFormatPrompt();
                        paintStatus();
                    },
                });
            } catch (err) { console.warn('[wbv rules] AI 格式定制挂载失败', err); }
        }
        const handlers = {
            'ai-format': () => { view.aiOpen = !view.aiOpen; view.moreOpen = false; paintPrompt(); },
            restore: () => {
                view.moreOpen = false;
                setFormatPromptOverride('');
                ta.value = getDynamicDefaultFormatPrompt();
                paintStatus();
                notify('已恢复默认提示词');
            },
            'inj-world': async () => {
                view.moreOpen = false;
                const r = await injectFormatPromptToWorldInfo(ta.value.trim());
                notify(r.ok ? (r.action === 'created' ? '已写入世界书' : '已更新世界书') : `注入失败：${r.message}`, r.ok ? 'success' : 'error');
                paintStatus();
            },
            'inj-note': async () => {
                view.moreOpen = false;
                const r = await injectFormatPromptToAuthorNote(ta.value.trim());
                notify(r.ok ? '已写入作者注释' : `注入失败：${r.message}`, r.ok ? 'success' : 'error');
                paintStatus();
            },
            'inj-preset': async () => {
                view.moreOpen = false;
                const ok = await copyTextToClipboard(ta.value.trim());
                notify(ok ? '已复制，请粘贴到提示词管理' : '复制失败', ok ? 'success' : 'warning');
            },
        };
        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'more') return;
            const fn = handlers[act];
            if (fn) el.onclick = (e) => fn(e, el);
        });
        mainEl.querySelector('#wbv-rule-more-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            view.moreOpen = !view.moreOpen;
            const menu = mainEl.querySelector('#wbv-rule-more');
            if (menu) menu.hidden = !view.moreOpen;
            e.currentTarget.setAttribute('aria-expanded', String(view.moreOpen));
        });
    }

    // ---------- 提示词缝合 ----------
    function paintStitch() {
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt">
                    <div class="wbch-head-name"><b>提示词缝合</b></div>
                    <div class="wbch-head-sub">把目标格式协议与参考提示词无冲突融合</div>
                </div>
                <div class="wbch-head-acts">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="stitch-sys">编辑缝合指令</button>
                </div>
            </div>
            <div id="wbv-rule-stitch-slot"></div>
        `;
        mainEl.querySelector('[data-act="stitch-sys"]').onclick = () => {
            if (typeof openStitchPromptEditor === 'function') openStitchPromptEditor();
        };
        const slot = mainEl.querySelector('#wbv-rule-stitch-slot');
        try {
            renderPromptStitchPanel(slot, { createAiStatusBanner, openStitchPromptEditor, notify });
        } catch (err) { console.warn('[wbv rules] 缝合面板挂载失败', err); slot.innerHTML = wbEmptyTextHtml('提示词缝合面板加载失败'); }
    }

    // ---------- 解析规则 ----------
    function ruleSummary(r, kind) {
        if (kind === 'block') return `开始 ${r.openPattern || ''} · 结束 ${r.closePattern || ''}`;
        return `${r.pattern || ''} · 姓名#${r.nameGroup || 0} 心情#${r.moodGroup || 0} 正文#${r.bodyGroup || 1}`;
    }

    function editFormHtml(r, kind) {
        if (kind === 'block') {
            const dlgStr = r.dialogueTypes || DEFAULT_BLOCK_DIALOGUE_TYPES;
            const thtStr = r.thoughtTypes || DEFAULT_BLOCK_THOUGHT_TYPES;
            return `
                <div class="wbv-card" style="border-color:var(--wb-accent-line);">
                    <input class="stbs-input" data-e="name" placeholder="规则名称" value="${escapeHtml(r.name || '')}" />
                    <input class="stbs-input" data-e="open" placeholder="开始行正则" value="${escapeHtml(r.openPattern || '')}" />
                    <input class="stbs-input" data-e="close" placeholder="结束行正则" value="${escapeHtml(r.closePattern || '')}" />
                    <div class="wbv-grid">
                        <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">对白类型词</span><input class="stbs-input" data-e="dlg" value="${escapeHtml(dlgStr)}" /></label>
                        <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">心声类型词</span><input class="stbs-input" data-e="tht" value="${escapeHtml(thtStr)}" /></label>
                    </div>
                    <div class="wbv-actions">
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" data-e="save">保存</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" data-e="cancel">取消</button>
                    </div>
                </div>
            `;
        }
        return `
            <div class="wbv-card" style="border-color:var(--wb-accent-line);">
                <input class="stbs-input" data-e="name" placeholder="规则名称" value="${escapeHtml(r.name || '')}" />
                <input class="stbs-input" data-e="pattern" placeholder="正则表达式" value="${escapeHtml(r.pattern || '')}" />
                <div class="wbv-grid-3">
                    <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">姓名组</span><input type="number" min="0" class="stbs-input" data-e="ng" value="${r.nameGroup || 0}" /></label>
                    <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">心情组</span><input type="number" min="0" class="stbs-input" data-e="mg" value="${r.moodGroup || 0}" /></label>
                    <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">正文组</span><input type="number" min="1" class="stbs-input" data-e="bg" value="${r.bodyGroup || 1}" /></label>
                </div>
                <div class="wbv-actions">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" data-e="save">保存</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-e="cancel">取消</button>
                </div>
            </div>
        `;
    }

    function addFormHtml(kind) {
        if (view.addKind !== kind) return '';
        const isBlk = kind === 'block';
        return `
            <div class="wbv-card" style="border-color:var(--wb-accent-line);">
                <div class="wbv-card-t"><span>添加规则 · ${isBlk ? '多行块' : (kind === 'thoughtRules' ? '单行心声' : '单行对白')}</span><button type="button" class="stbs-btn stbs-btn-sm" data-a="cancel">收起</button></div>
                ${isBlk ? `
                    <input class="stbs-input" data-a="b-name" placeholder="规则名称" />
                    <input class="stbs-input" data-a="b-open" placeholder="开始行正则，如：^\\s*\\[\\[SAY\\|([^\\]]+)\\]\\]\\s*$" />
                    <input class="stbs-input" data-a="b-close" placeholder="结束行正则，如：^\\s*\\[\\[/SAY\\]\\]\\s*$" />
                    <div class="wbv-grid">
                        <input class="stbs-input" data-a="b-dlg" placeholder="对白类型词" value="${escapeHtml(DEFAULT_BLOCK_DIALOGUE_TYPES)}" />
                        <input class="stbs-input" data-a="b-tht" placeholder="心声类型词" value="${escapeHtml(DEFAULT_BLOCK_THOUGHT_TYPES)}" />
                    </div>
                ` : `
                    <div class="wbv-actions" style="flex-wrap:nowrap;">
                        <input class="stbs-input" data-a="r-name" placeholder="规则名称" style="flex:1; min-width:0;" />
                        ${wbSegHtml([['human', '快捷模板'], ['regex', '正则表达式']], view.addMode, 'data-am')}
                    </div>
                    ${view.addMode === 'human' ? `
                        <input class="stbs-input" data-a="r-tpl" placeholder="模板示例：【言|{name}|{mood}|{text}】" />
                        <div class="wbv-note">变量：{name} 姓名、{mood} 心情、{text} 正文</div>
                    ` : `
                        <input class="stbs-input" data-a="r-pat" placeholder="正则表达式" />
                        <div class="wbv-grid-3">
                            <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">姓名组</span><input type="number" min="0" class="stbs-input" data-a="r-ng" value="1" /></label>
                            <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">心情组</span><input type="number" min="0" class="stbs-input" data-a="r-mg" value="0" /></label>
                            <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">正文组</span><input type="number" min="1" class="stbs-input" data-a="r-bg" value="2" /></label>
                        </div>
                    `}
                `}
                <div class="wbv-actions">
                    <button type="button" class="wbch-primary" data-a="save">保存规则</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-a="cancel">取消</button>
                </div>
            </div>
        `;
    }

    const dataKey = (kind) => (kind === 'block' ? 'blockRules' : kind);

    function paintRules(kind) {
        const rg = getSettings().ruleGroups || {};
        const list = Array.isArray(rg[dataKey(kind)]) ? rg[dataKey(kind)] : [];
        const title = kind === 'block' ? '多行块规则' : (kind === 'dialogueRules' ? '单行对白规则' : '单行心声规则');
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt">
                    <div class="wbch-head-name"><b>${title}</b><em class="wbch-tag">${list.filter((r) => r && r.enabled).length} / ${list.length} 启用</em></div>
                    <div class="wbch-head-sub">${kind === 'block' ? '成对起止标记包裹的对白或心声块' : (kind === 'thoughtRules' ? '匹配单行心声格式的正则' : '匹配单行对白格式的正则')}</div>
                </div>
                <div class="wbch-head-acts">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="parse-test">解析测试</button>
                    <button type="button" class="wbch-primary" data-act="add-toggle">${view.addOpen && view.addKind === kind ? '收起添加' : '+ 添加规则'}</button>
                    ${wbMoreHtml([
                        { act: 'ai-rules', label: view.aiOpen ? '收起 AI 生成' : 'AI 生成规则' },
                        { act: 'restore-rules', label: '恢复标准规则' },
                    ], view.moreOpen, 'wbv-rule-more')}
                </div>
            </div>
            <div id="wbv-rule-ai-slot"></div>
            ${addFormHtml(kind)}
            <div style="display:flex; flex-direction:column; gap:8px;" id="wbv-rule-cards"></div>
        `;
        const cardsEl = mainEl.querySelector('#wbv-rule-cards');
        if (!list.length) cardsEl.innerHTML = wbEmptyTextHtml('暂无规则，点击「+ 添加规则」新建');
        list.forEach((r, idx) => {
            const key = `${kind}:${r.id || idx}`;
            const card = document.createElement('div');
            card.className = 'wbv-card';
            card.dataset.rkey = key;
            const editing = view.editKey === key;
            card.innerHTML = `
                <div class="wbv-card-t">
                    <span class="wbv-chip-row">
                        ${wbSwHtml(Boolean(r.enabled), 'data-en', r.enabled ? '已启用' : '已停用')}
                        <b style="font-size:12.5px; color:var(--stbs-ui-title);">${escapeHtml(r.name || '未命名规则')}</b>
                        ${r.builtin ? '<em class="wbch-tag">内置</em>' : '<em class="wbch-tag">自建</em>'}
                    </span>
                    <span class="wbv-actions">
                        <button type="button" class="stbs-btn stbs-btn-sm" data-edit>${editing ? '收起' : '编辑'}</button>
                        <button type="button" class="wbv-iconbtn wbv-danger" data-del title="删除规则">×</button>
                    </span>
                </div>
                ${r.desc ? `<div class="wbv-note">${escapeHtml(r.desc)}</div>` : ''}
                <div class="wbv-code">${escapeHtml(ruleSummary(r, kind))}</div>
                ${kind === 'block' ? `<div class="wbv-note">对白词：${escapeHtml(r.dialogueTypes || DEFAULT_BLOCK_DIALOGUE_TYPES)} · 心声词：${escapeHtml(r.thoughtTypes || DEFAULT_BLOCK_THOUGHT_TYPES)}</div>` : ''}
                <div data-edit-slot></div>
            `;
            card.querySelector('[data-en]').onclick = (e) => {
                r.enabled = !r.enabled;
                e.currentTarget.classList.toggle('is-on', r.enabled);
                e.currentTarget.setAttribute('aria-checked', String(r.enabled));
                saveSettings();
                triggerRuleReparse();
                renderLiveCanvas();
                paint();
            };
            card.querySelector('[data-edit]').onclick = () => { view.editKey = editing ? '' : key; paint(); };
            card.querySelector('[data-del]').onclick = (e) => {
                bindSoftConfirm(e.currentTarget, () => {
                    const curRg = getSettings().ruleGroups;
                    curRg[dataKey(kind)] = (curRg[dataKey(kind)] || []).filter((x) => x.id !== r.id);
                    triggerRuleReparse();
                    paint();
                });
            };
            if (editing) {
                const slotEl = card.querySelector('[data-edit-slot]');
                slotEl.innerHTML = editFormHtml(r, kind);
                const save = slotEl.querySelector('[data-e="save"]');
                const cancel = slotEl.querySelector('[data-e="cancel"]');
                cancel.onclick = () => { view.editKey = ''; paint(); };
                save.onclick = () => {
                    if (kind === 'block') {
                        const name = slotEl.querySelector('[data-e="name"]').value.trim();
                        const op = slotEl.querySelector('[data-e="open"]').value.trim();
                        const cl = slotEl.querySelector('[data-e="close"]').value.trim();
                        if (!name || !op || !cl) return notify('请填写完整名称与正则', 'error');
                        try { new RegExp(op, 'u'); new RegExp(cl, 'u'); } catch (err) { return notify(`正则无效：${err.message}`, 'error'); }
                        r.name = name; r.openPattern = op; r.closePattern = cl;
                        r.dialogueTypes = slotEl.querySelector('[data-e="dlg"]').value.trim() || DEFAULT_BLOCK_DIALOGUE_TYPES;
                        r.thoughtTypes = slotEl.querySelector('[data-e="tht"]').value.trim() || DEFAULT_BLOCK_THOUGHT_TYPES;
                    } else {
                        const name = slotEl.querySelector('[data-e="name"]').value.trim();
                        const pat = slotEl.querySelector('[data-e="pattern"]').value.trim();
                        if (!name || !pat) return notify('请填写名称与正则表达式', 'error');
                        try { new RegExp(pat, 'u'); } catch (err) { return notify(`正则无效：${err.message}`, 'error'); }
                        r.name = name; r.pattern = pat;
                        r.nameGroup = Number(slotEl.querySelector('[data-e="ng"]').value) || 0;
                        r.moodGroup = Number(slotEl.querySelector('[data-e="mg"]').value) || 0;
                        r.bodyGroup = Number(slotEl.querySelector('[data-e="bg"]').value) || 1;
                    }
                    view.editKey = '';
                    saveSettings();
                    triggerRuleReparse();
                    paint();
                };
            }
            cardsEl.appendChild(card);
        });

        // 添加表单
        const addKind = kind;
        mainEl.querySelectorAll('[data-am]').forEach((b) => {
            b.onclick = () => { view.addMode = b.dataset.am; paint(); };
        });
        const aCancel = mainEl.querySelector('[data-a="cancel"]');
        if (aCancel) aCancel.onclick = () => { view.addOpen = false; paint(); };
        const aSave = mainEl.querySelector('[data-a="save"]');
        if (aSave) aSave.onclick = () => {
            const curRg = getSettings().ruleGroups;
            const addKey = dataKey(addKind);
            if (addKind === 'block') {
                const name = mainEl.querySelector('[data-a="b-name"]').value.trim();
                const openPattern = mainEl.querySelector('[data-a="b-open"]').value.trim();
                const closePattern = mainEl.querySelector('[data-a="b-close"]').value.trim();
                if (!name || !openPattern || !closePattern) return notify('请填写名称与开始/结束正则', 'warning');
                try { new RegExp(openPattern, 'u'); new RegExp(closePattern, 'u'); } catch (err) { return notify(`正则无效：${err.message}`, 'error'); }
                curRg[addKey].push({
                    id: `custom-blk-${Date.now().toString(36)}`, name, enabled: true, builtin: false, openPattern, closePattern,
                    dialogueTypes: mainEl.querySelector('[data-a="b-dlg"]').value.trim() || DEFAULT_BLOCK_DIALOGUE_TYPES,
                    thoughtTypes: mainEl.querySelector('[data-a="b-tht"]').value.trim() || DEFAULT_BLOCK_THOUGHT_TYPES,
                    desc: '自定义块规则',
                });
            } else {
                const name = mainEl.querySelector('[data-a="r-name"]').value.trim();
                if (view.addMode === 'human') {
                    const tpl = mainEl.querySelector('[data-a="r-tpl"]').value.trim();
                    if (!tpl) return notify('请填写模板', 'warning');
                    try { curRg[addKey].push(compileHumanTemplateToRule(tpl, name || (addKind === 'thoughtRules' ? '心声模板' : '对白模板'))); }
                    catch (err) { return notify(`模板无效：${err.message}`, 'error'); }
                } else {
                    const pattern = mainEl.querySelector('[data-a="r-pat"]').value.trim();
                    if (!name || !pattern) return notify('请填写名称与正则表达式', 'warning');
                    try { new RegExp(pattern, 'u'); } catch (err) { return notify(`正则无效：${err.message}`, 'error'); }
                    curRg[addKey].push({
                        id: `custom-${Date.now().toString(36)}`, name, enabled: true, builtin: false, pattern,
                        nameGroup: Number(mainEl.querySelector('[data-a="r-ng"]').value) || 0,
                        moodGroup: Number(mainEl.querySelector('[data-a="r-mg"]').value) || 0,
                        bodyGroup: Number(mainEl.querySelector('[data-a="r-bg"]').value) || 1,
                        desc: '自定义规则',
                    });
                }
            }
            view.addOpen = false;
            saveSettings();
            triggerRuleReparse();
            onRerenderAll();
            paint();
            notify('已添加规则', 'success');
        };

        const aiSlot = mainEl.querySelector('#wbv-rule-ai-slot');
        if (view.aiOpen) {
            try { openInlineAiFormat?.(aiSlot); } catch (err) { console.warn('[wbv rules] AI 规则生成挂载失败', err); }
        }
        const handlers = {
            'parse-test': () => {
                try { openParseSampleTool({ notify: props.notify }); } catch (err) { console.warn('[wbv rules] 解析测试打开失败', err); }
            },
            'add-toggle': () => { view.addOpen = !(view.addOpen && view.addKind === kind); view.addKind = kind; view.editKey = ''; paint(); },
            'ai-rules': () => { view.moreOpen = false; view.aiOpen = !view.aiOpen; paint(); },
            'restore-rules': () => {
                view.moreOpen = false;
                restoreStandardRuleOnly();
                triggerRuleReparse();
                paint();
                notify('已恢复标准规则');
            },
        };
        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'more') return;
            const fn = handlers[act];
            if (fn) el.onclick = (e) => fn(e, el);
        });
        mainEl.querySelector('#wbv-rule-more-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            view.moreOpen = !view.moreOpen;
            const menu = mainEl.querySelector('#wbv-rule-more');
            if (menu) menu.hidden = !view.moreOpen;
            e.currentTarget.setAttribute('aria-expanded', String(view.moreOpen));
        });
    }

    function paintMain() {
        if (view.tab === 'prompt') paintPrompt();
        else if (view.tab === 'stitch') paintStitch();
        else paintRules(view.tab);
        if (view.tab !== 'stitch') {
            const cmp = renderCompare();
            mainEl.appendChild(cmp.wrap);
            mountPreview(cmp.pvHost);
        }
    }

    function paint() {
        shell.begin();
        paintNav();
        paintMain();
        applyRuleFocusFlash(mainEl);
    }

    paint();
    if (pendingRuleFocus) {
        const key = pendingRuleFocus;
        pendingRuleFocus = '';
        const card = setRuleFocusFlash(key, mainEl);
        if (card) { try { card.scrollIntoView({ block: 'center' }); } catch { /* ignore */ } }
    }
}
