/**
 * ST-BubbleSkin · 情绪色系居中紧凑编辑浮层（实时预览胶囊形态 + 配色 + 外置图标）
 */

import { escapeHtml } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { MOOD_SHAPES, saveMoodBucketStyle, synthesizeMoodColorsFromHex } from './palettes.js';
import { resolveMoodIcon, createMoodIconElement } from './mood-icons.js';
import { openMoodIconPicker } from './ui-mood-icon-picker.js';

export function openMoodBucketEditorModal({ bucket, mode = 'dark', onSaved, notify }) {
    if (!bucket || typeof document === 'undefined') return;
    document.getElementById('stbs-me-mask')?.remove();

    const c = bucket[mode] || bucket.dark;
    let curShape = bucket.shape || 'pill';
    let curAccent = bucket.accentHex || '#8b5cf6';
    let curText = /^#[0-9a-f]{6}$/i.test(c?.text || '') ? c.text : (mode === 'dark' ? '#eef2ff' : '#1e293b');
    let curIcon = getSettings().moodBucketIcons?.[bucket.id] || '';
    let accentTouched = false;

    const mask = document.createElement('div');
    mask.id = 'stbs-me-mask';
    mask.className = 'stbs-av-lightbox-mask';
    const card = document.createElement('div');
    card.className = 'stbs-av-lightbox-card';
    card.style.width = 'min(360px, calc(100vw - 28px))';
    card.innerHTML = `
        <div class="stbs-row">
            <strong style="font-size:14px;">编辑情绪 · ${escapeHtml(bucket.name)}</strong>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-me-close">取消</button>
        </div>
        <div id="stbs-me-prev" style="display:flex; align-items:center; justify-content:center; gap:8px; padding:12px; border-radius:10px; background:var(--stbs-ui-card, rgba(255,255,255,0.04)); border:1px solid var(--stbs-ui-border-soft);"></div>
        <div class="stbs-row" style="gap:8px;">
            <span class="stbs-muted" style="font-size:12px;">胶囊形态</span>
            <select class="stbs-select" id="stbs-me-shape" style="flex:1;">
                ${MOOD_SHAPES.map((sh) => `<option value="${sh.id}" ${curShape === sh.id ? 'selected' : ''}>${escapeHtml(sh.name)}</option>`).join('')}
            </select>
        </div>
        <div class="stbs-row" style="gap:10px;">
            <label style="display:flex; align-items:center; gap:6px; font-size:12px;">
                <span class="stbs-muted">主色</span>
                <input type="color" class="stbs-color-chip" id="stbs-me-accent" value="${escapeHtml(curAccent)}" />
            </label>
            <label style="display:flex; align-items:center; gap:6px; font-size:12px;">
                <span class="stbs-muted">文字</span>
                <input type="color" class="stbs-color-chip" id="stbs-me-text" value="${escapeHtml(curText)}" />
            </label>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-me-ico" style="margin-left:auto;">换图标</button>
        </div>
        <div class="stbs-row" style="justify-content:flex-end; gap:6px; padding-top:4px;">
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-me-save">保存</button>
        </div>
    `;
    mask.appendChild(card);
    document.body.appendChild(mask);

    const prevBox = card.querySelector('#stbs-me-prev');
    const paintPreview = () => {
        const colors = accentTouched ? synthesizeMoodColorsFromHex(curAccent)[mode] : { ...c };
        colors.text = curText;
        prevBox.innerHTML = '';
        prevBox.style.setProperty('--stbs-mood-text', colors.text);
        const pill = document.createElement('span');
        pill.className = `stbs-mood stbs-ms-${curShape}`;
        pill.style.setProperty('--stbs-mood-bg', colors.bg);
        pill.style.setProperty('--stbs-mood-border', colors.border);
        pill.style.setProperty('--stbs-mood-text', colors.text);
        pill.textContent = bucket.name;
        const ico = createMoodIconElement(curIcon || resolveMoodIcon('', bucket.id), bucket.name);
        prevBox.append(pill, ico);
    };
    paintPreview();

    const close = () => { mask.remove(); document.removeEventListener('keydown', onEsc); };
    const onEsc = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onEsc);
    mask.onclick = (e) => { if (e.target === mask) close(); };
    card.querySelector('#stbs-me-close').onclick = close;

    card.querySelector('#stbs-me-shape').onchange = (e) => { curShape = e.target.value; paintPreview(); };
    card.querySelector('#stbs-me-accent').oninput = (e) => { curAccent = e.target.value; accentTouched = true; paintPreview(); };
    card.querySelector('#stbs-me-text').oninput = (e) => { curText = e.target.value; paintPreview(); };
    card.querySelector('#stbs-me-ico').onclick = () => openMoodIconPicker({
        currentIcon: curIcon,
        title: `图标 · ${bucket.name}`,
        notify,
        onPick: (v) => { curIcon = v; paintPreview(); },
        onReset: () => { curIcon = ''; paintPreview(); },
    });

    card.querySelector('#stbs-me-save').onclick = () => {
        const patch = { shape: curShape };
        if (accentTouched) {
            const synth = synthesizeMoodColorsFromHex(curAccent);
            synth[mode].text = curText;
            patch.dark = synth.dark;
            patch.light = synth.light;
        } else {
            patch[mode] = { ...c, text: curText };
        }
        saveMoodBucketStyle(bucket.id, patch);
        const s = getSettings();
        s.moodStyleMode = 'per_mood';
        if (!s.moodBucketIcons) s.moodBucketIcons = {};
        if (curIcon) s.moodBucketIcons[bucket.id] = curIcon;
        else delete s.moodBucketIcons[bucket.id];
        saveSettings();
        close();
        if (typeof onSaved === 'function') onSaved();
        if (notify) notify(`已更新「${bucket.name}」`, 'success');
    };
}
