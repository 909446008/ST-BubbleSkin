/**
 * ST-BubbleSkin · 情绪色系居中紧凑编辑浮层（实时预览胶囊形态 + 配色 + 外置图标）
 */

import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { MOOD_SHAPES, normalizeMood, saveMoodBucketStyle, synthesizeMoodColorsFromHex } from './palettes.js';
import { resolveMoodIcon, createMoodIconElement, normalizeIconMoodKey } from './mood-icons.js';
import { openMoodIconPicker } from './ui-mood-icon-picker.js';
import { getOverlayRoot } from './overlay-root.js';

export function openMoodBucketEditorModal({ bucket, mode = 'dark', onSaved, notify }) {
    if (!bucket || typeof document === 'undefined') return;
    document.getElementById('stbs-me-mask')?.remove();

    let editMode = mode === 'light' ? 'light' : 'dark';
    let curShape = bucket.shape || 'pill';
    let curAccent = bucket.accentHex || '#8b5cf6';
    const colorsByMode = {
        dark: { ...(bucket.dark || {}) },
        light: { ...(bucket.light || {}) },
    };
    const hexOrFallback = (val, m) => (/^#[0-9a-f]{6}$/i.test(val || '') ? val : (m === 'dark' ? '#eef2ff' : '#1e293b'));
    let curIcon = getSettings().moodBucketIcons?.[bucket.id] || '';
    let accentTouched = false;
    let textTouched = { dark: false, light: false };

    const mask = document.createElement('div');
    mask.id = 'stbs-me-mask';
    mask.className = 'stbs-av-lightbox-mask';
    const card = document.createElement('div');
    card.className = 'stbs-av-lightbox-card';
    card.style.width = 'min(420px, calc(100vw - 24px))';
    card.innerHTML = `
        <div class="stbs-row">
            <strong style="font-size:14px;">编辑情绪 · ${escapeHtml(bucket.name)}</strong>
            <div style="display:flex; gap:6px; align-items:center;">
                <div class="stbs-seg-groove" id="stbs-me-mseg">
                    <button type="button" data-m="light" class="${editMode === 'light' ? 'active' : ''}">日间</button>
                    <button type="button" data-m="dark" class="${editMode === 'dark' ? 'active' : ''}">夜间</button>
                </div>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-me-close">取消</button>
            </div>
        </div>
        <div id="stbs-me-prev" style="display:flex; align-items:center; justify-content:center; gap:8px; padding:12px; border-radius:10px; border:1px solid var(--stbs-ui-border-soft);"></div>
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
                <span class="stbs-muted" id="stbs-me-tlbl">${editMode === 'light' ? '日间文字' : '夜间文字'}</span>
                <input type="color" class="stbs-color-chip" id="stbs-me-text" value="${escapeHtml(hexOrFallback(colorsByMode[editMode].text, editMode))}" />
            </label>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-me-ico" style="margin-left:auto;">组默认图标</button>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px; padding-top:6px; border-top:1px solid var(--stbs-ui-border-soft);">
            <span class="stbs-muted" style="font-size:11.5px;">细分情绪词图标（点击单个词独立修改图标）</span>
            <div class="stbs-mw-grid" id="stbs-me-words"></div>
            <div class="stbs-row" style="gap:6px;">
                <input class="stbs-input" id="stbs-me-newword" placeholder="添加新词到此情绪组（如：醋意）" style="flex:1;" />
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-me-addword">添加</button>
            </div>
        </div>
        <div class="stbs-row" style="justify-content:flex-end; gap:6px; padding-top:4px;">
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-me-save">保存</button>
        </div>
    `;
    mask.appendChild(card);
    getOverlayRoot().appendChild(mask);

    const prevBox = card.querySelector('#stbs-me-prev');
    const textInp = card.querySelector('#stbs-me-text');
    const textLbl = card.querySelector('#stbs-me-tlbl');
    const paintPreview = () => {
        const colors = accentTouched
            ? { ...synthesizeMoodColorsFromHex(curAccent)[editMode], ...(textTouched[editMode] ? { text: colorsByMode[editMode].text } : {}) }
            : colorsByMode[editMode];
        prevBox.innerHTML = '';
        prevBox.style.background = editMode === 'light' ? '#eef2f8' : '#121521';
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

    const wordsBox = card.querySelector('#stbs-me-words');
    const paintWords = () => {
        const s = getSettings();
        const customWords = Object.entries(s.moodOverrides || {}).filter(([, bid]) => bid === bucket.id).map(([w]) => w);
        const allWords = Array.from(new Set([...customWords, ...(bucket.keywords || []).slice(0, 18)]));
        wordsBox.innerHTML = '';
        if (!allWords.length) {
            wordsBox.innerHTML = '<span class="stbs-muted" style="font-size:11.5px;">暂无细分词，可在下方添加</span>';
            return;
        }
        const customSet = new Set(customWords);
        allWords.forEach((w) => {
            const nk = normalizeIconMoodKey(w);
            const hasOv = Boolean(s.moodWordIcons?.[nk]);
            const isUserWord = customSet.has(w);
            const chip = document.createElement('span');
            chip.className = `stbs-mw-chip ${hasOv ? 'is-custom' : ''}`;
            chip.title = `点击设置「${w}」专属图标`;
            chip.appendChild(createMoodIconElement(resolveMoodIcon(w, bucket.id), w));
            const sp = document.createElement('span');
            sp.textContent = w;
            chip.appendChild(sp);
            if (isUserWord) {
                const del = document.createElement('button');
                del.type = 'button';
                del.className = 'stbs-mw-del';
                del.title = `删除「${w}」`;
                del.textContent = '×';
                del.onclick = (e) => {
                    e.stopPropagation();
                    const cur = getSettings();
                    if (cur.moodOverrides) delete cur.moodOverrides[w];
                    if (cur.moodWordIcons) delete cur.moodWordIcons[nk];
                    saveSettings(); paintWords();
                    if (typeof onSaved === 'function') onSaved();
                };
                chip.appendChild(del);
            }
            chip.onclick = () => openMoodIconPicker({
                currentIcon: s.moodWordIcons?.[nk] || '',
                title: `细分词图标 · ${w}`,
                notify,
                onPick: (v) => {
                    const cur = getSettings();
                    if (!cur.moodWordIcons) cur.moodWordIcons = {};
                    cur.moodWordIcons[nk] = v;
                    saveSettings(); paintWords();
                    if (typeof onSaved === 'function') onSaved();
                },
                onReset: () => {
                    const cur = getSettings();
                    if (cur.moodWordIcons) delete cur.moodWordIcons[nk];
                    saveSettings(); paintWords();
                    if (typeof onSaved === 'function') onSaved();
                },
            });
            wordsBox.appendChild(chip);
        });
    };
    paintPreview();
    paintWords();

    const close = () => { mask.remove(); document.removeEventListener('keydown', onEsc); };
    const onEsc = (e) => { if (!shouldIgnoreEscClose(e)) close(); };
    document.addEventListener('keydown', onEsc);
    mask.onclick = (e) => { if (e.target === mask) close(); };
    card.querySelector('#stbs-me-close').onclick = close;

    card.querySelectorAll('#stbs-me-mseg button').forEach((b) => {
        b.onclick = () => {
            editMode = b.dataset.m;
            card.querySelectorAll('#stbs-me-mseg button').forEach((x) => x.classList.toggle('active', x === b));
            textLbl.textContent = editMode === 'light' ? '日间文字' : '夜间文字';
            const cNow = accentTouched && !textTouched[editMode] ? synthesizeMoodColorsFromHex(curAccent)[editMode] : colorsByMode[editMode];
            textInp.value = hexOrFallback(cNow.text, editMode);
            paintPreview();
        };
    });
    card.querySelector('#stbs-me-shape').onchange = (e) => { curShape = e.target.value; paintPreview(); };
    card.querySelector('#stbs-me-accent').oninput = (e) => { curAccent = e.target.value; accentTouched = true; paintPreview(); };
    textInp.oninput = (e) => { colorsByMode[editMode].text = e.target.value; textTouched[editMode] = true; paintPreview(); };
    card.querySelector('#stbs-me-ico').onclick = () => openMoodIconPicker({
        currentIcon: curIcon,
        title: `组默认图标 · ${bucket.name}`,
        notify,
        onPick: (v) => { curIcon = v; paintPreview(); },
        onReset: () => { curIcon = ''; paintPreview(); },
    });
    const addWordFn = () => {
        const w = normalizeMood(card.querySelector('#stbs-me-newword').value);
        if (!w) return;
        const cur = getSettings();
        if (!cur.moodOverrides) cur.moodOverrides = {};
        cur.moodOverrides[w] = bucket.id;
        saveSettings();
        card.querySelector('#stbs-me-newword').value = '';
        paintWords();
        if (typeof onSaved === 'function') onSaved();
    };
    card.querySelector('#stbs-me-addword').onclick = addWordFn;
    card.querySelector('#stbs-me-newword').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addWordFn(); } };

    card.querySelector('#stbs-me-save').onclick = () => {
        const patch = { shape: curShape };
        if (accentTouched) {
            const synth = synthesizeMoodColorsFromHex(curAccent);
            if (textTouched.dark) synth.dark.text = colorsByMode.dark.text;
            if (textTouched.light) synth.light.text = colorsByMode.light.text;
            patch.dark = synth.dark;
            patch.light = synth.light;
        } else {
            if (textTouched.dark) patch.dark = colorsByMode.dark;
            if (textTouched.light) patch.light = colorsByMode.light;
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
    };
}
