/**
 * ST-BubbleSkin · 角色外观紧凑选择弹层（配色 / 样式 / 对白&心声双动效）与真随机重摇
 */

import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { getAllPalettes, getEnabledPalettes, getAllStyles, getEnabledStyles } from './palettes.js';
import { getAllMotions } from './motion.js';
import { getOverlayRoot } from './overlay-root.js';

function pickDifferentRandom(pool, excludeId = '') {
    if (!Array.isArray(pool) || pool.length === 0) return null;
    if (pool.length === 1) return pool[0];
    const filtered = excludeId ? pool.filter((x) => x.id !== excludeId) : pool;
    const list = filtered.length > 0 ? filtered : pool;
    return list[Math.floor(Math.random() * list.length)];
}

/**
 * 真·随机重摇：从启用池中随机抽取全新的「配色 + 样式 + 对白动效 + 心声动效」组合，避免与上次重复
 */
export function rerollCharacterTrueRandom(targetOv, { curPaletteId = '', curStyleId = '', curDlgMotion = '', curThtMotion = '' } = {}) {
    const pPool = getEnabledPalettes();
    const sPool = getEnabledStyles();
    const allM = getAllMotions();
    const dlgPool = allM.filter((m) => m.group === 'dialogue');
    const thtPool = allM.filter((m) => m.group === 'thought');

    const nextPal = pickDifferentRandom(pPool, curPaletteId);
    const nextSty = pickDifferentRandom(sPool, curStyleId);
    const nextDlg = pickDifferentRandom(dlgPool, curDlgMotion);
    const nextTht = pickDifferentRandom(thtPool, curThtMotion);

    if (nextPal) targetOv.paletteId = nextPal.id;
    if (nextSty) targetOv.styleId = nextSty.id;
    if (nextDlg) targetOv.dialogueMotion = nextDlg.id;
    if (nextTht) targetOv.thoughtMotion = nextTht.id;
    targetOv.rerollSalt = (Number(targetOv.rerollSalt) || 0) + 1;
}

function mountPickerModal(title, bodyHtml, widthPx = 360) {
    document.getElementById('stbs-cpick-mask')?.remove();
    const mask = document.createElement('div');
    mask.id = 'stbs-cpick-mask';
    mask.className = 'stbs-av-lightbox-mask';
    const card = document.createElement('div');
    card.className = 'stbs-av-lightbox-card';
    card.style.width = `min(${widthPx}px, calc(100vw - 24px))`;
    card.innerHTML = `
        <div class="stbs-row">
            <strong style="font-size:13.5px;">${escapeHtml(title)}</strong>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-cp-close">关闭</button>
        </div>
        ${bodyHtml}
    `;
    mask.appendChild(card);
    getOverlayRoot().appendChild(mask);

    const close = () => { mask.remove(); document.removeEventListener('keydown', onEsc); };
    const onEsc = (e) => { if (!shouldIgnoreEscClose(e)) close(); };
    document.addEventListener('keydown', onEsc);
    mask.onclick = (e) => { if (e.target === mask) close(); };
    card.querySelector('.stbs-cp-close').onclick = close;
    return { mask, card, close };
}

export function openCharPalettePicker({ title = '选择配色', currentId = '', mode = 'dark', onPick }) {
    const palettes = getAllPalettes();
    const optsHtml = `
        <div class="stbs-cpick-grid">
            <button type="button" class="stbs-cpick-opt ${!currentId ? 'active' : ''}" data-id="">
                <span class="stbs-attr-dot" style="background:linear-gradient(135deg,#8b5cf6,#38bdf8);"></span>
                <span>自动分配</span>
            </button>
            ${palettes.map((p) => {
                const c = p[mode] || p.dark || {};
                return `<button type="button" class="stbs-cpick-opt ${currentId === p.id ? 'active' : ''}" data-id="${escapeHtml(p.id)}">
                    <span class="stbs-attr-dot" style="background:${escapeHtml(c.accent || c.bg || '#8b5cf6')};"></span>
                    <span>${escapeHtml(p.name)}</span>
                </button>`;
            }).join('')}
        </div>
    `;
    const { card, close } = mountPickerModal(title, optsHtml, 380);
    card.querySelectorAll('.stbs-cpick-opt').forEach((btn) => {
        btn.onclick = () => { close(); onPick?.(btn.dataset.id); };
    });
}

export function openCharStylePicker({ title = '选择样式', currentId = '', onPick }) {
    const styles = getAllStyles();
    const optsHtml = `
        <div class="stbs-cpick-grid">
            <button type="button" class="stbs-cpick-opt ${!currentId ? 'active' : ''}" data-id="">
                <span>自动分配</span>
            </button>
            ${styles.map((st) => `
                <button type="button" class="stbs-cpick-opt ${currentId === st.id ? 'active' : ''}" data-id="${escapeHtml(st.id)}">
                    <span>${escapeHtml(st.name)}</span>
                </button>
            `).join('')}
        </div>
    `;
    const { card, close } = mountPickerModal(title, optsHtml, 360);
    card.querySelectorAll('.stbs-cpick-opt').forEach((btn) => {
        btn.onclick = () => { close(); onPick?.(btn.dataset.id); };
    });
}

export function openCharMotionPicker({ title = '动效设置', currentDialogue = '', currentThought = '', onSave }) {
    const motions = getAllMotions();
    const buildOpts = (cur, group) => {
        const list = motions.filter((m) => m.group === group);
        const others = motions.filter((m) => m.group !== group);
        return `
            <option value="" ${!cur ? 'selected' : ''}>跟随全局</option>
            <option value="random" ${cur === 'random' ? 'selected' : ''}>单人随机</option>
            <option value="none" ${cur === 'none' ? 'selected' : ''}>关闭动效</option>
            <optgroup label="推荐">${list.map((m) => `<option value="${escapeHtml(m.id)}" ${cur === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`).join('')}</optgroup>
            <optgroup label="其他">${others.map((m) => `<option value="${escapeHtml(m.id)}" ${cur === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`).join('')}</optgroup>
        `;
    };
    const bodyHtml = `
        <div style="display:flex; flex-direction:column; gap:8px;">
            <label class="stbs-row" style="gap:8px;">
                <span class="stbs-muted" style="font-size:12px; min-width:56px;">对白动效</span>
                <select class="stbs-select" id="stbs-cm-dlg" style="flex:1;">${buildOpts(currentDialogue, 'dialogue')}</select>
            </label>
            <label class="stbs-row" style="gap:8px;">
                <span class="stbs-muted" style="font-size:12px; min-width:56px;">心声动效</span>
                <select class="stbs-select" id="stbs-cm-tht" style="flex:1;">${buildOpts(currentThought, 'thought')}</select>
            </label>
            <div class="stbs-row" style="justify-content:flex-end; gap:6px; padding-top:4px;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-cm-save">确定</button>
            </div>
        </div>
    `;
    const { card, close } = mountPickerModal(title, bodyHtml, 340);
    card.querySelector('#stbs-cm-save').onclick = () => {
        const dlg = card.querySelector('#stbs-cm-dlg').value;
        const tht = card.querySelector('#stbs-cm-tht').value;
        close();
        onSave?.({ dialogueMotion: dlg, thoughtMotion: tht });
    };
}
