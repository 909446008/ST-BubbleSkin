/**
 * ST-BubbleSkin · 规则大区（精简 2 子页：提示词 / 解析规则）
 * - 提示词：标准提示词 / 提示词缝合，AI 定制就地展开格式工坊
 * - 解析规则：一页统管「多行块 / 单行对白 / 单行心声」三组规则，空分组自动折叠，支持统一新建与 AI 生成
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings, restoreStandardRuleOnly, DEFAULT_BLOCK_DIALOGUE_TYPES, DEFAULT_BLOCK_THOUGHT_TYPES } from './settings.js';
import { getDynamicDefaultFormatPrompt, getEffectiveFormatPrompt, setFormatPromptOverride, isCustomFormatPrompt, copyTextToClipboard } from './prompt-studio.js';
import { makeCopyIconButton } from './ui-copy-btn.js';
import { compileHumanTemplateToRule } from './parser.js';
import { renderPromptStitchPanel } from './ui-prompt-stitch.js';
import { getOverlayRoot } from './overlay-root.js';
import { injectFormatPromptToWorldInfo, injectFormatPromptToAuthorNote, removeFormatPromptFromWorldInfo, removeFormatPromptFromAuthorNote, getFormatInjectStatus } from './format-inject.js';

let promptSubMode = 'standard';
let addPanelOpen = false;
let addRuleKind = 'block'; // block | dialogueRules | thoughtRules
const groupCollapsed = { block: false, dialogueRules: null, thoughtRules: null };

function createBlockRuleItem(r, rg, { triggerRuleReparse, renderLiveCanvas, renderModalContent, notify }) {
    const dlgStr = r.dialogueTypes || DEFAULT_BLOCK_DIALOGUE_TYPES;
    const thtStr = r.thoughtTypes || DEFAULT_BLOCK_THOUGHT_TYPES;
    const el = document.createElement('div');
    el.className = 'stbs-rule-item';
    el.innerHTML = `
        <div class="stbs-row">
            <label class="stbs-switch"><input type="checkbox" ${r.enabled ? 'checked' : ''} /> <b>${escapeHtml(r.name)}</b></label>
            <div style="display:flex; gap:5px;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-edit-blk">编辑</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-del-blk">删除</button>
            </div>
        </div>
        <div class="stbs-code-line">开始: ${escapeHtml(r.openPattern)}</div>
        <div class="stbs-code-line">结束: ${escapeHtml(r.closePattern)}</div>
        <div class="stbs-muted">对白词：${escapeHtml(dlgStr)} ｜ 心声词：${escapeHtml(thtStr)}</div>
        <div class="stbs-blk-edit-slot"></div>
    `;
    el.querySelector('input').onchange = (e) => { r.enabled = e.target.checked; triggerRuleReparse(); renderLiveCanvas(); };
    bindSoftConfirm(el.querySelector('.stbs-del-blk'), () => {
        rg.blockRules = (rg.blockRules || []).filter((x) => x.id !== r.id);
        triggerRuleReparse(); renderModalContent();
    });
    el.querySelector('.stbs-edit-blk').onclick = () => {
        const slot = el.querySelector('.stbs-blk-edit-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        slot.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:6px; padding-top:6px; border-top:1px solid var(--stbs-ui-border-soft);">
                <input class="stbs-input be-name" placeholder="规则名称" value="${escapeHtml(r.name || '')}" />
                <input class="stbs-input be-open" placeholder="开始行正则" value="${escapeHtml(r.openPattern || '')}" />
                <input class="stbs-input be-close" placeholder="结束行正则" value="${escapeHtml(r.closePattern || '')}" />
                <div class="stbs-grid-2">
                    <label class="stbs-st-field"><span class="stbs-st-lb">对白类型词</span><input class="stbs-input be-dlg-types" value="${escapeHtml(dlgStr)}" /></label>
                    <label class="stbs-st-field"><span class="stbs-st-lb">心声类型词</span><input class="stbs-input be-tht-types" value="${escapeHtml(thtStr)}" /></label>
                </div>
                <div style="display:flex; gap:6px;"><button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary be-save">保存</button><button type="button" class="stbs-btn stbs-btn-sm be-cancel">取消</button></div>
            </div>
        `;
        slot.querySelector('.be-cancel').onclick = () => { slot.innerHTML = ''; };
        slot.querySelector('.be-save').onclick = () => {
            const name = slot.querySelector('.be-name').value.trim();
            const op = slot.querySelector('.be-open').value.trim();
            const cl = slot.querySelector('.be-close').value.trim();
            if (!name || !op || !cl) return notify('请填写完整名称与正则', 'error');
            try { new RegExp(op, 'u'); new RegExp(cl, 'u'); } catch (err) { return notify(`正则无效：${err.message}`, 'error'); }
            r.name = name; r.openPattern = op; r.closePattern = cl;
            r.dialogueTypes = slot.querySelector('.be-dlg-types').value.trim() || DEFAULT_BLOCK_DIALOGUE_TYPES;
            r.thoughtTypes = slot.querySelector('.be-tht-types').value.trim() || DEFAULT_BLOCK_THOUGHT_TYPES;
            triggerRuleReparse(); renderModalContent();
        };
    };
    return el;
}

function createSingleRuleItem(r, rg, groupKey, deps) {
    const el = document.createElement('div');
    el.className = 'stbs-rule-item';
    el.innerHTML = `
        <div class="stbs-row">
            <label class="stbs-switch"><input type="checkbox" ${r.enabled ? 'checked' : ''} /> <b>${escapeHtml(r.name)}</b></label>
            <div style="display:flex; gap:5px;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-edit-rule">编辑</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-del-rule">删除</button>
            </div>
        </div>
        ${r.desc ? `<div class="stbs-muted">${escapeHtml(r.desc)}</div>` : ''}
        <div class="stbs-code-line">${escapeHtml(r.pattern)}</div>
        <div class="stbs-muted">姓名 #${r.nameGroup || 0} · 心情 #${r.moodGroup || 0} · 正文 #${r.bodyGroup || 0}</div>
        <div class="stbs-rule-edit-slot"></div>
    `;
    el.querySelector('input').onchange = (e) => { r.enabled = e.target.checked; deps.triggerRuleReparse(); deps.renderLiveCanvas(); };
    bindSoftConfirm(el.querySelector('.stbs-del-rule'), () => {
        rg[groupKey] = (rg[groupKey] || []).filter((x) => x.id !== r.id);
        deps.triggerRuleReparse(); deps.renderModalContent();
    });
    el.querySelector('.stbs-edit-rule').onclick = () => {
        const slot = el.querySelector('.stbs-rule-edit-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        slot.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:6px; padding-top:6px; border-top:1px solid var(--stbs-ui-border-soft);">
                <input class="stbs-input re-name" placeholder="规则名称" value="${escapeHtml(r.name || '')}" />
                <input class="stbs-input re-pat" placeholder="正则表达式" value="${escapeHtml(r.pattern || '')}" />
                <div class="stbs-grid-3">
                    <label>姓名组 <input type="number" min="0" class="stbs-input re-ng" value="${r.nameGroup || 0}" /></label>
                    <label>心情组 <input type="number" min="0" class="stbs-input re-mg" value="${r.moodGroup || 0}" /></label>
                    <label>正文组 <input type="number" min="1" class="stbs-input re-bg" value="${r.bodyGroup || 1}" /></label>
                </div>
                <div style="display:flex; gap:6px;"><button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary re-save">保存</button><button type="button" class="stbs-btn stbs-btn-sm re-cancel">取消</button></div>
            </div>
        `;
        slot.querySelector('.re-cancel').onclick = () => { slot.innerHTML = ''; };
        slot.querySelector('.re-save').onclick = () => {
            const name = slot.querySelector('.re-name').value.trim();
            const pat = slot.querySelector('.re-pat').value.trim();
            if (!name || !pat) return deps.notify('请填写名称与正则表达式', 'error');
            try { new RegExp(pat, 'u'); } catch (err) { return deps.notify(`正则无效：${err.message}`, 'error'); }
            r.name = name; r.pattern = pat;
            r.nameGroup = Number(slot.querySelector('.re-ng').value) || 0;
            r.moodGroup = Number(slot.querySelector('.re-mg').value) || 0;
            r.bodyGroup = Number(slot.querySelector('.re-bg').value) || 1;
            deps.triggerRuleReparse(); deps.renderModalContent();
        };
    };
    return el;
}

export function renderRulesPromptSub(body, deps) {
    const seg = document.createElement('div');
    seg.className = 'stbs-seg-groove';
    seg.style.alignSelf = 'flex-start';
    seg.innerHTML = `
        <button type="button" class="${promptSubMode === 'standard' ? 'active' : ''}" data-pm="standard">标准提示词</button>
        <button type="button" class="${promptSubMode === 'stitch' ? 'active' : ''}" data-pm="stitch">提示词缝合</button>
    `;
    seg.querySelectorAll('button').forEach((btn) => {
        btn.onclick = () => {
            if (promptSubMode === btn.dataset.pm) return;
            promptSubMode = btn.dataset.pm;
            deps.renderModalContent();
        };
    });
    body.appendChild(seg);

    if (promptSubMode === 'stitch') {
        renderPromptStitchPanel(body, deps);
        return;
    }

    const aiSlot = document.createElement('div');
    aiSlot.id = 'stbs-prompt-ai-format-slot';
    body.appendChild(aiSlot);

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>格式提示词</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                <span data-cp-slot></span>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-prompt-restore" title="恢复为默认提示词">恢复默认</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-go-ai-format">AI 定制</button>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-prompt-inject">注入 ▾</button>
            </div>
        </div>
        <textarea class="stbs-textarea" id="stbs-prompt-text" style="min-height:240px;"></textarea>
        <div id="stbs-prompt-inject-status" class="stbs-inject-status"></div>
    `;
    body.appendChild(card);
    const ta = card.querySelector('#stbs-prompt-text');
    ta.value = getEffectiveFormatPrompt();
    card.querySelector('[data-cp-slot]')?.appendChild(makeCopyIconButton({ getText: () => ta.value, notify: deps.notify, title: '复制格式提示词' }));

    let saveTimer = null;
    ta.addEventListener('input', () => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            saveTimer = null;
            setFormatPromptOverride(ta.value.trim() === getDynamicDefaultFormatPrompt().trim() ? '' : ta.value);
            paintStatus();
        }, 350);
    });

    const statusEl = card.querySelector('#stbs-prompt-inject-status');
    const paintStatus = () => {
        const cur = ta.value.trim();
        const stt = getFormatInjectStatus(cur);
        const isDefault = !isCustomFormatPrompt();
        const rBtn = card.querySelector('#stbs-prompt-restore');
        if (rBtn) rBtn.style.display = isDefault ? 'none' : '';
        const chips = [];
        if (stt.world) chips.push(`<span class="stbs-inject-chip ${stt.worldOutdated ? 'is-outdated' : 'is-on'}"><i></i>世界书${stt.worldOutdated ? ' · 有更新' : ''}<button type="button" data-inj-act="update-world">更新</button><button type="button" data-inj-act="remove-world">移除</button></span>`);
        if (stt.note) chips.push(`<span class="stbs-inject-chip ${stt.noteOutdated ? 'is-outdated' : 'is-on'}"><i></i>作者注释${stt.noteOutdated ? ' · 有更新' : ''}<button type="button" data-inj-act="update-note">更新</button><button type="button" data-inj-act="remove-note">移除</button></span>`);
        statusEl.innerHTML = chips.join('');
        statusEl.style.display = chips.length ? 'flex' : 'none';
    };
    paintStatus();

    statusEl.onclick = async (e) => {
        const act = e.target.closest('[data-inj-act]')?.dataset.injAct;
        if (!act) return;
        const text = ta.value.trim();
        if (act === 'update-world') {
            const r = await injectFormatPromptToWorldInfo(text);
            deps.notify(r.ok ? '已更新世界书' : `更新失败：${r.message}`, r.ok ? 'success' : 'error');
        } else if (act === 'remove-world') {
            const r = await removeFormatPromptFromWorldInfo();
            deps.notify(r.ok ? '已移除世界书' : `移除失败：${r.message}`, r.ok ? 'success' : 'error');
        } else if (act === 'update-note') {
            const r = await injectFormatPromptToAuthorNote(text);
            deps.notify(r.ok ? '已更新作者注释' : `更新失败：${r.message}`, r.ok ? 'success' : 'error');
        } else if (act === 'remove-note') {
            await removeFormatPromptFromAuthorNote();
            deps.notify('已移除作者注释', 'success');
        }
        paintStatus();
    };

    card.querySelector('#stbs-prompt-restore').onclick = () => {
        setFormatPromptOverride('');
        ta.value = getDynamicDefaultFormatPrompt();
        paintStatus();
        deps.notify('已恢复默认提示词');
    };

    const injectBtn = card.querySelector('#stbs-prompt-inject');
    injectBtn.onclick = () => {
        if (document.getElementById('stbs-inject-menu')) { document.getElementById('stbs-inject-menu').remove(); return; }
        const menu = document.createElement('div');
        menu.id = 'stbs-inject-menu';
        menu.className = 'stbs-inject-menu';
        menu.innerHTML = `
            <button type="button" data-inj="world"><b>世界书</b><span>常驻生效，所有角色</span></button>
            <button type="button" data-inj="note"><b>作者注释</b><span>跟随深度，仅当前聊天</span></button>
            <button type="button" data-inj="preset"><b>复制到预设</b><span>手动粘贴到提示词管理</span></button>
        `;
        const r = injectBtn.getBoundingClientRect();
        menu.style.top = `${Math.min(window.innerHeight - 170, r.bottom + 6)}px`;
        menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
        getOverlayRoot().appendChild(menu);
        const close = (ev) => { if (!menu.contains(ev.target) && ev.target !== injectBtn) { menu.remove(); document.removeEventListener('pointerdown', close, true); } };
        document.addEventListener('pointerdown', close, true);
        menu.onclick = async (e) => {
            const kind = e.target.closest('[data-inj]')?.dataset.inj;
            if (!kind) return;
            menu.remove();
            const text = ta.value.trim();
            if (kind === 'world') {
                const r2 = await injectFormatPromptToWorldInfo(text);
                deps.notify(r2.ok ? (r2.action === 'created' ? '已写入世界书' : '已更新世界书') : `注入失败：${r2.message}`, r2.ok ? 'success' : 'error');
            } else if (kind === 'note') {
                const r2 = await injectFormatPromptToAuthorNote(text);
                deps.notify(r2.ok ? '已写入作者注释' : `注入失败：${r2.message}`, r2.ok ? 'success' : 'error');
            } else if (kind === 'preset') {
                const ok = await copyTextToClipboard(text);
                deps.notify(ok ? '已复制，请粘贴到提示词管理' : '复制失败', ok ? 'success' : 'warning');
            }
            paintStatus();
        };
    };

    card.querySelector('#stbs-go-ai-format').onclick = () => {
        if (aiSlot.innerHTML) { aiSlot.innerHTML = ''; return; }
        deps.openInlineAiFormat?.(aiSlot, {
            onApplyPrompt: (promptText) => {
                setFormatPromptOverride(promptText);
                ta.value = getEffectiveFormatPrompt();
                paintStatus();
            },
        });
    };
}

function renderAddRuleInlineCard(slot, rg, deps) {
    const isBlk = addRuleKind === 'block';
    const badge = addRuleKind === 'thoughtRules' ? '心声' : '对白';
    const card = document.createElement('div');
    card.className = 'stbs-card stbs-ai-inline-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>添加规则</span>
            <div class="stbs-seg-groove" id="stbs-ar-kind">
                <button type="button" data-ak="block" class="${isBlk ? 'active' : ''}">多行块</button>
                <button type="button" data-ak="dialogueRules" class="${addRuleKind === 'dialogueRules' ? 'active' : ''}">单行对白</button>
                <button type="button" data-ak="thoughtRules" class="${addRuleKind === 'thoughtRules' ? 'active' : ''}">单行心声</button>
            </div>
        </div>
        ${isBlk ? `
            <input class="stbs-input" id="b-name" placeholder="规则名称" />
            <input class="stbs-input" id="b-open" placeholder="开始行正则，如：^\\s*\\[\\[SAY\\|([^\\]]+)\\]\\]\\s*$" />
            <input class="stbs-input" id="b-close" placeholder="结束行正则，如：^\\s*\\[\\[/SAY\\]\\]\\s*$" />
            <div class="stbs-grid-2">
                <input class="stbs-input" id="b-dlg-types" placeholder="对白类型词" value="${escapeHtml(DEFAULT_BLOCK_DIALOGUE_TYPES)}" />
                <input class="stbs-input" id="b-tht-types" placeholder="心声类型词" value="${escapeHtml(DEFAULT_BLOCK_THOUGHT_TYPES)}" />
            </div>
        ` : `
            <div class="stbs-row">
                <input class="stbs-input" id="r-name" placeholder="规则名称" style="flex:1;" />
                <select class="stbs-select" id="r-mode" style="width:128px;"><option value="human">快捷模板</option><option value="regex">正则表达式</option></select>
            </div>
            <div id="r-human-box" style="display:flex; flex-direction:column; gap:6px;">
                <input class="stbs-input" id="r-tpl" placeholder="模板示例：【言|{name}|{mood}|{text}】" />
                <div class="stbs-muted">变量：{name} 姓名、{mood} 心情、{text} 正文</div>
            </div>
            <div id="r-regex-box" style="display:none; flex-direction:column; gap:6px;">
                <input class="stbs-input" id="r-pat" placeholder="正则表达式" />
                <div class="stbs-grid-3">
                    <label>姓名组 <input type="number" min="0" class="stbs-input" id="r-ng" value="1" /></label>
                    <label>心情组 <input type="number" min="0" class="stbs-input" id="r-mg" value="0" /></label>
                    <label>正文组 <input type="number" min="1" class="stbs-input" id="r-bg" value="2" /></label>
                </div>
            </div>
        `}
        <div style="display:flex; gap:8px;">
            <button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" id="stbs-ar-save">保存</button>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ar-cancel">取消</button>
        </div>
    `;
    slot.innerHTML = '';
    slot.appendChild(card);

    card.querySelectorAll('#stbs-ar-kind button').forEach((b) => {
        b.onclick = () => { addRuleKind = b.dataset.ak; deps.renderModalContent(); };
    });
    card.querySelector('#stbs-ar-cancel').onclick = () => { addPanelOpen = false; deps.renderModalContent(); };
    const modeSel = card.querySelector('#r-mode');
    if (modeSel) {
        modeSel.onchange = () => {
            const isHuman = modeSel.value === 'human';
            card.querySelector('#r-human-box').style.display = isHuman ? 'flex' : 'none';
            card.querySelector('#r-regex-box').style.display = isHuman ? 'none' : 'flex';
        };
    }
    card.querySelector('#stbs-ar-save').onclick = () => {
        if (isBlk) {
            const name = card.querySelector('#b-name').value.trim();
            const openPattern = card.querySelector('#b-open').value.trim();
            const closePattern = card.querySelector('#b-close').value.trim();
            if (!name || !openPattern || !closePattern) return deps.notify('请填写名称与开始/结束正则', 'warning');
            try { new RegExp(openPattern, 'u'); new RegExp(closePattern, 'u'); } catch (err) { return deps.notify(`正则无效：${err.message}`, 'error'); }
            rg.blockRules.push({
                id: `custom-blk-${Date.now().toString(36)}`, name, enabled: true, builtin: false, openPattern, closePattern,
                dialogueTypes: card.querySelector('#b-dlg-types').value.trim() || DEFAULT_BLOCK_DIALOGUE_TYPES,
                thoughtTypes: card.querySelector('#b-tht-types').value.trim() || DEFAULT_BLOCK_THOUGHT_TYPES,
                desc: '自定义块规则',
            });
            groupCollapsed.block = false;
        } else {
            const name = card.querySelector('#r-name').value.trim();
            if (modeSel.value === 'human') {
                const tpl = card.querySelector('#r-tpl').value.trim();
                if (!tpl) return deps.notify('请填写模板', 'warning');
                try { rg[addRuleKind].push(compileHumanTemplateToRule(tpl, name || `${badge}模板`)); }
                catch (err) { return deps.notify(`模板无效：${err.message}`, 'error'); }
            } else {
                const pattern = card.querySelector('#r-pat').value.trim();
                if (!name || !pattern) return deps.notify('请填写名称与正则表达式', 'warning');
                try { new RegExp(pattern, 'u'); } catch (err) { return deps.notify(`正则无效：${err.message}`, 'error'); }
                rg[addRuleKind].push({
                    id: `custom-${Date.now().toString(36)}`, name, enabled: true, builtin: false, pattern,
                    nameGroup: Number(card.querySelector('#r-ng').value) || 0,
                    moodGroup: Number(card.querySelector('#r-mg').value) || 0,
                    bodyGroup: Number(card.querySelector('#r-bg').value) || 1,
                    desc: '自定义规则',
                });
            }
            groupCollapsed[addRuleKind] = false;
        }
        addPanelOpen = false;
        saveSettings(); deps.onRerenderAll(); deps.renderModalContent();
        deps.notify('已添加规则', 'success');
    };
}

export function renderRulesUnifiedSub(body, deps) {
    const rg = getSettings().ruleGroups;
    const blks = rg.blockRules || [];
    const dlgs = rg.dialogueRules || [];
    const thts = rg.thoughtRules || [];
    const all = [...blks, ...dlgs, ...thts];
    const enabledCnt = all.filter((r) => r && r.enabled).length;

    const topBar = document.createElement('div');
    topBar.className = 'stbs-rules-toolbar';
    topBar.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ru-add">${addPanelOpen ? '收起表单' : '+ 添加规则'}</button>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ru-ai">AI 生成</button>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ru-restore">恢复标准</button>
        </div>
        <span class="stbs-ru-stat">${enabledCnt} / ${all.length} 启用</span>
    `;
    body.appendChild(topBar);

    const aiSlot = document.createElement('div');
    aiSlot.id = 'stbs-rules-ai-format-slot';
    body.appendChild(aiSlot);

    const addSlot = document.createElement('div');
    body.appendChild(addSlot);
    if (addPanelOpen) renderAddRuleInlineCard(addSlot, rg, deps);

    topBar.querySelector('#stbs-ru-add').onclick = () => { addPanelOpen = !addPanelOpen; deps.renderModalContent(); };
    topBar.querySelector('#stbs-ru-ai').onclick = () => {
        if (aiSlot.innerHTML) { aiSlot.innerHTML = ''; return; }
        deps.openInlineAiFormat?.(aiSlot);
    };
    topBar.querySelector('#stbs-ru-restore').onclick = () => {
        restoreStandardRuleOnly();
        groupCollapsed.block = false;
        deps.triggerRuleReparse(); deps.renderModalContent();
        deps.notify('已恢复标准规则');
    };

    const sections = [
        { key: 'block', title: '多行块规则', sub: '对白与心声共用', items: blks, renderItem: (r) => createBlockRuleItem(r, rg, deps) },
        { key: 'dialogueRules', title: '单行对白规则', sub: '单行正则', items: dlgs, renderItem: (r) => createSingleRuleItem(r, rg, 'dialogueRules', deps) },
        { key: 'thoughtRules', title: '单行心声规则', sub: '单行正则', items: thts, renderItem: (r) => createSingleRuleItem(r, rg, 'thoughtRules', deps) },
    ];

    sections.forEach((sec) => {
        const isCol = groupCollapsed[sec.key] === null ? sec.items.length === 0 : Boolean(groupCollapsed[sec.key]);
        const grp = document.createElement('div');
        grp.className = `stbs-card stbs-rule-group ${isCol ? 'is-collapsed' : ''}`;
        grp.innerHTML = `
            <div class="stbs-rg-head" role="button" tabindex="0">
                <div class="stbs-rg-left">
                    <span class="stbs-rg-chev">▾</span>
                    <b>${sec.title}</b>
                    <span class="stbs-rg-cnt">${sec.items.length}</span>
                    <span class="stbs-muted" style="font-size:11.5px;">${sec.sub}</span>
                </div>
                <button type="button" class="stbs-btn stbs-btn-sm stbs-rg-qadd">+ 添加</button>
            </div>
            <div class="stbs-rg-body"></div>
        `;
        const head = grp.querySelector('.stbs-rg-head');
        head.onclick = (e) => {
            if (e.target.closest('.stbs-rg-qadd')) return;
            groupCollapsed[sec.key] = !isCol;
            deps.renderModalContent();
        };
        grp.querySelector('.stbs-rg-qadd').onclick = (e) => {
            e.stopPropagation();
            addRuleKind = sec.key;
            addPanelOpen = true;
            groupCollapsed[sec.key] = false;
            deps.renderModalContent();
        };
        const gBody = grp.querySelector('.stbs-rg-body');
        if (!isCol) {
            if (sec.items.length === 0) {
                gBody.innerHTML = '<div class="stbs-muted" style="font-size:12px; padding:2px 0;">暂无规则</div>';
            } else {
                sec.items.forEach((r) => gBody.appendChild(sec.renderItem(r)));
            }
        }
        body.appendChild(grp);
    });
}
