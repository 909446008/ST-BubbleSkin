/**
 * ST-BubbleSkin · 通用外观可视化微缩直选卡片
 * - 心声头像（4 档：虚线思考点 / 柔光呼吸 / 极简细框 / 柔焦胶片，自动联动真图/首字）
 * - 心情展示（3 档：图标与文字 / 仅文字 / 仅图标）
 * - 旁白样式（3 档：无 / 细线 / 纸底）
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
    { id: 'both', name: '图标与文字' },
    { id: 'badge', name: '仅文字' },
    { id: 'icon', name: '仅图标' },
];

export const NARRATION_STYLE_OPTIONS = [
    { id: 'none', name: '无' },
    { id: 'line', name: '细线' },
    { id: 'paper', name: '纸底' },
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
    } else {
        apply(rawRef);
    }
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
    };
    const stageVars = `--stbs-bg:${c.bg};--stbs-accent:${c.accent};--stbs-border:${c.border};--stbs-heart-ring:var(--stbs-ui-card);`;
    const demoAvRef = settings.avatarMode === 'glyph' ? '' : resolveAvatarImageUrl(DEMO_CHAR_KEY, demoName);

    const wrap = document.createElement('div');
    wrap.className = 'stbs-tstyle-section';
    wrap.innerHTML = `
        <div class="stbs-tstyle-head">心声头像</div>
        <div class="stbs-tstyle-grid" id="stbs-opt-tstyle-grid" role="radiogroup" aria-label="心声头像样式">
            ${THOUGHT_AVATAR_OPTIONS.map((opt) => `
                <button type="button" class="stbs-tstyle-card ${cur === opt.id ? 'active' : ''}" data-tstyle="${opt.id}" role="radio" aria-checked="${cur === opt.id ? 'true' : 'false'}">
                    <span class="stbs-tstyle-stage stbs-thought stbs-tstyle-${opt.id} ${effMode === 'light' ? 'stbs-theme-light' : ''}" style="${stageVars}">
                        <span class="stbs-avatar stbs-tstyle-mini-av"><span class="stbs-avatar-glyph">${escapeHtml(glyph)}</span></span>
                    </span>
                    <span class="stbs-tstyle-label">${opt.name}</span>
                </button>
            `).join('')}
        </div>
    `;
    if (demoAvRef) {
        wrap.querySelectorAll('.stbs-tstyle-mini-av').forEach((av) => mountAvatarImg(av, demoAvRef));
    }
    wrap.querySelectorAll('.stbs-tstyle-card').forEach((btn) => {
        btn.onclick = () => onSelect(btn.dataset.tstyle || 'quiet');
    });
    host.appendChild(wrap);
}

export function renderMoodDisplayPicker(host, { settings, effMode, onSelect }) {
    const cur = settings.moodDisplayMode || 'both';
    const bkt = resolveMoodBucket('温柔');
    const mc = bkt?.[effMode] || bkt?.dark || {
        bg: 'rgba(236, 72, 153, 0.18)',
        border: 'rgba(244, 114, 182, 0.55)',
        text: effMode === 'light' ? '#9d174d' : '#fbcfe8',
    };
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
        if (mode === 'both' || mode === 'icon') {
            const ico = createMoodIconElement(iconSpec);
            if (ico) st.appendChild(ico);
        }
        if (mode === 'both' || mode === 'badge') {
            const pill = document.createElement('span');
            pill.className = `stbs-mood stbs-ms-${shape} stbs-vpick-mini-mood`;
            pill.textContent = '温柔';
            st.appendChild(pill);
        }
    });
    wrap.querySelectorAll('.stbs-vpick-card').forEach((btn) => {
        btn.onclick = () => onSelect(btn.dataset.md || 'both');
    });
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
                    <span class="stbs-vpick-stage">
                        <span class="stbs-narr-mini stbs-narr-mini-${opt.id}">
                            <span class="stbs-narr-mini-tx">窗外细雨轻落</span>
                            <span class="stbs-narr-mini-bar"></span>
                        </span>
                    </span>
                    <span class="stbs-tstyle-label">${opt.name}</span>
                </button>
            `).join('')}
        </div>
    `;
    wrap.querySelectorAll('.stbs-vpick-card').forEach((btn) => {
        btn.onclick = () => onSelect(btn.dataset.n || 'none');
    });
    host.appendChild(wrap);
}
