/**
 * ST-BubbleSkin · 角色主头像 + 按情绪色系差分头像管理区（顶部并排单张/批量工坊入口）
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
import { openAvatarStudioModal } from './ui-avatar-studio.js';
import { openVisionExtractTool } from './ui-vision-extract.js';

const ICO_CLOUD_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2"/><path d="M12 12v9"/><path d="m8.5 15.5 3.5-3.5 3.5 3.5"/></svg>';

async function safeDeleteIfUnused(ref) {
    if (!isIdbRef(ref)) return;
    const locked = new Set(getSettings().lockedAvatarKeys || []);
    if (locked.has(idbRefToKey(ref))) return;
    const used = collectUsedAvatarRefs(getSettings());
    if (used.has(ref)) return;
    await deleteAvatarBlob(ref);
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

export function renderCharacterAvatarSection(container, {
    kind = 'character',
    profile = null,
    norm,
    displayName,
    genderText = '未知',
    ensureOv,
    onChanged,
    onOpenQueueTab = null,
    notify,
}) {
    const s = getSettings();
    const ov = profile || (norm === '__stbs_demo__' ? (s.demoProfile || {}) : (s.characterOverrides?.[norm] || {}));
    const buckets = getMoodBuckets();
    const moodMap = ov.moodAvatars || {};
    const mainRef = ov.avatarUrl || '';

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex; flex-direction:column; gap:8px; padding-top:4px;';
    wrap.innerHTML = `
        <div class="stbs-av-gen-bar">
            <button type="button" class="stbs-btn stbs-btn-sm stbs-av-open-single">单张生图</button>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-av-open-batch">批量情绪生图</button>
            <button type="button" class="stbs-btn stbs-btn-sm stbs-av-open-vision">识图填写</button>
        </div>
        <div class="stbs-row" style="gap:10px; align-items:center;">
            <div class="stbs-main-av-card" id="stbs-main-av-card" title="${mainRef ? '点击查看大图' : '点击设置主头像'}">
                <div class="stbs-mav-thumb"><span>主图</span></div>
                <button type="button" class="stbs-mav-up stbs-main-av-up" title="上传或更换主头像">${ICO_CLOUD_UP}</button>
                ${mainRef ? '<button type="button" class="stbs-mav-del stbs-av-clr-main" title="清除">×</button>' : ''}
            </div>
            <div style="display:flex; flex-direction:column; gap:5px; flex:1; min-width:0;">
                <span style="font-size:12px; font-weight:700;">主头像</span>
                <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-av-up-main">更换</button>
                </div>
            </div>
        </div>
        <div style="font-size:12px; font-weight:700; margin-top:2px;">情绪差分头像</div>
        <div class="stbs-mood-av-grid" id="stbs-mav-grid"></div>
    `;
    container.appendChild(wrap);
    if (mainRef) mountThumbImg(wrap.querySelector('#stbs-main-av-card .stbs-mav-thumb'), mainRef);

    const openStudio = (tab) => openAvatarStudioModal({
        initialTab: tab, kind, profile, norm, displayName, genderText, ensureOv, notify, onOpenQueueTab,
    });
    wrap.querySelector('.stbs-av-open-single').onclick = () => openStudio('single');
    wrap.querySelector('.stbs-av-open-batch').onclick = () => openStudio('batch');
    wrap.querySelector('.stbs-av-open-vision').onclick = () => openVisionExtractTool({
        norm, displayName, genderText, kind, ensureOv, notify,
        hostAppId: 'chars',
        onUseForBatch: () => openStudio('batch'),
        onUseForSingle: () => openStudio('single'),
    });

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
