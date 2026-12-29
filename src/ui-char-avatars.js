/**
 * ST-BubbleSkin · 角色主头像 + 按情绪色系差分头像上传/管理区
 */

import { escapeHtml } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getMoodBuckets } from './palettes.js';
import { saveAvatarBlob, deleteAvatarBlob, isIdbRef, resolveIdbAvatarUrl } from './avatar-store.js';

function pickImageFile(onPicked) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = () => {
        const f = inp.files?.[0];
        if (f) onPicked(f);
    };
    inp.click();
}

export function mountThumbImg(boxEl, ref) {
    if (!boxEl || !ref) return;
    const apply = (src) => {
        if (!src) return;
        boxEl.style.backgroundImage = `url("${src.replace(/"/g, '\\"')}")`;
        boxEl.classList.add('has-img');
    };
    if (isIdbRef(ref)) {
        const cached = resolveIdbAvatarUrl(ref, (u) => apply(u));
        if (cached) apply(cached);
    } else {
        apply(ref);
    }
}

export function renderCharacterAvatarSection(container, { norm, displayName, ensureOv, onChanged, notify }) {
    const ov = getSettings().characterOverrides?.[norm] || {};
    const buckets = getMoodBuckets();
    const moodMap = ov.moodAvatars || {};
    const mainRef = ov.avatarUrl || '';

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex; flex-direction:column; gap:8px; padding-top:6px; border-top:1px solid var(--stbs-ui-border-soft);';
    wrap.innerHTML = `
        <div class="stbs-row">
            <span style="font-size:12px; font-weight:700;">主头像</span>
            <div style="display:flex; gap:5px; align-items:center;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-av-up-main">上传图片</button>
                ${mainRef ? '<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-av-clr-main">清除</button>' : ''}
            </div>
        </div>
        <input class="stbs-input stbs-av-url-main" placeholder="或输入图片链接（未配情绪头像时自动使用）" value="${escapeHtml(isIdbRef(mainRef) ? '' : mainRef)}" />
        <div style="font-size:12px; font-weight:700; margin-top:2px;">情绪差分头像（点击上传，右键或点 × 清除）</div>
        <div class="stbs-mood-av-grid" id="stbs-mav-grid"></div>
    `;
    container.appendChild(wrap);

    wrap.querySelector('.stbs-av-up-main').onclick = () => {
        pickImageFile(async (file) => {
            try {
                const ref = await saveAvatarBlob(`main_${norm}_${Date.now().toString(36)}`, file);
                const t = ensureOv();
                if (isIdbRef(t.avatarUrl)) await deleteAvatarBlob(t.avatarUrl);
                t.avatarUrl = ref;
                saveSettings(); onChanged();
                notify(`已上传「${displayName}」主头像`, 'success');
            } catch (err) {
                notify(`上传失败：${err.message}`, 'error');
            }
        });
    };
    const clrMain = wrap.querySelector('.stbs-av-clr-main');
    if (clrMain) {
        clrMain.onclick = async () => {
            const t = ensureOv();
            if (isIdbRef(t.avatarUrl)) await deleteAvatarBlob(t.avatarUrl);
            delete t.avatarUrl;
            saveSettings(); onChanged();
        };
    }
    wrap.querySelector('.stbs-av-url-main').onchange = async (e) => {
        const u = e.target.value.trim();
        const t = ensureOv();
        if (u) {
            if (isIdbRef(t.avatarUrl)) await deleteAvatarBlob(t.avatarUrl);
            t.avatarUrl = u;
        } else if (!isIdbRef(t.avatarUrl)) {
            delete t.avatarUrl;
        }
        saveSettings(); onChanged();
    };

    const grid = wrap.querySelector('#stbs-mav-grid');
    buckets.forEach((b) => {
        const ref = moodMap[b.id] || '';
        const cell = document.createElement('div');
        cell.className = `stbs-mav-cell ${ref ? 'has-custom' : ''}`;
        cell.innerHTML = `
            <div class="stbs-mav-thumb"><span>${escapeHtml(b.name.slice(0, 2))}</span></div>
            <span class="stbs-mav-label">${escapeHtml(b.name)}</span>
            ${ref ? '<button type="button" class="stbs-mav-del" title="清除">×</button>' : ''}
        `;
        if (ref) mountThumbImg(cell.querySelector('.stbs-mav-thumb'), ref);

        cell.onclick = (e) => {
            if (e.target.closest('.stbs-mav-del')) return;
            pickImageFile(async (file) => {
                try {
                    const savedRef = await saveAvatarBlob(`mood_${norm}_${b.id}_${Date.now().toString(36)}`, file);
                    const t = ensureOv();
                    if (!t.moodAvatars) t.moodAvatars = {};
                    if (isIdbRef(t.moodAvatars[b.id])) await deleteAvatarBlob(t.moodAvatars[b.id]);
                    t.moodAvatars[b.id] = savedRef;
                    saveSettings(); onChanged();
                    notify(`已设置「${displayName} · ${b.name}」头像`, 'success');
                } catch (err) {
                    notify(`上传失败：${err.message}`, 'error');
                }
            });
        };
        const delBtn = cell.querySelector('.stbs-mav-del');
        if (delBtn) {
            delBtn.onclick = async (e) => {
                e.stopPropagation();
                const t = ensureOv();
                if (t.moodAvatars?.[b.id]) {
                    if (isIdbRef(t.moodAvatars[b.id])) await deleteAvatarBlob(t.moodAvatars[b.id]);
                    delete t.moodAvatars[b.id];
                }
                saveSettings(); onChanged();
            };
        }
        grid.appendChild(cell);
    });
}
