/**
 * ST-BubbleSkin · 可视化自定义样式编辑器（实时联动右侧预览）
 */

import { escapeHtml } from './utils.js';
import { saveCustomStyleRecipe } from './styles.js';

function buildRecipeFromState(state) {
    const dlg = [];
    dlg.push(`border-radius: ${state.radius}px;`);
    if (state.borderStyle === 'none') {
        dlg.push('border: none;');
    } else {
        dlg.push(`border: ${state.borderWidth}px ${state.borderStyle} var(--stbs-border);`);
    }
    if (state.leftBar) {
        dlg.push('border-left: 4px solid var(--stbs-accent);');
    }
    if (state.bgStyle === 'gradient') {
        dlg.push('background: linear-gradient(135deg, var(--stbs-bg) 0%, var(--stbs-bg2) 100%);');
    } else if (state.bgStyle === 'glass') {
        dlg.push('background: color-mix(in srgb, var(--stbs-bg) 56%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);');
    } else if (state.bgStyle === 'transparent') {
        dlg.push('background: transparent;');
    } else {
        dlg.push('background: var(--stbs-bg);');
    }
    if (state.shadow === 'none') {
        dlg.push('box-shadow: none;');
    } else if (state.shadow === 'glow') {
        dlg.push('box-shadow: 0 0 14px color-mix(in srgb, var(--stbs-accent) 32%, transparent);');
    } else {
        dlg.push('box-shadow: 0 6px 18px rgba(0, 0, 0, 0.2);');
    }
    if (state.extraCss && state.extraCss.trim()) {
        dlg.push(state.extraCss.trim());
    }
    return {
        id: state.id || `custom-${Date.now().toString(36)}`,
        name: (state.name || '').trim() || '自定义样式',
        badge: (state.badge || '').trim() || '自定义',
        desc: (state.desc || '').trim() || '自定义样式',
        dialogueCss: dlg.join(' '),
        beforeCss: '',
        afterCss: '',
        thoughtCss: state.leftBar ? 'border-left: 4px dashed var(--stbs-accent);' : '',
        isCustom: true,
    };
}

export function renderVisualStyleEditor(slot, { existing = null, onPreview, onSaved, onCancel, notify }) {
    const state = {
        id: existing?.id || '',
        name: existing?.name || '',
        badge: existing?.badge || '自定义',
        desc: existing?.desc || '',
        radius: 14,
        borderStyle: 'solid',
        borderWidth: 1,
        leftBar: false,
        bgStyle: 'solid',
        shadow: 'soft',
        extraCss: existing?.dialogueCss || '',
    };

    slot.innerHTML = `
        <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:10px;">
            <div class="stbs-row">
                <b>${existing ? `编辑样式 · ${escapeHtml(existing.name)}` : '新建样式'}</b>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-se-cancel">取消</button>
            </div>
            <div class="stbs-grid-2">
                <input class="stbs-input" id="stbs-se-name" placeholder="样式名称" value="${escapeHtml(state.name)}" />
                <input class="stbs-input" id="stbs-se-desc" placeholder="简短描述（选填）" value="${escapeHtml(state.desc)}" />
            </div>
            <div class="stbs-grid-2">
                <label class="stbs-row" style="font-size:12px;">
                    <span>圆角 <b id="stbs-se-rad-val">${state.radius}px</b></span>
                    <input type="range" id="stbs-se-rad" min="0" max="28" value="${state.radius}" style="width:120px;" />
                </label>
                <select class="stbs-select" id="stbs-se-bg">
                    <option value="solid">底面：纯色</option>
                    <option value="gradient">底面：斜向渐变</option>
                    <option value="glass">底面：毛玻璃</option>
                    <option value="transparent">底面：无底色</option>
                </select>
                <select class="stbs-select" id="stbs-se-border">
                    <option value="solid">边框：实线</option>
                    <option value="dashed">边框：虚线</option>
                    <option value="double">边框：双线</option>
                    <option value="none">边框：无边框</option>
                </select>
                <select class="stbs-select" id="stbs-se-shadow">
                    <option value="soft">阴影：柔和</option>
                    <option value="glow">阴影：强调光晕</option>
                    <option value="none">阴影：无阴影</option>
                </select>
            </div>
            <label class="stbs-switch"><input type="checkbox" id="stbs-se-bar" /> 左侧强调色条</label>
            <input class="stbs-input" id="stbs-se-extra" placeholder="附加 CSS 属性（选填，如 letter-spacing: 0.04em;）" value="${escapeHtml(state.extraCss)}" />
            <div style="display:flex; gap:8px;">
                <button type="button" class="stbs-btn stbs-btn-primary stbs-btn-sm" id="stbs-se-save">保存样式</button>
            </div>
        </div>
    `;

    const syncPreview = () => {
        state.name = slot.querySelector('#stbs-se-name').value;
        state.desc = slot.querySelector('#stbs-se-desc').value;
        state.radius = Number(slot.querySelector('#stbs-se-rad').value);
        slot.querySelector('#stbs-se-rad-val').textContent = `${state.radius}px`;
        state.bgStyle = slot.querySelector('#stbs-se-bg').value;
        state.borderStyle = slot.querySelector('#stbs-se-border').value;
        state.borderWidth = state.borderStyle === 'double' ? 3 : 1;
        state.shadow = slot.querySelector('#stbs-se-shadow').value;
        state.leftBar = slot.querySelector('#stbs-se-bar').checked;
        state.extraCss = slot.querySelector('#stbs-se-extra').value;
        onPreview(buildRecipeFromState(state));
    };

    slot.querySelectorAll('input, select').forEach((el) => {
        el.addEventListener('input', syncPreview);
        el.addEventListener('change', syncPreview);
    });
    syncPreview();

    slot.querySelector('#stbs-se-cancel').onclick = () => {
        slot.innerHTML = '';
        onCancel();
    };
    slot.querySelector('#stbs-se-save').onclick = () => {
        const name = slot.querySelector('#stbs-se-name').value.trim();
        if (!name) return notify('请填写样式名称', 'warning');
        try {
            const recipe = buildRecipeFromState(state);
            const saved = saveCustomStyleRecipe(recipe);
            slot.innerHTML = '';
            onSaved(saved);
        } catch (err) {
            notify(`保存失败：${err.message}`, 'error');
        }
    };
}
