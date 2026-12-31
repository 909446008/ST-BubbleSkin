/**
 * ST-BubbleSkin · 业务页内嵌 AI 创作工坊卡片（样式 / 配色 / 格式工坊，就近挂载在对应业务页）
 */

import { escapeHtml } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { generateStyleWithAI, saveCustomStyleRecipe, injectCustomStylesCss } from './styles.js';
import { generatePalettesWithAI } from './palettes.js';
import { generateFormatAndRulesWithAI, applyFormatBundleRules, copyTextToClipboard } from './prompt-studio.js';
import { testParseText, buildBubbleElement } from './parser.js';
import { emitBridgeEvent } from './bridge.js';
import { injectFormatPromptToWorldInfo, injectFormatPromptToAuthorNote } from './format-inject.js';
import { getDraft, setDraft, clearDraft, LEGACY_DRAFT_KEYS } from './draft-registry.js';
import { getOverlayRoot } from './overlay-root.js';

const STYLE_DRAFT_KEY = LEGACY_DRAFT_KEYS.style;
const PALETTE_DRAFT_KEY = LEGACY_DRAFT_KEYS.palettes;
const FORMAT_DRAFT_KEY = LEGACY_DRAFT_KEYS.format;

export function getAiStyleDraft(instanceKey = STYLE_DRAFT_KEY) { return getDraft(instanceKey, 'style'); }

export function renderInlineAiStyleCard(slot, { createAiStatusBanner, onSwapPalette, onPreviewChanged, onSaved, onClose, notify, draftKey = STYLE_DRAFT_KEY }) {
    const card = document.createElement('div');
    card.className = 'stbs-card stbs-ai-inline-card';
    const styleDraft = getDraft(draftKey, 'style');
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>AI 生成样式</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-as-close">收起</button>
        </div>
        <div id="stbs-as-banner"></div>
        <textarea class="stbs-textarea" id="stbs-as-req" style="min-height:68px;" placeholder="描述期望的风格，如：古风宣纸与朱砂角标、赛博荧光切角"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-as-gen-req">生成</button>
            <button type="button" class="stbs-btn" id="stbs-as-gen-rand">随机生成</button>
        </div>
        <div id="stbs-as-status" class="stbs-muted">${styleDraft ? `${escapeHtml(styleDraft.name)} · ${escapeHtml(styleDraft.desc)}` : ''}</div>
        <div id="stbs-as-actions" style="display:${styleDraft ? 'flex' : 'none'}; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-as-save">保存样式</button>
            <button type="button" class="stbs-btn" id="stbs-as-swap">换配色</button>
            <button type="button" class="stbs-btn" id="stbs-as-clear">放弃</button>
        </div>
    `;
    slot.innerHTML = '';
    slot.appendChild(card);
    card.querySelector('#stbs-as-banner').appendChild(createAiStatusBanner('style'));
    const statusEl = card.querySelector('#stbs-as-status');
    const actEl = card.querySelector('#stbs-as-actions');

    const runGen = async (isRandom) => {
        const req = isRandom ? '' : card.querySelector('#stbs-as-req').value;
        statusEl.textContent = '生成中…';
        try {
            const generated = await generateStyleWithAI({ requirement: req });
            setDraft(draftKey, 'style', generated);
            statusEl.textContent = `${generated.name} · ${generated.desc}`;
            actEl.style.display = 'flex';
            onPreviewChanged?.();
        } catch (err) {
            statusEl.textContent = `生成失败：${err.message}`;
        }
    };
    card.querySelector('#stbs-as-close').onclick = () => onClose?.();
    card.querySelector('#stbs-as-gen-req').onclick = () => runGen(false);
    card.querySelector('#stbs-as-gen-rand').onclick = () => runGen(true);
    card.querySelector('#stbs-as-swap').onclick = () => onSwapPalette?.();
    card.querySelector('#stbs-as-clear').onclick = () => { clearDraft(draftKey, 'style'); injectCustomStylesCss(); onPreviewChanged?.(); onClose?.(); };
    card.querySelector('#stbs-as-save').onclick = () => {
        const draft = getDraft(draftKey, 'style');
        if (!draft) return;
        const saved = saveCustomStyleRecipe(draft);
        clearDraft(draftKey, 'style');
        emitBridgeEvent('palettes_changed', { styleId: saved.id });
        onSaved?.(saved);
        notify(`已保存样式：${saved.name}`, 'success');
    };
}

export function renderInlineAiPaletteCard(slot, { effMode, createAiStatusBanner, onImported, onClose, notify, draftKey = PALETTE_DRAFT_KEY }) {
    const card = document.createElement('div');
    card.className = 'stbs-card stbs-ai-inline-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>AI 生成配色</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ap-close">收起</button>
        </div>
        <div id="stbs-ap-banner"></div>
        <textarea class="stbs-textarea" id="stbs-ap-req" style="min-height:64px;" placeholder="描述期望的主题色调，如：敦煌石青朱砂、冷雾青灰"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-ap-gen-req">生成 3 套</button>
            <button type="button" class="stbs-btn" id="stbs-ap-gen-rand">随机生成</button>
        </div>
        <div id="stbs-ap-status" class="stbs-muted"></div>
        <div id="stbs-ap-results" style="display:none; flex-direction:column; gap:10px;">
            <div class="stbs-row"><b>预览结果</b><button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ap-save-sel">导入所选</button></div>
            <div id="stbs-ap-preview-list" style="display:flex; flex-direction:column; gap:8px;"></div>
        </div>
    `;
    slot.innerHTML = '';
    slot.appendChild(card);
    card.querySelector('#stbs-ap-banner').appendChild(createAiStatusBanner('palette'));
    const statusEl = card.querySelector('#stbs-ap-status');
    const resWrap = card.querySelector('#stbs-ap-results');
    const listEl = card.querySelector('#stbs-ap-preview-list');

    const paintDrafts = () => {
        const drafts = getDraft(draftKey, 'palettes') || [];
        if (!drafts.length) { resWrap.style.display = 'none'; return; }
        listEl.innerHTML = '';
        drafts.forEach((p, idx) => {
            const c = p[effMode] || p.dark;
            const box = document.createElement('div');
            box.className = 'stbs-preview-stage';
            box.innerHTML = `<div class="stbs-row" style="margin-bottom:6px;"><label class="stbs-switch" style="font-weight:700;"><input type="checkbox" class="stbs-ap-chk" data-idx="${idx}" checked /><span>${escapeHtml(p.name)}</span></label><div class="stbs-swatches">${[c.bg, c.text, c.border, c.accent, c.avatarBg].map((h) => `<span class="stbs-swatch" style="background:${escapeHtml(h)}"></span>`).join('')}</div></div>`;
            const sample = buildBubbleElement({ type: 'dialogue', rawName: p.name.slice(0, 4), rawMood: '温柔', bodyText: '窗外起风了，把灯再拨亮一点吧。', themeMode: effMode, isPreview: true });
            sample.style.setProperty('--stbs-bg', c.bg); sample.style.setProperty('--stbs-bg2', c.bg2 || c.bg);
            sample.style.setProperty('--stbs-text', c.text); sample.style.setProperty('--stbs-border', c.border);
            sample.style.setProperty('--stbs-accent', c.accent); sample.style.setProperty('--stbs-av-bg', c.avatarBg);
            sample.style.setProperty('--stbs-av-text', c.avatarText || '#1e1e2e');
            box.appendChild(sample);
            listEl.appendChild(box);
        });
        resWrap.style.display = 'flex';
    };
    paintDrafts();

    const runGen = async (isRandom) => {
        statusEl.textContent = '生成中…'; resWrap.style.display = 'none';
        try {
            const generated = await generatePalettesWithAI({ requirement: isRandom ? '' : card.querySelector('#stbs-ap-req').value, count: 3 });
            const drafts = Array.isArray(generated) ? generated : [];
            setDraft(draftKey, 'palettes', drafts);
            statusEl.textContent = `已生成 ${drafts.length} 套配色`;
            paintDrafts();
        } catch (err) { statusEl.textContent = `生成失败：${err.message}`; }
    };
    card.querySelector('#stbs-ap-close').onclick = () => onClose?.();
    card.querySelector('#stbs-ap-gen-req').onclick = () => runGen(false);
    card.querySelector('#stbs-ap-gen-rand').onclick = () => runGen(true);
    card.querySelector('#stbs-ap-save-sel').onclick = () => {
        const picked = [];
        const drafts = getDraft(draftKey, 'palettes') || [];
        listEl.querySelectorAll('.stbs-ap-chk:checked').forEach((chk) => { const p = drafts[Number(chk.dataset.idx)]; if (p) picked.push(p); });
        if (!picked.length) return notify('请至少选择一项', 'warning');
        const cur = getSettings();
        if (!Array.isArray(cur.customPalettes)) cur.customPalettes = [];
        picked.forEach((p) => { const i = cur.customPalettes.findIndex((x) => x.id === p.id); if (i >= 0) cur.customPalettes[i] = p; else cur.customPalettes.push(p); });
        clearDraft(draftKey, 'palettes');
        saveSettings();
        emitBridgeEvent('palettes_changed', { count: picked.length });
        onImported?.(picked.length);
        notify(`已导入 ${picked.length} 套配色`, 'success');
    };
}

export function renderInlineAiFormatCard(slot, { effMode, createAiStatusBanner, onApplied, onClose, notify, onApplyPrompt, draftKey = FORMAT_DRAFT_KEY }) {
    const card = document.createElement('div');
    card.className = 'stbs-card stbs-ai-inline-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>AI 生成格式规则</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-fa-close">收起</button>
        </div>
        <div id="stbs-fa-banner"></div>
        <textarea class="stbs-textarea" id="stbs-fa-req" style="min-height:74px;" placeholder="描述输出格式，或粘贴一段示例对话"></textarea>
        <div style="display:flex; gap:8px; flex-wrap:wrap;"><button type="button" class="stbs-btn stbs-btn-primary" id="stbs-fa-gen">生成规则与提示词</button></div>
        <div id="stbs-fa-status" class="stbs-muted"></div>
        <div id="stbs-fa-result" style="display:none; flex-direction:column; gap:10px;">
            <div class="stbs-row">
                <b id="stbs-fa-title"></b>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-fa-apply-copy">应用并复制</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-fa-inject">注入</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-fa-copy-only">复制提示词</button>
                </div>
            </div>
            <textarea class="stbs-textarea" id="stbs-fa-prompt" style="min-height:110px;"></textarea>
            <div id="stbs-fa-rules-preview" style="display:flex; flex-direction:column; gap:5px;"></div>
            <div class="stbs-preview-stage" id="stbs-fa-bubble-preview"></div>
        </div>
    `;
    slot.innerHTML = '';
    slot.appendChild(card);
    card.querySelector('#stbs-fa-banner').appendChild(createAiStatusBanner('format'));
    const statusEl = card.querySelector('#stbs-fa-status');
    const resultWrap = card.querySelector('#stbs-fa-result');
    const promptTa = card.querySelector('#stbs-fa-prompt');
    const rulesPreview = card.querySelector('#stbs-fa-rules-preview');
    const bubblePreview = card.querySelector('#stbs-fa-bubble-preview');

    const paintDraft = () => {
        const draft = getDraft(draftKey, 'format');
        if (!draft) { resultWrap.style.display = 'none'; return; }
        card.querySelector('#stbs-fa-title').textContent = draft.title;
        promptTa.value = draft.promptText;
        rulesPreview.innerHTML = '';
        const show = (tag, r) => {
            const row = document.createElement('div');
            row.className = 'stbs-code-line';
            row.textContent = r.pattern ? `[${tag}] ${r.name} · ${r.pattern}` : `[${tag}] ${r.name} · ${r.openPattern} / ${r.closePattern}`;
            rulesPreview.appendChild(row);
        };
        draft.blockRules.forEach((r) => show('块', r));
        draft.dialogueRules.forEach((r) => show('对白', r));
        draft.thoughtRules.forEach((r) => show('心声', r));
        bubblePreview.innerHTML = '';
        const parsed = testParseText(draft.sampleOutput, { blockRules: draft.blockRules, dialogueRules: draft.dialogueRules, thoughtRules: draft.thoughtRules });
        let hits = 0;
        parsed.forEach((item) => {
            if (item.kind === 'narration') {
                const p = document.createElement('div'); p.className = 'stbs-muted'; p.style.padding = '4px 6px'; p.textContent = item.body; bubblePreview.appendChild(p);
            } else {
                hits++;
                bubblePreview.appendChild(buildBubbleElement({ type: item.type, rawName: item.name, rawMood: item.mood, bodyText: item.body, themeMode: effMode, isPreview: true }));
            }
        });
        statusEl.textContent = hits > 0 ? `验证通过（命中 ${hits} 条气泡）` : '未命中示例，请调整描述后重试';
        resultWrap.style.display = 'flex';
    };
    paintDraft();

    card.querySelector('#stbs-fa-close').onclick = () => onClose?.();
    card.querySelector('#stbs-fa-gen').onclick = async () => {
        statusEl.textContent = '生成中…'; resultWrap.style.display = 'none';
        try { const generated = await generateFormatAndRulesWithAI({ requirement: card.querySelector('#stbs-fa-req').value }); setDraft(draftKey, 'format', generated); paintDraft(); }
        catch (err) { statusEl.textContent = `生成失败：${err.message}`; }
    };
    card.querySelector('#stbs-fa-copy-only').onclick = async () => {
        const ok = await copyTextToClipboard(promptTa.value);
        notify(ok ? '已复制' : '复制失败', ok ? 'success' : 'warning');
    };
    card.querySelector('#stbs-fa-apply-copy').onclick = async () => {
        const draft = getDraft(draftKey, 'format');
        if (!draft) return;
        const added = applyFormatBundleRules(draft);
        const copied = await copyTextToClipboard(promptTa.value);
        onApplyPrompt?.(promptTa.value.trim());
        clearDraft(draftKey, 'format');
        onApplied?.();
        notify(copied ? `已添加 ${added} 条规则并复制提示词` : `已添加 ${added} 条规则`, 'success');
    };
    const injectBtn = card.querySelector('#stbs-fa-inject');
    if (injectBtn) {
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
            menu.style.left = `${Math.max(8, Math.min(window.innerWidth - 230, r.left))}px`;
            getOverlayRoot().appendChild(menu);
            const close = (ev) => { if (!menu.contains(ev.target) && ev.target !== injectBtn) { menu.remove(); document.removeEventListener('pointerdown', close, true); } };
            document.addEventListener('pointerdown', close, true);
            menu.onclick = async (e) => {
                const kind = e.target.closest('[data-inj]')?.dataset.inj;
                if (!kind) return;
                menu.remove();
                const text = promptTa.value.trim();
                if (kind === 'world') {
                    const r2 = await injectFormatPromptToWorldInfo(text);
                    notify(r2.ok ? (r2.action === 'created' ? '已写入世界书' : '已更新世界书') : `注入失败：${r2.message}`, r2.ok ? 'success' : 'error');
                } else if (kind === 'note') {
                    const r2 = await injectFormatPromptToAuthorNote(text);
                    notify(r2.ok ? '已写入作者注释' : `注入失败：${r2.message}`, r2.ok ? 'success' : 'error');
                } else if (kind === 'preset') {
                    const ok = await copyTextToClipboard(text);
                    notify(ok ? '已复制，请粘贴到提示词管理' : '复制失败', ok ? 'success' : 'warning');
                }
            };
        };
    }
}
