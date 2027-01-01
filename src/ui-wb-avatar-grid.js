/**
 * ST-BubbleSkin · 工作台角色头像紧凑网格（P2a 视觉返工，D23）
 * - 业务与写回全部复用旧头像区同一批函数（保存/删除/弹层/生图入口）
 * - 视图重写：主头像 + 情绪差分头像共用一屏 1:1 方格
 * - 常态只留图与名字（名字叠底部渐层），更换/移除为悬停浮层，空槽只显示「+」
 * - 旧 renderCharacterAvatarSection 继续留给旧面板与头像工位，不动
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
import { openAvatarStudioModal, openAvatarStudioTool } from './ui-avatar-studio.js';
import { openVisionExtractTool } from './ui-vision-extract.js';
import { attachDropTarget } from './ui-wb-dnd.js';
import { openCharImageMenu } from './ui-wb-image-actions.js';
import { slotLabel } from './avatar-ref-ops.js';

const ICO_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M5 20h14"/></svg>';
const ICO_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';

async function safeDeleteIfUnused(ref) {
    if (!isIdbRef(ref)) return;
    const locked = new Set(getSettings().lockedAvatarKeys || []);
    if (locked.has(idbRefToKey(ref))) return;
    const used = collectUsedAvatarRefs(getSettings());
    if (used.has(ref)) return;
    await deleteAvatarBlob(ref);
}

function applyThumb(boxEl, ref) {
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

export function renderWbAvatarGrid(container, {
    kind = 'character',
    profile = null,
    norm,
    displayName,
    genderText = '未知',
    ensureOv,
    onChanged,
    onOpenQueueTab = null,
    notify,
    openAlbum = null,
}) {
    const s = getSettings();
    const ov = profile || (norm === '__stbs_demo__' ? (s.demoProfile || {}) : (s.characterOverrides?.[norm] || {}));
    const buckets = getMoodBuckets();
    const moodMap = ov.moodAvatars || {};
    const mainRef = ov.avatarUrl || '';

    const wrap = document.createElement('div');
    wrap.className = 'wbav';
    wrap.innerHTML = `
        <div class="wbav-tools">
            <span class="wbav-tools-t">主头像 + 情绪差分</span>
            <span class="wbav-tools-acts">
                <button type="button" class="wbav-tool" data-tool="single" title="打开生图工作台 · 单张">单张生图</button>
                <button type="button" class="wbav-tool" data-tool="batch" title="打开生图工作台 · 批量情绪">批量生图</button>
                <button type="button" class="wbav-tool" data-tool="vision" title="上传或粘贴图片识别外貌与画风">识图填写</button>
            </span>
        </div>
        <div class="wbav-grid" id="wbav-grid"></div>
    `;
    container.appendChild(wrap);

    const openStudio = (tab) => {
        const inWb = typeof document !== 'undefined' && document.getElementById('stbs-workbench-root');
        return (inWb ? openAvatarStudioTool : openAvatarStudioModal)({
            initialTab: tab, kind, profile, norm, displayName, genderText, ensureOv, notify, onOpenQueueTab,
        });
    };
    wrap.querySelector('[data-tool="single"]').onclick = () => openStudio('single');
    wrap.querySelector('[data-tool="batch"]').onclick = () => openStudio('batch');
    wrap.querySelector('[data-tool="vision"]').onclick = () => openVisionExtractTool({
        norm, displayName, genderText, kind, ensureOv, notify,
        hostAppId: 'chars',
        onApplied: () => onChanged?.(),
        onChanged: () => onChanged?.(),
        onUseForBatch: () => openStudio('batch'),
        onUseForSingle: () => openStudio('single'),
    });

    const grid = wrap.querySelector('#wbav-grid');

    // 统一槽位写回（拖图入槽 / 右键「设为主头像 / 设为心情槽」共用）
    const setSlotRef = async (slotId, nextRef) => {
        const t = ensureOv();
        if (!nextRef) return;
        let oldRef = '';
        if (slotId === '__main__') {
            oldRef = t.avatarUrl || '';
            t.avatarUrl = nextRef;
        } else {
            if (!t.moodAvatars || typeof t.moodAvatars !== 'object') t.moodAvatars = {};
            oldRef = t.moodAvatars[slotId] || '';
            t.moodAvatars[slotId] = nextRef;
        }
        saveSettings();
        await safeDeleteIfUnused(oldRef);
        onChanged();
    };

    // ---------- 主头像格 ----------
    {
        const cell = document.createElement('div');
        cell.className = `wbav-cell wbav-main ${mainRef ? 'has-img' : 'is-empty'}`;
        cell.dataset.cell = 'main';
        cell.title = mainRef ? `主头像 · ${displayName}（点击查看大图）` : '主头像 · 点击设置';
        cell.innerHTML = `
            <div class="wbav-thumb"><span class="wbav-ph">${mainRef ? '' : '+'}</span></div>
            <span class="wbav-name">主头像</span>
            <div class="wbav-acts">
                <button type="button" class="wbav-act" data-a="up" title="更换头像" aria-label="更换头像">${ICO_UP}</button>
                ${mainRef ? `<button type="button" class="wbav-act" data-a="del" title="移除主头像" aria-label="移除主头像">${ICO_X}</button>` : ''}
            </div>
        `;
        if (mainRef) {
            applyThumb(cell.querySelector('.wbav-thumb'), mainRef);
            cell.dataset.ql = 'image';
            cell.dataset.qlRef = mainRef;
            cell.dataset.qlTitle = `${displayName} · 主头像`;
            cell.tabIndex = 0;
        }
        grid.appendChild(cell);
        attachDropTarget(cell, async (ref) => {
            await setSlotRef('__main__', ref);
            notify?.(`已拖入替换：${displayName} · 主头像`, 'success');
        });
        cell.oncontextmenu = (e) => {
            if (!mainRef) return;
            e.preventDefault();
            e.stopPropagation();
            openCharImageMenu({ x: e.clientX, y: e.clientY, ref: mainRef, slotId: '__main__', setSlotRef, title: `${displayName} · 主头像`, notify, openAlbum: () => openAlbum?.(displayName) });
        };

        const setMainRef = async (nextRef) => {
            const t = ensureOv();
            const oldRef = t.avatarUrl || '';
            t.avatarUrl = nextRef;
            saveSettings();
            await safeDeleteIfUnused(oldRef);
            onChanged();
        };
        const openMainPicker = (anchor) => openAvatarSourceDialog({
            anchor,
            title: `主头像 · ${displayName}`,
            currentUrl: mainRef,
            onFile: async (file) => {
                try { await setMainRef(await saveAvatarBlob(`main_${norm}_${Date.now().toString(36)}`, file)); }
                catch (err) { notify(`上传失败：${err.message}`, 'error'); }
            },
            onUrl: (u) => setMainRef(u),
            onLibrary: () => openAvatarLibraryDialog({ notify, onPick: (picked) => setMainRef(picked) }),
        });
        cell.querySelector('[data-a="up"]').onclick = (e) => { e.stopPropagation(); openMainPicker(e.currentTarget); };
        cell.onclick = (e) => {
            if (e.target.closest('button')) return;
            if (mainRef) openAvatarLightbox({ ref: mainRef, title: displayName, notify });
            else openMainPicker(cell);
        };
        const del = cell.querySelector('[data-a="del"]');
        if (del) {
            del.onclick = async (e) => {
                e.stopPropagation();
                const t = ensureOv();
                const oldRef = t.avatarUrl || '';
                delete t.avatarUrl;
                saveSettings();
                await safeDeleteIfUnused(oldRef);
                onChanged();
            };
        }
    }

    // ---------- 情绪差分格 ----------
    buckets.forEach((b) => {
        const ref = moodMap[b.id] || '';
        const cell = document.createElement('div');
        cell.className = `wbav-cell ${ref ? 'has-img' : 'is-empty'}`;
        cell.dataset.cell = b.id;
        cell.title = ref ? `${b.name}（点击查看大图）` : `${b.name} · 点击设置头像`;
        cell.innerHTML = `
            <div class="wbav-thumb"><span class="wbav-ph">${ref ? '' : '+'}</span></div>
            <span class="wbav-name">${escapeHtml(b.name)}</span>
            <div class="wbav-acts">
                <button type="button" class="wbav-act" data-a="up" title="更换头像" aria-label="更换头像">${ICO_UP}</button>
                ${ref ? `<button type="button" class="wbav-act" data-a="del" title="移除头像" aria-label="移除头像">${ICO_X}</button>` : ''}
            </div>
        `;
        if (ref) {
            applyThumb(cell.querySelector('.wbav-thumb'), ref);
            cell.dataset.ql = 'image';
            cell.dataset.qlRef = ref;
            cell.dataset.qlTitle = `${displayName} · ${b.name}`;
            cell.tabIndex = 0;
        }
        grid.appendChild(cell);
        attachDropTarget(cell, async (dref) => {
            await setSlotRef(b.id, dref);
            notify?.(`已拖入替换：${displayName} · ${slotLabel(b.id)}`, 'success');
        });
        cell.oncontextmenu = (e) => {
            if (!ref) return;
            e.preventDefault();
            e.stopPropagation();
            openCharImageMenu({ x: e.clientX, y: e.clientY, ref, slotId: b.id, setSlotRef, title: `${displayName} · ${b.name}`, notify, openAlbum: () => openAlbum?.(displayName) });
        };

        const setMoodRef = async (nextRef) => {
            const t = ensureOv();
            if (!t.moodAvatars) t.moodAvatars = {};
            const oldRef = t.moodAvatars[b.id] || '';
            t.moodAvatars[b.id] = nextRef;
            saveSettings();
            await safeDeleteIfUnused(oldRef);
            onChanged();
        };
        const openMoodPicker = (anchor) => openAvatarSourceDialog({
            anchor,
            title: `${displayName} · ${b.name}`,
            currentUrl: ref,
            onFile: async (file) => {
                try { await setMoodRef(await saveAvatarBlob(`mood_${norm}_${b.id}_${Date.now().toString(36)}`, file)); }
                catch (err) { notify(`上传失败：${err.message}`, 'error'); }
            },
            onUrl: (u) => setMoodRef(u),
            onLibrary: () => openAvatarLibraryDialog({ notify, onPick: (picked) => setMoodRef(picked) }),
        });
        cell.querySelector('[data-a="up"]').onclick = (e) => { e.stopPropagation(); openMoodPicker(e.currentTarget); };
        cell.onclick = (e) => {
            if (e.target.closest('button')) return;
            if (ref) openAvatarLightbox({ ref, title: `${displayName} · ${b.name}`, notify });
            else openMoodPicker(cell);
        };
        const del = cell.querySelector('[data-a="del"]');
        if (del) {
            del.onclick = async (e) => {
                e.stopPropagation();
                const t = ensureOv();
                const oldRef = t.moodAvatars?.[b.id] || '';
                if (t.moodAvatars?.[b.id]) delete t.moodAvatars[b.id];
                saveSettings();
                await safeDeleteIfUnused(oldRef);
                onChanged();
            };
        }
    });
}
