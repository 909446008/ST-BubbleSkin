/**
 * ST-BubbleSkin · 角色外观紧凑选择器
 * - 工作台（传 anchor）：轻量锚定气泡，不遮罩、点外 / Esc 即关；动效改为芯片直点即时生效
 * - 旧面板（不传 anchor）：保留原居中弹窗
 */

import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { getAllPalettes, getEnabledPalettes, getAllStyles, getEnabledStyles } from './palettes.js';
import { getAllMotions } from './motion.js';
import { getOverlayRoot } from './overlay-root.js';

let openPop = null;
function closePickerPopover() {
    if (openPop) { try { openPop.close(); } catch { /* ignore */ } openPop = null; }
}

function pickDifferentRandom(pool, excludeId = '') {
    if (!Array.isArray(pool) || pool.length === 0) return null;
    if (pool.length === 1) return pool[0];
    const filtered = excludeId ? pool.filter((x) => x.id !== excludeId) : pool;
    const list = filtered.length > 0 ? filtered : pool;
    return list[Math.floor(Math.random() * list.length)];
}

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
    closePickerPopover();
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

/** 轻量锚定气泡：贴在被点行下方/上方，不挡全屏、点外面或 Esc 即关 */
function mountPickerPopover(anchor, title, bodyHtml, widthPx = 320) {
    closePickerPopover();
    const pop = document.createElement('div');
    pop.className = 'stbs-cpick-pop';
    pop.setAttribute('role', 'dialog');
    pop.innerHTML = `
        <div class="stbs-cpick-pop-h"><strong>${escapeHtml(title)}</strong><button type="button" class="stbs-cpick-pop-x" aria-label="关闭">×</button></div>
        <div class="stbs-cpick-pop-b">${bodyHtml}</div>
    `;
    getOverlayRoot().appendChild(pop);
    pop.style.visibility = 'hidden';
    const place = () => {
        const r = anchor.getBoundingClientRect();
        const w = Math.min(widthPx, window.innerWidth - 16);
        pop.style.width = `${w}px`;
        const pr = pop.getBoundingClientRect();
        const left = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - w - 8));
        let top = r.bottom + 6;
        if (top + pr.height > window.innerHeight - 8) top = Math.max(8, r.top - pr.height - 6);
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;
        pop.style.visibility = 'visible';
    };
    place();
    const close = () => {
        document.removeEventListener('keydown', onEsc, true);
        document.removeEventListener('pointerdown', onDown, true);
        pop.remove();
        if (openPop && openPop.pop === pop) openPop = null;
    };
    const onEsc = (e) => { if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); e.stopPropagation(); close(); } };
    const onDown = (e) => {
        if (pop.contains(e.target)) return;
        if (anchor && (anchor === e.target || (anchor.contains && anchor.contains(e.target)))) return;
        close();
    };
    setTimeout(() => {
        document.addEventListener('pointerdown', onDown, true);
        document.addEventListener('keydown', onEsc, true);
    }, 0);
    pop.querySelector('.stbs-cpick-pop-x').onclick = close;
    const handle = { pop, card: pop, close, anchor };
    openPop = handle;
    return handle;
}

export function openCharPalettePicker({ title = '选择配色', currentId = '', mode = 'dark', onPick, anchor = null }) {
    if (anchor && openPop && openPop.anchor === anchor) { closePickerPopover(); return; }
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
    const { card, close } = anchor ? mountPickerPopover(anchor, title, optsHtml, 340) : mountPickerModal(title, optsHtml, 380);
    card.querySelectorAll('.stbs-cpick-opt').forEach((btn) => {
        btn.onclick = () => { close(); onPick?.(btn.dataset.id); };
    });
}

export function openCharStylePicker({ title = '选择样式', currentId = '', onPick, anchor = null }) {
    if (anchor && openPop && openPop.anchor === anchor) { closePickerPopover(); return; }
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
    const { card, close } = anchor ? mountPickerPopover(anchor, title, optsHtml, 320) : mountPickerModal(title, optsHtml, 360);
    card.querySelectorAll('.stbs-cpick-opt').forEach((btn) => {
        btn.onclick = () => { close(); onPick?.(btn.dataset.id); };
    });
}

export function openCharMotionPicker({ title = '动效设置', currentDialogue = '', currentThought = '', onSave, anchor = null }) {
    if (anchor && openPop && openPop.anchor === anchor) { closePickerPopover(); return; }
    const motions = getAllMotions();

    if (anchor) {
        // 轻量气泡：芯片直点，点一下就生效（没有「确定」步骤）
        const cur = { dlg: currentDialogue || '', tht: currentThought || '' };
        const groupHtml = (group, label, curVal) => {
            const main = [['', '跟随全局'], ['random', '单人随机'], ['none', '关闭动效']];
            const rec = motions.filter((m) => m.group === group);
            const others = motions.filter((m) => m.group !== group);
            const chip = (id, text) => `<button type="button" class="stbs-cpick-chip ${curVal === id ? 'active' : ''}" data-g="${group}" data-id="${escapeHtml(id)}">${escapeHtml(text)}</button>`;
            return `
                <div class="stbs-cpick-mrow">
                    <span class="stbs-cpick-mk">${escapeHtml(label)}</span>
                    <div class="stbs-cpick-chips">
                        ${main.map(([id, text]) => chip(id, text)).join('')}
                        ${rec.map((m) => chip(m.id, m.name)).join('')}
                        ${others.length ? `<span class="stbs-cpick-sep"></span>${others.map((m) => chip(m.id, m.name)).join('')}` : ''}
                    </div>
                </div>`;
        };
        const bodyHtml = `
            ${groupHtml('dialogue', '对白动效', cur.dlg)}
            ${groupHtml('thought', '心声动效', cur.tht)}
            <div class="stbs-cpick-pop-f"><span class="stbs-muted" style="font-size:11.5px;">点选即生效</span><button type="button" class="stbs-btn stbs-btn-sm stbs-cpick-done">完成</button></div>
        `;
        const { pop, close } = mountPickerPopover(anchor, title, bodyHtml, 360);
        pop.addEventListener('click', (e) => {
            const chipBtn = e.target.closest('.stbs-cpick-chip');
            if (!chipBtn) return;
            if (chipBtn.dataset.g === 'dialogue') cur.dlg = chipBtn.dataset.id || '';
            else cur.tht = chipBtn.dataset.id || '';
            pop.querySelectorAll('.stbs-cpick-chip[data-g="' + chipBtn.dataset.g + '"]').forEach((x) => x.classList.toggle('active', x === chipBtn));
            onSave?.({ dialogueMotion: cur.dlg, thoughtMotion: cur.tht });
        });
        pop.querySelector('.stbs-cpick-done').onclick = close;
        return;
    }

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
