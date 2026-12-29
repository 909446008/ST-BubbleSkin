/**
 * ST-BubbleSkin · 角色主头像 + 按情绪色系差分头像上传/管理区
 */

import { escapeHtml } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getMoodBuckets } from './palettes.js';
import { resolveAssetOrAvatarUrl } from './aliases.js';
import {
    saveAvatarBlob, deleteAvatarBlob, isIdbRef, idbRefToKey,
    resolveIdbAvatarUrl, collectUsedAvatarRefs,
} from './avatar-store.js';
import { openAvatarLightbox, openAvatarLibraryDialog, openAvatarSourceDialog } from './ui-avatar-lightbox.js';
import { getImageProfiles } from './image-profiles.js';
import { buildAvatarPromptWithAI, generateAvatarImage } from './image-gen.js';

const ICO_CLOUD_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2"/><path d="M12 12v9"/><path d="m8.5 15.5 3.5-3.5 3.5 3.5"/></svg>';

async function safeDeleteIfUnused(ref) {
    if (!isIdbRef(ref)) return;
    const locked = new Set(getSettings().lockedAvatarKeys || []);
    if (locked.has(idbRefToKey(ref))) return;
    const used = collectUsedAvatarRefs(getSettings());
    if (used.has(ref)) return;
    await deleteAvatarBlob(ref);
}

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
        apply(resolveAssetOrAvatarUrl(ref));
    }
}

export function renderCharacterAvatarSection(container, { norm, displayName, ensureOv, onChanged, notify }) {
    const s = getSettings();
    const ov = norm === '__stbs_demo__' ? (s.demoProfile || {}) : (s.characterOverrides?.[norm] || {});
    const buckets = getMoodBuckets();
    const moodMap = ov.moodAvatars || {};
    const mainRef = ov.avatarUrl || '';

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex; flex-direction:column; gap:8px; padding-top:6px; border-top:1px solid var(--stbs-ui-border-soft);';
    wrap.innerHTML = `
        <div class="stbs-row" style="gap:10px; align-items:center;">
            <div class="stbs-main-av-card" id="stbs-main-av-card" title="${mainRef ? '点击查看大图' : '点击设置主头像'}">
                <div class="stbs-mav-thumb"><span>主图</span></div>
                <button type="button" class="stbs-mav-up stbs-main-av-up" title="上传或更换主头像">${ICO_CLOUD_UP}</button>
                ${mainRef ? '<button type="button" class="stbs-mav-del stbs-av-clr-main" title="清除">×</button>' : ''}
            </div>
            <div style="display:flex; flex-direction:column; gap:5px; flex:1; min-width:0;">
                <span style="font-size:12px; font-weight:700;">主头像</span>
                <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-av-gen-open">单张生图</button>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-av-up-main">更换</button>
                </div>
            </div>
        </div>
        <div class="stbs-av-gen-slot"></div>
        <div style="font-size:12px; font-weight:700; margin-top:2px;">情绪差分头像</div>
        <div class="stbs-mood-av-grid" id="stbs-mav-grid"></div>
    `;
    container.appendChild(wrap);
    if (mainRef) mountThumbImg(wrap.querySelector('#stbs-main-av-card .stbs-mav-thumb'), mainRef);

    const genSlot = wrap.querySelector('.stbs-av-gen-slot');
    wrap.querySelector('.stbs-av-gen-open').onclick = () => {
        if (genSlot.innerHTML) { genSlot.innerHTML = ''; return; }
        const imgProfiles = getImageProfiles();
        const defId = getSettings().imageDefaultProfileId || imgProfiles[0]?.id || '';
        const autoRead = getSettings().imageAutoReadContext !== false;
        genSlot.innerHTML = `
            <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:7px;">
                <div class="stbs-grid-2">
                    <select class="stbs-select stbs-ag-eng">
                        ${imgProfiles.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === defId ? 'selected' : ''}>引擎：${escapeHtml(p.name)}</option>`).join('')}
                    </select>
                    <select class="stbs-select stbs-ag-target">
                        <option value="__main__">存为：整体主头像</option>
                        ${buckets.map((b) => `<option value="${escapeHtml(b.id)}">存为：${escapeHtml(b.name)} 头像</option>`).join('')}
                    </select>
                </div>
                <label class="stbs-switch" style="font-size:12px;">
                    <input type="checkbox" class="stbs-ag-auto" ${autoRead ? 'checked' : ''} /> 自动读取角色卡与对话描写
                </label>
                <textarea class="stbs-textarea stbs-ag-info" style="min-height:48px;" placeholder="可粘贴角色外貌资料供 AI 参考（选填）"></textarea>
                <textarea class="stbs-textarea stbs-ag-prompt" style="min-height:56px;" placeholder="生图提示词（可直接手写，或点下方「AI 写词」）"></textarea>
                <div class="stbs-row">
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-ag-write">AI 写词</button>
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-ag-run">生成头像</button>
                    </div>
                    <span class="stbs-muted stbs-ag-status"></span>
                </div>
            </div>
        `;
        const stEl = genSlot.querySelector('.stbs-ag-status');
        const pTa = genSlot.querySelector('.stbs-ag-prompt');
        const getTargetMoodName = () => {
            const tv = genSlot.querySelector('.stbs-ag-target').value;
            if (tv === '__main__') return '平静自然';
            return buckets.find((b) => b.id === tv)?.name || '平静自然';
        };
        genSlot.querySelector('.stbs-ag-write').onclick = async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true; stEl.textContent = '写词中…';
            try {
                const txt = await buildAvatarPromptWithAI({
                    norm,
                    displayName,
                    moodName: getTargetMoodName(),
                    profileId: genSlot.querySelector('.stbs-ag-eng').value,
                    customInfo: genSlot.querySelector('.stbs-ag-info').value,
                    autoReadContext: genSlot.querySelector('.stbs-ag-auto').checked,
                });
                pTa.value = txt;
                stEl.textContent = '已生成提示词';
            } catch (err) {
                stEl.textContent = `失败：${err.message}`;
            } finally {
                btn.disabled = false;
            }
        };
        genSlot.querySelector('.stbs-ag-run').onclick = async (e) => {
            const btn = e.currentTarget;
            const pid = genSlot.querySelector('.stbs-ag-eng').value;
            const targetVal = genSlot.querySelector('.stbs-ag-target').value;
            btn.disabled = true;
            try {
                let promptText = pTa.value.trim();
                if (!promptText) {
                    stEl.textContent = 'AI 编写提示词…';
                    promptText = await buildAvatarPromptWithAI({
                        norm,
                        displayName,
                        moodName: getTargetMoodName(),
                        profileId: pid,
                        customInfo: genSlot.querySelector('.stbs-ag-info').value,
                        autoReadContext: genSlot.querySelector('.stbs-ag-auto').checked,
                    });
                    pTa.value = promptText;
                }
                const blob = await generateAvatarImage({
                    profileId: pid,
                    prompt: promptText,
                    onProgress: (m) => { stEl.textContent = m; },
                });
                const key = targetVal === '__main__' ? `main_${norm}_${Date.now().toString(36)}` : `mood_${norm}_${targetVal}_${Date.now().toString(36)}`;
                const ref = await saveAvatarBlob(key, blob);
                const t = ensureOv();
                let oldRef = '';
                if (targetVal === '__main__') {
                    oldRef = t.avatarUrl || '';
                    t.avatarUrl = ref;
                } else {
                    if (!t.moodAvatars) t.moodAvatars = {};
                    oldRef = t.moodAvatars[targetVal] || '';
                    t.moodAvatars[targetVal] = ref;
                }
                saveSettings();
                await safeDeleteIfUnused(oldRef);
                onChanged();
                notify(`已生成「${displayName}」头像`, 'success');
            } catch (err) {
                stEl.textContent = `失败：${err.message}`;
                notify(err.message, 'error');
            } finally {
                btn.disabled = false;
            }
        };
    };

    const setMainRef = async (nextRef) => {
        const t = ensureOv();
        const oldRef = t.avatarUrl || '';
        t.avatarUrl = nextRef;
        saveSettings();
        await safeDeleteIfUnused(oldRef);
        onChanged();
    };
    const openMainPicker = () => openAvatarSourceDialog({
        title: `主头像 · ${displayName}`,
        currentUrl: mainRef,
        onFile: async (file) => {
            try { await setMainRef(await saveAvatarBlob(`main_${norm}_${Date.now().toString(36)}`, file)); }
            catch (err) { notify(`上传失败：${err.message}`, 'error'); }
        },
        onUrl: (u) => setMainRef(u),
        onLibrary: () => openAvatarLibraryDialog({ notify, onPick: (picked) => setMainRef(picked) }),
    });

    wrap.querySelector('.stbs-av-up-main').onclick = openMainPicker;
    wrap.querySelector('.stbs-main-av-up').onclick = (e) => { e.stopPropagation(); openMainPicker(); };
    wrap.querySelector('#stbs-main-av-card').onclick = (e) => {
        if (e.target.closest('button')) return;
        if (mainRef) openAvatarLightbox({ ref: mainRef, title: displayName, notify });
        else openMainPicker();
    };
    const clrMain = wrap.querySelector('.stbs-av-clr-main');
    if (clrMain) {
        clrMain.onclick = async (e) => {
            e.stopPropagation();
            const t = ensureOv();
            const oldRef = t.avatarUrl || '';
            delete t.avatarUrl;
            saveSettings();
            await safeDeleteIfUnused(oldRef);
            onChanged();
        };
    }

    const grid = wrap.querySelector('#stbs-mav-grid');
    buckets.forEach((b) => {
        const ref = moodMap[b.id] || '';
        const cell = document.createElement('div');
        cell.className = `stbs-mav-cell ${ref ? 'has-custom' : ''}`;
        cell.title = ref ? '点击查看大图' : '点击设置头像';
        cell.innerHTML = `
            <button type="button" class="stbs-mav-up" title="上传或更换头像">${ICO_CLOUD_UP}</button>
            <div class="stbs-mav-thumb"><span>${escapeHtml(b.name.slice(0, 2))}</span></div>
            <span class="stbs-mav-label">${escapeHtml(b.name)}</span>
            ${ref ? '<button type="button" class="stbs-mav-del" title="清除">×</button>' : ''}
        `;
        if (ref) mountThumbImg(cell.querySelector('.stbs-mav-thumb'), ref);

        const setMoodRef = async (nextRef) => {
            const t = ensureOv();
            if (!t.moodAvatars) t.moodAvatars = {};
            const oldRef = t.moodAvatars[b.id] || '';
            t.moodAvatars[b.id] = nextRef;
            saveSettings();
            await safeDeleteIfUnused(oldRef);
            onChanged();
        };
        const openMoodPicker = () => openAvatarSourceDialog({
            title: `${displayName} · ${b.name}`,
            currentUrl: ref,
            onFile: async (file) => {
                try { await setMoodRef(await saveAvatarBlob(`mood_${norm}_${b.id}_${Date.now().toString(36)}`, file)); }
                catch (err) { notify(`上传失败：${err.message}`, 'error'); }
            },
            onUrl: (u) => setMoodRef(u),
            onLibrary: () => openAvatarLibraryDialog({ notify, onPick: (picked) => setMoodRef(picked) }),
        });

        cell.querySelector('.stbs-mav-up').onclick = (e) => { e.stopPropagation(); openMoodPicker(); };
        cell.onclick = (e) => {
            if (e.target.closest('button')) return;
            if (ref) openAvatarLightbox({ ref, title: `${displayName} · ${b.name}`, notify });
            else openMoodPicker();
        };
        const delBtn = cell.querySelector('.stbs-mav-del');
        if (delBtn) {
            delBtn.onclick = async (e) => {
                e.stopPropagation();
                const t = ensureOv();
                const oldRef = t.moodAvatars?.[b.id] || '';
                if (t.moodAvatars?.[b.id]) delete t.moodAvatars[b.id];
                saveSettings();
                await safeDeleteIfUnused(oldRef);
                onChanged();
            };
        }
        grid.appendChild(cell);
    });
}
