/**
 * ST-BubbleSkin · 通用外观可视化微缩直选卡片
 * - 头像（4 档 2×2：左对白实心头像 vs 右心声头像，同框对比）
 * - 心情展示（3 档：文字与图标 / 仅文字 / 仅图标，与正文顺序严格一致）
 * - 旁白样式（3 档：无 / 细线 / 纸底）
 * - 主题预设（4 档 2×2：直接呈现各主题代表气泡本体，正文即主题名）
 */

import { escapeHtml, getAvatarGlyph } from './utils.js';
import { DEMO_CHAR_KEY, DEMO_CHAR_NAME } from './settings.js';
import { resolveCharacterVisual, resolveMoodBucket, getEffectiveMoodShape } from './palettes.js';
import { resolveAvatarImageUrl } from './aliases.js';
import { isIdbRef, resolveIdbAvatarUrl } from './avatar-store.js';
import { resolveMoodIcon, createMoodIconElement } from './mood-icons.js';

export const THOUGHT_AVATAR_OPTIONS = [
    { id: 'quiet', name: '虚线思考点' },
    { id: 'breathe', name: '柔光呼吸' },
    { id: 'minimal', name: '极简细框' },
    { id: 'film', name: '柔焦胶片' },
];

export const MOOD_DISPLAY_OPTIONS = [
    { id: 'both', name: '文字与图标' },
    { id: 'badge', name: '仅文字' },
    { id: 'icon', name: '仅图标' },
];

export const NARRATION_STYLE_OPTIONS = [
    { id: 'none', name: '无' },
    { id: 'line', name: '细线' },
    { id: 'paper', name: '纸底' },
];

export const ALIGN_MODE_OPTIONS = [
    { id: 'left', name: '全部居左' },
    { id: 'alternate', name: '交替左右' },
    { id: 'fixed_speaker', name: '按人定边' },
];

export const SCENE_PRESETS = [
    {
        id: 'omni', name: '全部风格', enableStyles: null, sampleStyle: '',
        dlgMotion: 'breathe', thtMotion: 'undercurrent', previewStyle: 'pill', previewTheme: 'auto',
        colors: {
            dark: { bg: '#271e38', bg2: '#1c152b', text: '#f1eafb', border: '#6e529e', accent: '#c099ff' },
            light: { bg: '#f5f0ff', bg2: '#ede4ff', text: '#2e1f47', border: '#c4b5fd', accent: '#7c3aed' },
        },
    },
    {
        id: 'sujian', name: '清光素笺',
        enableStyles: ['pill', 'letter-center', 'edge-rider', 'folded', 'minimal-line', 'glass'],
        sampleStyle: 'letter-center', dlgMotion: 'breathe', thtMotion: 'mist',
        previewStyle: 'letter-center', previewTheme: 'light',
        colors: { light: { bg: '#f7f4ec', bg2: '#efe9da', text: '#26302f', border: '#c8bea8', accent: '#2f6f6b' } },
    },
    {
        id: 'yelan', name: '夜色浮光',
        enableStyles: ['neon', 'glass', 'card', 'gradient', 'edge-rider', 'terminal-cli', 'chamfer-cut'],
        sampleStyle: 'neon', dlgMotion: 'sheen', thtMotion: 'undercurrent',
        previewStyle: 'neon', previewTheme: 'dark',
        colors: { dark: { bg: '#182235', bg2: '#101829', text: '#e7f1ff', border: '#3a5680', accent: '#60b8ff' } },
    },
    {
        id: 'gujuan', name: '古卷印笺',
        enableStyles: ['scroll-ornate', 'scroll', 'rail-left', 'letter-center', 'folded', 'stamp', 'xuan-seal'],
        sampleStyle: 'scroll-ornate', dlgMotion: 'halo', thtMotion: 'ripple',
        previewStyle: 'scroll-ornate', previewTheme: 'dark',
        colors: { dark: { bg: '#23201b', bg2: '#1a1713', text: '#f2ead8', border: '#6e5b3b', accent: '#d6b46a' } },
    },
];

function mountAvatarImg(avEl, rawRef) {
    if (!avEl || !rawRef) return;
    const apply = (src) => {
        if (!src) return;
        let img = avEl.querySelector('.stbs-avatar-img');
        if (!img) {
            img = document.createElement('img');
            img.className = 'stbs-avatar-img';
            img.alt = '';
            img.decoding = 'async';
            avEl.appendChild(img);
        }
        img.src = src;
    };
    if (isIdbRef(rawRef)) {
        const cached = resolveIdbAvatarUrl(rawRef, apply);
        if (cached) apply(cached);
    } else apply(rawRef);
}

export function renderThoughtAvatarPicker(host, { settings, effMode, onSelect }) {
    const cur = settings.thoughtAvatarStyle || 'quiet';
    const demoName = settings.demoProfile?.displayName || DEMO_CHAR_NAME;
    const glyph = getAvatarGlyph(demoName) || '林';
    const visual = resolveCharacterVisual(demoName, { overrideKey: DEMO_CHAR_KEY, themeMode: effMode });
    const c = visual?.palette?.[effMode] || visual?.palette?.dark || {
        bg: effMode === 'light' ? '#f5f0ff' : '#271e38',
        accent: effMode === 'light' ? '#7c3aed' : '#c099ff',
        border: effMode === 'light' ? '#c4b5fd' : '#6e529e',
        avatarBg: effMode === 'light' ? '#ddd6fe' : '#d4b8ff',
        avatarText: '#2b1647',
    };
    const vars = `--stbs-bg:${c.bg};--stbs-accent:${c.accent};--stbs-border:${c.border};--stbs-av-bg:${c.avatarBg || c.accent};--stbs-av-text:${c.avatarText || '#1e1e2e'};--stbs-heart-ring:var(--stbs-ui-card);`;
    const demoAvRef = settings.avatarMode === 'glyph' ? '' : resolveAvatarImageUrl(DEMO_CHAR_KEY, demoName);
    const themeCls = effMode === 'light' ? 'stbs-theme-light' : '';

    const wrap = document.createElement('div');
    wrap.className = 'stbs-tstyle-section';
    wrap.innerHTML = `
        <div class="stbs-tstyle-head">头像</div>
        <div class="stbs-tstyle-grid" id="stbs-opt-tstyle-grid" role="radiogroup" aria-label="头像样式对比">
            ${THOUGHT_AVATAR_OPTIONS.map((opt) => `
                <button type="button" class="stbs-tstyle-card ${cur === opt.id ? 'active' : ''}" data-tstyle="${opt.id}" role="radio" aria-checked="${cur === opt.id ? 'true' : 'false'}">
                    <span class="stbs-avpair-stage" style="${vars}">
                        <span class="stbs-avpair-side stbs-dialogue ${themeCls}">
                            <span class="stbs-avatar stbs-tstyle-mini-av"><span class="stbs-avatar-glyph">${escapeHtml(glyph)}</span></span>
                        </span>
                        <span class="stbs-avpair-sep" aria-hidden="true">›</span>
                        <span class="stbs-avpair-side stbs-tstyle-stage stbs-thought stbs-tstyle-${opt.id} ${themeCls}">
                            <span class="stbs-avatar stbs-tstyle-mini-av"><span class="stbs-avatar-glyph">${escapeHtml(glyph)}</span></span>
                        </span>
                    </span>
                    <span class="stbs-tstyle-label">${opt.name}</span>
                </button>
            `).join('')}
        </div>
    `;
    if (demoAvRef) wrap.querySelectorAll('.stbs-tstyle-mini-av').forEach((av) => mountAvatarImg(av, demoAvRef));
    wrap.querySelectorAll('.stbs-tstyle-card').forEach((btn) => { btn.onclick = () => onSelect(btn.dataset.tstyle || 'quiet'); });
    host.appendChild(wrap);
}

export function renderMoodDisplayPicker(host, { settings, effMode, onSelect }) {
    const cur = settings.moodDisplayMode || 'both';
    const bkt = resolveMoodBucket('温柔');
    const mc = bkt?.[effMode] || bkt?.dark || { bg: 'rgba(236, 72, 153, 0.18)', border: 'rgba(244, 114, 182, 0.55)', text: effMode === 'light' ? '#9d174d' : '#fbcfe8' };
    const shape = getEffectiveMoodShape(bkt);
    const vars = `--stbs-mood-bg:${mc.bg};--stbs-mood-border:${mc.border};--stbs-mood-text:${mc.text};`;
    const iconSpec = resolveMoodIcon('温柔', bkt?.id || 'warm_gentle');

    const wrap = document.createElement('div');
    wrap.className = 'stbs-tstyle-section';
    wrap.innerHTML = `
        <div class="stbs-tstyle-head">心情展示</div>
        <div class="stbs-vpick-grid" id="stbs-opt-mdisp-grid" role="radiogroup" aria-label="心情展示方式">
            ${MOOD_DISPLAY_OPTIONS.map((opt) => `
                <button type="button" class="stbs-tstyle-card stbs-vpick-card ${cur === opt.id ? 'active' : ''}" data-md="${opt.id}" role="radio" aria-checked="${cur === opt.id ? 'true' : 'false'}">
                    <span class="stbs-vpick-stage stbs-vpick-mood-stage" data-slot="${opt.id}" style="${vars}"></span>
                    <span class="stbs-tstyle-label">${opt.name}</span>
                </button>
            `).join('')}
        </div>
    `;
    wrap.querySelectorAll('.stbs-vpick-mood-stage').forEach((st) => {
        const mode = st.dataset.slot;
        if (mode === 'both' || mode === 'badge') {
            const pill = document.createElement('span');
            pill.className = `stbs-mood stbs-ms-${shape} stbs-vpick-mini-mood`;
            pill.textContent = '温柔';
            st.appendChild(pill);
        }
        if (mode === 'both' || mode === 'icon') {
            const ico = createMoodIconElement(iconSpec);
            if (ico) st.appendChild(ico);
        }
    });
    wrap.querySelectorAll('.stbs-vpick-card').forEach((btn) => { btn.onclick = () => onSelect(btn.dataset.md || 'both'); });
    host.appendChild(wrap);
}

export function renderNarrationStylePicker(host, { settings, onSelect }) {
    const cur = settings.narrationStyle || 'none';
    const wrap = document.createElement('div');
    wrap.className = 'stbs-tstyle-section';
    wrap.innerHTML = `
        <div class="stbs-tstyle-head">旁白样式</div>
        <div class="stbs-vpick-grid" id="stbs-opt-narr-grid" role="radiogroup" aria-label="旁白样式">
            ${NARRATION_STYLE_OPTIONS.map((opt) => `
                <button type="button" class="stbs-tstyle-card stbs-vpick-card ${cur === opt.id ? 'active' : ''}" data-n="${opt.id}" role="radio" aria-checked="${cur === opt.id ? 'true' : 'false'}">
                    <span class="stbs-vpick-stage"><span class="stbs-narr-mini stbs-narr-mini-${opt.id}"><span class="stbs-narr-mini-tx">窗外细雨轻落</span><span class="stbs-narr-mini-bar"></span></span></span>
                    <span class="stbs-tstyle-label">${opt.name}</span>
                </button>
            `).join('')}
        </div>
    `;
    wrap.querySelectorAll('.stbs-vpick-card').forEach((btn) => { btn.onclick = () => onSelect(btn.dataset.n || 'none'); });
    host.appendChild(wrap);
}

export function renderScenePresetPicker(host, { settings, effMode, onSelect }) {
    const grid = document.createElement('div');
    grid.className = 'stbs-scene-grid';
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', '主题预设');
    SCENE_PRESETS.forEach((sc) => {
        const mode = sc.previewTheme === 'auto' ? effMode : sc.previewTheme;
        const c = sc.colors[mode] || sc.colors.dark || sc.colors.light;
        const active = settings.activeScenePreset === sc.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `stbs-scene-bubble-card ${active ? 'active' : ''}`;
        btn.dataset.id = sc.id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(active));
        btn.innerHTML = `
            <span class="stbs-scene-bbl stbs-dialogue stbs-style-${sc.previewStyle} stbs-theme-${mode}" style="--stbs-bg:${c.bg};--stbs-bg2:${c.bg2};--stbs-text:${c.text};--stbs-border:${c.border};--stbs-accent:${c.accent};">
                <span class="stbs-body stbs-scene-bbl-body">${escapeHtml(sc.name)}</span>
            </span>
        `;
        btn.onclick = () => onSelect(sc);
        grid.appendChild(btn);
    });
    host.appendChild(grid);
}

export function renderAlignModePicker(host, { settings, onSelect }) {
    const cur = settings.bubbleAlignMode || 'left';
    const barsMap = {
        left: '<span class="stbs-align-bar is-a" style="width:66%;"></span><span class="stbs-align-bar is-b" style="width:52%;"></span><span class="stbs-align-bar is-a" style="width:74%;"></span>',
        alternate: '<span class="stbs-align-bar is-a" style="width:62%;"></span><span class="stbs-align-bar is-b is-r" style="width:56%;"></span><span class="stbs-align-bar is-a" style="width:68%;"></span>',
        fixed_speaker: '<span class="stbs-align-bar is-a" style="width:60%;"></span><span class="stbs-align-bar is-a" style="width:48%;"></span><span class="stbs-align-bar is-b is-r" style="width:64%;"></span>',
    };
    const wrap = document.createElement('div');
    wrap.className = 'stbs-tstyle-section';
    wrap.innerHTML = `
        <div class="stbs-tstyle-head">对齐方式</div>
        <div class="stbs-vpick-grid" id="stbs-opt-align-grid" role="radiogroup" aria-label="对齐方式">
            ${ALIGN_MODE_OPTIONS.map((opt) => `
                <button type="button" class="stbs-tstyle-card stbs-vpick-card ${cur === opt.id ? 'active' : ''}" data-al="${opt.id}" role="radio" aria-checked="${cur === opt.id ? 'true' : 'false'}">
                    <span class="stbs-vpick-stage"><span class="stbs-align-mini">${barsMap[opt.id]}</span></span>
                    <span class="stbs-tstyle-label">${opt.name}</span>
                </button>
            `).join('')}
        </div>
    `;
    wrap.querySelectorAll('.stbs-vpick-card').forEach((btn) => { btn.onclick = () => onSelect(btn.dataset.al || 'left'); });
    host.appendChild(wrap);
}

export function renderTypographyPickers(host, { settings, onChange }) {
    const curFontCustom = Boolean(settings.customFontSizeEnabled);
    const curFontSize = Math.max(11, Math.min(24, Number(settings.customFontSize) || 15));
    const curMaxWidth = Math.max(40, Math.min(100, Math.round(Number(settings.bubbleMaxWidth) || 100)));
    const box = document.createElement('div');
    box.style.cssText = 'display:flex; flex-direction:column; gap:8px;';
    box.innerHTML = `
        <div class="stbs-row">
            <span style="font-size:12px; color:var(--stbs-ui-muted);">正文字号</span>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <div class="stbs-pills">
                    <button type="button" class="stbs-pill stbs-fs-mode ${!curFontCustom ? 'active' : ''}" data-m="follow">跟随酒馆</button>
                    <button type="button" class="stbs-pill stbs-fs-mode ${curFontCustom ? 'active' : ''}" data-m="custom">自定义</button>
                </div>
                ${curFontCustom ? `<div class="stbs-num-stepper"><button type="button" class="stbs-btn stbs-btn-sm" id="stbs-fs-dec">−</button><input type="number" step="0.5" min="11" max="24" class="stbs-input" id="stbs-fs-num" value="${curFontSize}" /><button type="button" class="stbs-btn stbs-btn-sm" id="stbs-fs-inc">+</button><span class="stbs-num-unit">px</span></div>` : ''}
            </div>
        </div>
        <div class="stbs-row">
            <span style="font-size:12px; color:var(--stbs-ui-muted);">最大宽度</span>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <div class="stbs-pills">${[65, 80, 100].map((w) => `<button type="button" class="stbs-pill stbs-mw-pill ${curMaxWidth === w ? 'active' : ''}" data-w="${w}">${w === 100 ? '铺满' : `${w}%`}</button>`).join('')}</div>
                <div class="stbs-num-stepper"><input type="number" min="40" max="100" step="5" class="stbs-input" id="stbs-mw-num" value="${curMaxWidth}" title="40%–100%" /><span class="stbs-num-unit">%</span></div>
            </div>
        </div>
    `;
    const setFs = (v) => { settings.customFontSize = Math.max(11, Math.min(24, Math.round((Number(v) || 15) * 2) / 2)); onChange(); };
    const setMw = (v) => { settings.bubbleMaxWidth = Math.max(40, Math.min(100, Math.round(Number(v) || 100))); onChange(); };
    box.querySelectorAll('.stbs-fs-mode').forEach((b) => { b.onclick = () => { settings.customFontSizeEnabled = b.dataset.m === 'custom'; onChange(); }; });
    const fsNum = box.querySelector('#stbs-fs-num'); if (fsNum) fsNum.onchange = (e) => setFs(e.target.value);
    const fsDec = box.querySelector('#stbs-fs-dec'); if (fsDec) fsDec.onclick = () => setFs((Number(settings.customFontSize) || 15) - 0.5);
    const fsInc = box.querySelector('#stbs-fs-inc'); if (fsInc) fsInc.onclick = () => setFs((Number(settings.customFontSize) || 15) + 0.5);
    box.querySelectorAll('.stbs-mw-pill').forEach((b) => { b.onclick = () => setMw(b.dataset.w); });
    box.querySelector('#stbs-mw-num').onchange = (e) => setMw(e.target.value);
    host.appendChild(box);
}

export function renderStreamingStatusControl(host, { settings, isPreviewing = false, onChange, onTogglePreview }) {
    const enabled = settings.streamingStatusEnabled !== false;
    const dlgVal = settings.streamingDialogueLabel ?? '讲话中……';
    const thtVal = settings.streamingThoughtLabel ?? '思索中……';
    const box = document.createElement('div');
    box.className = 'stbs-stream-cfg';
    box.innerHTML = `
        <div class="stbs-row">
            <label class="stbs-switch"><input type="checkbox" id="stbs-opt-stream-st" ${enabled ? 'checked' : ''} /> 流式状态提示</label>
            ${enabled ? `<button type="button" class="stbs-btn stbs-btn-sm ${isPreviewing ? 'stbs-btn-primary' : ''}" id="stbs-opt-stream-try">${isPreviewing ? '停止试看' : '试看'}</button>` : ''}
        </div>
        ${enabled ? `
            <div class="stbs-grid-2">
                <label class="stbs-st-field"><span class="stbs-st-lb">对白提示</span><input class="stbs-input" id="stbs-opt-stream-dlg" placeholder="讲话中……" value="${escapeHtml(dlgVal)}" /></label>
                <label class="stbs-st-field"><span class="stbs-st-lb">心声提示</span><input class="stbs-input" id="stbs-opt-stream-tht" placeholder="思索中……" value="${escapeHtml(thtVal)}" /></label>
            </div>
        ` : ''}
    `;
    box.querySelector('#stbs-opt-stream-st').onchange = (e) => {
        settings.streamingStatusEnabled = e.target.checked;
        onChange(true);
    };
    const tryBtn = box.querySelector('#stbs-opt-stream-try');
    if (tryBtn) tryBtn.onclick = () => onTogglePreview?.();
    const dlgIn = box.querySelector('#stbs-opt-stream-dlg');
    if (dlgIn) dlgIn.oninput = (e) => { settings.streamingDialogueLabel = e.target.value; onChange(false); };
    const thtIn = box.querySelector('#stbs-opt-stream-tht');
    if (thtIn) thtIn.oninput = (e) => { settings.streamingThoughtLabel = e.target.value; onChange(false); };
    host.appendChild(box);
}
