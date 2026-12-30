/**
 * ST-BubbleSkin · 外观 -> 样式页签（支持「各显其色 / 统一配色 / 随机换色」三态预览）
 */

import { escapeHtml, hashString, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getAllStyles, getAllPalettes } from './palettes.js';
import { buildBubbleElement } from './parser.js';
import { injectCustomStylesCss, deleteCustomStyleRecipe, exportCustomStylesJson } from './styles.js';
import { renderVisualStyleEditor } from './style-editor.js';
import { renderRemoteStyleBrowser } from './ui-remote-browsers.js';

/** 为内置 14 套气泡形态匹配最契合气质的默认预览色组（仅用于样式卡片展示，不改动全局配色） */
const STYLE_CURATED_PALETTE_MAP = {
    pill: 'wisteria-mist',
    card: 'glacier-ink',
    glass: 'cyan-mirror',
    double: 'indigo-starlight',
    gradient: 'coral-sunset',
    stamp: 'camellia-rose',
    folded: 'amber-hearth',
    neon: 'plum-twilight',
    scroll: 'celadon-jade',
    'letter-center': 'moss-parchment',
    'rail-left': 'crimson-velvet',
    'edge-rider': 'slate-silver',
    'minimal-line': 'glacier-ink',
    'scroll-ornate': 'amber-hearth',
};

let previewColorMode = 'curated'; // curated(各显其色) | uniform(统一配色) | random(随机换色)
let randomPaletteMap = new Map();

function buildShuffledPaletteMap(styles, palettes) {
    const map = new Map();
    if (!palettes.length) return map;
    const pool = palettes.filter((p) => p.enabled);
    const src = pool.length > 0 ? pool : palettes;
    let bag = [];
    let lastId = '';
    const refill = () => {
        bag = [...src];
        for (let i = bag.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [bag[i], bag[j]] = [bag[j], bag[i]];
        }
        if (bag.length > 1 && bag[0].id === lastId) {
            [bag[0], bag[1]] = [bag[1], bag[0]];
        }
    };
    for (const st of styles) {
        if (bag.length === 0) refill();
        const picked = bag.shift();
        lastId = picked.id;
        map.set(st.id, picked);
    }
    return map;
}

function resolvePaletteForStyleCard(st, index, palettes, uniformPal) {
    if (!palettes.length) return uniformPal;
    if (previewColorMode === 'uniform') return uniformPal;
    if (previewColorMode === 'random') {
        return randomPaletteMap.get(st.id) || palettes[index % palettes.length];
    }
    const preferredId = STYLE_CURATED_PALETTE_MAP[st.id];
    if (preferredId) {
        const hit = palettes.find((p) => p.id === preferredId);
        if (hit) return hit;
    }
    const pool = palettes.filter((p) => p.enabled);
    const src = pool.length > 0 ? pool : palettes;
    return src[hashString(st.id || String(index)) % src.length];
}

export function renderVisualStylesSub(body, {
    effMode,
    previewFocusStyleId,
    previewFocusPaletteId,
    setPreviewFocusStyleId,
    setManualStyleDraft,
    applyPreviewOverrides,
    renderLiveCanvas,
    renderModalContent,
    onRerenderAll,
    openInlineAiStyle,
    downloadJson,
    notify,
}) {
    const s = getSettings();
    const styles = getAllStyles();
    const palettes = getAllPalettes();
    const uniformPal = (previewFocusPaletteId && palettes.find((p) => p.id === previewFocusPaletteId))
        || palettes.find((p) => p.enabled)
        || palettes[0];
    const disabledStyles = new Set(s.disabledStyles || []);

    if (previewColorMode === 'random' && randomPaletteMap.size === 0) {
        randomPaletteMap = buildShuffledPaletteMap(styles, palettes);
    }

    const styleCard = document.createElement('div');
    styleCard.className = 'stbs-card';
    styleCard.innerHTML = `
        <div class="stbs-card-title">
            <span>气泡样式（${styles.length}）</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-style-new">+ 新建</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-go-ai-style">AI 生成</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-open-style-hub">样式库</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-style-export">导出</button>
            </div>
        </div>
        <div class="stbs-row" style="margin-bottom:10px; gap:8px; flex-wrap:wrap;">
            <span class="stbs-muted" style="font-size:12px;">卡片展示配色</span>
            <div class="stbs-pills">
                <button type="button" class="stbs-pill ${previewColorMode === 'curated' ? 'active' : ''}" data-scm="curated">各显其色</button>
                <button type="button" class="stbs-pill ${previewColorMode === 'uniform' ? 'active' : ''}" data-scm="uniform">统一配色</button>
                <button type="button" class="stbs-pill ${previewColorMode === 'random' ? 'active' : ''}" data-scm="random">随机换色</button>
            </div>
        </div>
        <div id="stbs-style-editor-slot"></div>
        <div id="stbs-style-hub-slot"></div>
        <div class="stbs-grid-2" id="stbs-style-grid"></div>
    `;
    body.appendChild(styleCard);

    styleCard.querySelectorAll('[data-scm]').forEach((btn) => {
        btn.onclick = () => {
            const next = btn.dataset.scm;
            previewColorMode = next;
            if (next === 'random') {
                randomPaletteMap = buildShuffledPaletteMap(styles, palettes);
            }
            renderModalContent();
        };
    });

    const editorSlot = styleCard.querySelector('#stbs-style-editor-slot');
    const openStyleEditor = (existing = null) => {
        renderVisualStyleEditor(editorSlot, {
            existing,
            notify,
            onPreview: (draft) => { setManualStyleDraft(draft); renderLiveCanvas(); },
            onCancel: () => { setManualStyleDraft(null); injectCustomStylesCss(); renderLiveCanvas(); },
            onSaved: (saved) => {
                setManualStyleDraft(null);
                setPreviewFocusStyleId(saved.id);
                onRerenderAll(); renderModalContent();
                notify(`已保存样式：${saved.name}`, 'success');
            },
        });
    };

    const grid = styleCard.querySelector('#stbs-style-grid');
    styles.forEach((st, idx) => {
        const cardPal = resolvePaletteForStyleCard(st, idx, palettes, uniformPal);
        const card = document.createElement('div');
        card.className = `stbs-palette-item is-clickable ${disabledStyles.has(st.id) ? 'disabled' : ''} ${previewFocusStyleId === st.id ? 'is-previewing' : ''}`;
        card.innerHTML = `
            <div class="stbs-row">
                <label class="stbs-switch" style="font-weight:700; flex:1;">
                    <input type="checkbox" class="stbs-style-toggle" data-id="${escapeHtml(st.id)}" ${!disabledStyles.has(st.id) ? 'checked' : ''} />
                    <span>${escapeHtml(st.name)}</span>
                </label>
                ${st.isCustom ? '<div style="display:flex; gap:4px;"><button type="button" class="stbs-btn stbs-btn-sm stbs-style-edit">编辑</button><button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-style-del">删除</button></div>' : `<span class="stbs-muted">${escapeHtml(st.badge)}</span>`}
            </div>
            <div class="stbs-mini-stage"></div>
        `;
        const mini = buildBubbleElement({
            type: 'dialogue',
            rawName: st.name.slice(0, 4),
            rawMood: '',
            bodyText: st.desc || st.name,
            themeMode: effMode,
            isPreview: true,
        });
        applyPreviewOverrides(mini, { styleId: st.id, palette: cardPal, motionId: 'none', effMode });
        card.querySelector('.stbs-mini-stage').appendChild(mini);

        card.onclick = (e) => {
            if (e.target.closest('input, label, button')) return;
            setPreviewFocusStyleId(previewFocusStyleId === st.id ? '' : st.id);
            renderModalContent();
        };
        card.querySelector('.stbs-style-toggle').onchange = (e) => {
            const cur = getSettings();
            const set = new Set(cur.disabledStyles || []);
            if (e.target.checked) set.delete(st.id); else set.add(st.id);
            cur.disabledStyles = Array.from(set);
            saveSettings(); onRerenderAll(); renderModalContent();
        };
        const editBtn = card.querySelector('.stbs-style-edit');
        if (editBtn) editBtn.onclick = () => openStyleEditor(st);
        const delBtn = card.querySelector('.stbs-style-del');
        if (delBtn) {
            bindSoftConfirm(delBtn, () => {
                deleteCustomStyleRecipe(st.id);
                if (previewFocusStyleId === st.id) setPreviewFocusStyleId('');
                onRerenderAll(); renderModalContent();
                notify('已删除样式');
            });
        }
        grid.appendChild(card);
    });

    styleCard.querySelector('#stbs-style-new').onclick = () => {
        if (editorSlot.innerHTML) { editorSlot.innerHTML = ''; setManualStyleDraft(null); renderLiveCanvas(); return; }
        openStyleEditor(null);
    };
    styleCard.querySelector('#stbs-go-ai-style').onclick = () => {
        const slot = styleCard.querySelector('#stbs-style-hub-slot');
        if (slot.dataset.mode === 'ai' && slot.innerHTML) { slot.innerHTML = ''; slot.dataset.mode = ''; return; }
        slot.dataset.mode = 'ai';
        openInlineAiStyle?.(slot);
    };
    styleCard.querySelector('#stbs-style-export').onclick = () => {
        const cur = getSettings();
        if (!cur.customStyles || cur.customStyles.length === 0) return notify('暂无自定义样式', 'warning');
        downloadJson('BubbleSkin-styles.json', exportCustomStylesJson());
        notify('已导出自定义样式');
    };
    styleCard.querySelector('#stbs-open-style-hub').onclick = () => {
        const slot = styleCard.querySelector('#stbs-style-hub-slot');
        if (slot.dataset.mode === 'hub' && slot.innerHTML) { slot.innerHTML = ''; slot.dataset.mode = ''; return; }
        slot.dataset.mode = 'hub';
        renderRemoteStyleBrowser(slot, { notify, onRerenderAll, renderModalContent });
    };
}
