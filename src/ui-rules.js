/**
 * ST-BubbleSkin · 规则大区（标准提示词 / 提示词缝合 / 对白 / 心声 / 多行块与测试）
 * - 全部删除统一走两段式轻打扰确认（bindSoftConfirm）
 * - 「恢复标准规则」仅补回或还原内置标准块规则，不复活其他预置规则，不动自定义规则
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings, restoreStandardRuleOnly, DEFAULT_BLOCK_DIALOGUE_TYPES, DEFAULT_BLOCK_THOUGHT_TYPES } from './settings.js';
import { getDynamicDefaultFormatPrompt, copyTextToClipboard } from './prompt-studio.js';
import { compileHumanTemplateToRule } from './parser.js';
import { renderPromptStitchPanel } from './ui-prompt-stitch.js';

let promptSubMode = 'standard';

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
                    <label class="stbs-st-field"><span class="stbs-st-lb">对白类型词（首词用于默认模板）</span><input class="stbs-input be-dlg-types" placeholder="如：对白, 对话, 说话" value="${escapeHtml(dlgStr)}" /></label>
                    <label class="stbs-st-field"><span class="stbs-st-lb">心声类型词（首词用于默认模板）</span><input class="stbs-input be-tht-types" placeholder="如：心声, 思绪, 独白" value="${escapeHtml(thtStr)}" /></label>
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

    const promptTxt = getDynamicDefaultFormatPrompt();
    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>格式提示词</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-copy-def-prompt">复制</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-go-ai-format">AI 定制</button>
            </div>
        </div>
        <textarea class="stbs-textarea" readonly style="min-height:240px;">${escapeHtml(promptTxt)}</textarea>
    `;
    body.appendChild(card);
    card.querySelector('#stbs-copy-def-prompt').onclick = async () => {
        const ok = await copyTextToClipboard(promptTxt);
        deps.notify(ok ? '已复制' : '复制失败，请手动复制', ok ? 'success' : 'warning');
    };
    card.querySelector('#stbs-go-ai-format').onclick = () => deps.navigateTo('ai', 'format');
}

export function renderRulesSingleGroupSub(body, title, groupKey, badge, deps) {
    const rg = getSettings().ruleGroups;
    const list = rg[groupKey] || [];
    const blkList = rg.blockRules || [];
    const doRestoreStd = () => {
        restoreStandardRuleOnly();
        deps.triggerRuleReparse();
        deps.renderModalContent();
    };

    if (blkList.length > 0) {
        const blkCard = document.createElement('div');
        blkCard.className = 'stbs-card';
        blkCard.innerHTML = `<div class="stbs-card-title"><span>通用多行块规则（对白 / 心声共用）</span><button type="button" class="stbs-btn stbs-btn-sm" id="stbs-sg-restore-std">恢复标准规则</button></div>`;
        blkList.forEach((r) => blkCard.appendChild(createBlockRuleItem(r, rg, deps)));
        blkCard.querySelector('#stbs-sg-restore-std').onclick = doRestoreStd;
        body.appendChild(blkCard);
    }

    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>${title}</span>
            <div style="display:flex; gap:6px;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-add-rule">+ 添加规则</button>
                ${blkList.length === 0 ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-sg-restore-std2">恢复标准规则</button>' : ''}
            </div>
        </div>
    `;
    const r2 = card.querySelector('.stbs-sg-restore-std2');
    if (r2) r2.onclick = doRestoreStd;

    list.forEach((r) => {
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
            rg[groupKey] = list.filter((x) => x.id !== r.id);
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
        card.appendChild(el);
    });

    card.querySelector('.stbs-add-rule').onclick = () => {
        if (card.querySelector('#stbs-add-rule-form')) return;
        const form = document.createElement('div');
        form.id = 'stbs-add-rule-form';
        form.className = 'stbs-rule-item';
        form.style.borderColor = '#8b5cf6';
        form.innerHTML = `
            <div class="stbs-row"><b>添加${badge}规则</b><select class="stbs-select" id="r-mode" style="width:auto; min-width:140px;"><option value="human">快捷模板</option><option value="regex">正则表达式</option></select></div>
            <input class="stbs-input" id="r-name" placeholder="规则名称" />
            <div id="r-human-box" style="display:flex; flex-direction:column; gap:6px;"><input class="stbs-input" id="r-tpl" placeholder="模板示例：【言|{name}|{mood}|{text}】" /><div class="stbs-muted">变量：{name} 姓名、{mood} 心情、{text} 正文</div></div>
            <div id="r-regex-box" style="display:none; flex-direction:column; gap:6px;"><input class="stbs-input" id="r-pat" placeholder="正则表达式" /><div class="stbs-grid-3"><label>姓名组 <input type="number" min="0" class="stbs-input" id="r-ng" value="1" /></label><label>心情组 <input type="number" min="0" class="stbs-input" id="r-mg" value="0" /></label><label>正文组 <input type="number" min="1" class="stbs-input" id="r-bg" value="2" /></label></div></div>
            <div style="display:flex; gap:8px;"><button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" id="r-save">保存</button><button type="button" class="stbs-btn stbs-btn-sm" id="r-cancel">取消</button></div>
        `;
        card.insertBefore(form, card.children[1] || null);
        const modeSel = form.querySelector('#r-mode');
        modeSel.onchange = () => {
            const isHuman = modeSel.value === 'human';
            form.querySelector('#r-human-box').style.display = isHuman ? 'flex' : 'none';
            form.querySelector('#r-regex-box').style.display = isHuman ? 'none' : 'flex';
        };
        form.querySelector('#r-cancel').onclick = () => form.remove();
        form.querySelector('#r-save').onclick = () => {
            const name = form.querySelector('#r-name').value.trim();
            if (modeSel.value === 'human') {
                const tpl = form.querySelector('#r-tpl').value.trim();
                if (!tpl) return deps.notify('请填写模板', 'warning');
                try { rg[groupKey].push(compileHumanTemplateToRule(tpl, name || `${badge}模板`)); saveSettings(); deps.onRerenderAll(); deps.renderModalContent(); deps.notify('已添加规则', 'success'); }
                catch (err) { deps.notify(`模板无效：${err.message}`, 'error'); }
                return;
            }
            const pattern = form.querySelector('#r-pat').value.trim();
            if (!name || !pattern) return deps.notify('请填写名称与正则表达式', 'warning');
            try { new RegExp(pattern, 'u'); } catch (err) { return deps.notify(`正则无效：${err.message}`, 'error'); }
            rg[groupKey].push({ id: `custom-${Date.now().toString(36)}`, name, enabled: true, builtin: false, pattern, nameGroup: Number(form.querySelector('#r-ng').value) || 0, moodGroup: Number(form.querySelector('#r-mg').value) || 0, bodyGroup: Number(form.querySelector('#r-bg').value) || 1, desc: '自定义规则' });
            saveSettings(); deps.onRerenderAll(); deps.renderModalContent(); deps.notify('已添加规则', 'success');
        };
    };
    body.appendChild(card);
}

export function renderRulesBlockAndTestSub(body, deps) {
    const rg = getSettings().ruleGroups;
    const blockCard = document.createElement('div');
    blockCard.className = 'stbs-card';
    blockCard.innerHTML = `
        <div class="stbs-card-title">
            <span>多行块规则</span>
            <div style="display:flex; gap:6px;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-add-block">+ 添加块规则</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-rules-restore-std">恢复标准规则</button>
            </div>
        </div>
        <div class="stbs-muted">用于跨多行书写的对白或心声（由“开始行”与“结束行”包裹）。</div>
    `;
    (rg.blockRules || []).forEach((r) => blockCard.appendChild(createBlockRuleItem(r, rg, deps)));
    blockCard.querySelector('#stbs-add-block').onclick = () => {
        if (blockCard.querySelector('#stbs-add-blk-form')) return;
        const form = document.createElement('div');
        form.id = 'stbs-add-blk-form';
        form.className = 'stbs-rule-item';
        form.style.borderColor = '#8b5cf6';
        form.innerHTML = `
            <b>添加多行块规则</b>
            <input class="stbs-input" id="b-name" placeholder="规则名称" />
            <input class="stbs-input" id="b-open" placeholder="开始行正则，如：^\\s*\\[\\[SAY\\|([^\\]]+)\\]\\]\\s*$" />
            <input class="stbs-input" id="b-close" placeholder="结束行正则，如：^\\s*\\[\\[/SAY\\]\\]\\s*$" />
            <div class="stbs-grid-2">
                <input class="stbs-input" id="b-dlg-types" placeholder="对白类型词" value="${escapeHtml(DEFAULT_BLOCK_DIALOGUE_TYPES)}" />
                <input class="stbs-input" id="b-tht-types" placeholder="心声类型词" value="${escapeHtml(DEFAULT_BLOCK_THOUGHT_TYPES)}" />
            </div>
            <div style="display:flex; gap:8px;"><button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" id="b-save">保存</button><button type="button" class="stbs-btn stbs-btn-sm" id="b-cancel">取消</button></div>
        `;
        blockCard.insertBefore(form, blockCard.children[2] || null);
        form.querySelector('#b-cancel').onclick = () => form.remove();
        form.querySelector('#b-save').onclick = () => {
            const name = form.querySelector('#b-name').value.trim();
            const openPattern = form.querySelector('#b-open').value.trim();
            const closePattern = form.querySelector('#b-close').value.trim();
            if (!name || !openPattern || !closePattern) return deps.notify('请填写完整名称与开始/结束正则', 'warning');
            try { new RegExp(openPattern, 'u'); new RegExp(closePattern, 'u'); } catch (err) { return deps.notify(`正则无效：${err.message}`, 'error'); }
            rg.blockRules.push({
                id: `custom-blk-${Date.now().toString(36)}`, name, enabled: true, builtin: false, openPattern, closePattern,
                dialogueTypes: form.querySelector('#b-dlg-types').value.trim() || DEFAULT_BLOCK_DIALOGUE_TYPES,
                thoughtTypes: form.querySelector('#b-tht-types').value.trim() || DEFAULT_BLOCK_THOUGHT_TYPES,
                desc: '自定义块规则',
            });
            saveSettings(); deps.onRerenderAll(); deps.renderModalContent(); deps.notify('已添加块规则', 'success');
        };
    };
    blockCard.querySelector('#stbs-rules-restore-std').onclick = () => {
        restoreStandardRuleOnly();
        deps.triggerRuleReparse(); deps.renderModalContent();
    };
    body.appendChild(blockCard);

    const testCard = document.createElement('div');
    testCard.className = 'stbs-card';
    testCard.innerHTML = `<div class="stbs-card-title"><span>解析测试</span><button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-open-canvas-edit">在预览区编辑测试</button></div><div class="stbs-muted">右侧预览画布已实时使用当前全部规则解析，可随时点击「编辑样例」贴入任意文本验证。</div>`;
    body.appendChild(testCard);
    testCard.querySelector('#stbs-open-canvas-edit').onclick = () => deps.openCanvasSampleEditor();
}
