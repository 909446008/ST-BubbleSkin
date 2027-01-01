/**
 * ST-BubbleSkin · 图片右键菜单（P3 桌面增强）
 * - 图库图片：快速查看 / 设为主头像 / 设为心情槽 / 查看引用 / 在相簿中显示
 * - 角色头像格图片：快速查看 / 设为主头像 / 设为心情槽 / 查看引用 / 在相簿中显示
 * - 「设为主头像」「设为心情槽」走既有写回（图库走 applyRefToSlot；角色格走槽位原 setter）
 */

import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { getOverlayRoot } from './overlay-root.js';
import { getMoodBuckets } from './palettes.js';
import { openContextMenu } from './ui-wb-ctxmenu.js';
import { openQuickLook } from './ui-wb-quicklook.js';
import { applyRefToSlot, collectRefUsage, listAvatarTargets } from './avatar-ref-ops.js';

/** 引用关系小弹窗（查看引用） */
export function showRefUsageDialog(ref, { title = '引用关系' } = {}) {
    if (typeof document === 'undefined') return null;
    document.getElementById('stbs-ref-usage-dlg')?.remove();
    const usages = collectRefUsage(ref);
    const mask = document.createElement('div');
    mask.id = 'stbs-ref-usage-dlg';
    mask.className = 'stbs-ctx-dlg-mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-label', title);
    mask.innerHTML = `
        <div class="stbs-ctx-dlg">
            <div class="stbs-ctx-dlg-head">
                <b>${escapeHtml(title)} · ${usages.length} 处</b>
                <button type="button" class="stbs-ctx-dlg-close" aria-label="关闭">×</button>
            </div>
            <div class="stbs-ctx-dlg-body">
                ${usages.length
                    ? usages.map((u) => `<div class="stbs-ref-usage-row"><span>${escapeHtml(u.who)}</span><em>${escapeHtml(u.slot)}</em></div>`).join('')
                    : '<div class="stbs-muted" style="font-size:12px;">这张图片暂未被任何角色、套系或图标引用</div>'}
            </div>
        </div>
    `;
    (getOverlayRoot() || document.body).appendChild(mask);
    const close = () => {
        document.removeEventListener('keydown', onKey, true);
        mask.remove();
    };
    const onKey = (e) => {
        if (e.key !== 'Escape') return;
        if (shouldIgnoreEscClose(e)) return;
        e.preventDefault();
        e.stopPropagation();
        close();
    };
    document.addEventListener('keydown', onKey, true);
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    mask.querySelector('.stbs-ctx-dlg-close').onclick = close;
    return mask;
}

function bucketItems(ref, target, { notify, onChanged }) {
    return getMoodBuckets().map((b) => ({
        label: b.name,
        onClick: () => {
            const res = applyRefToSlot(ref, target, b.id);
            if (!res) { notify?.('未找到目标角色', 'error'); return; }
            notify?.(`已设为 ${res.label} · ${res.slot}`, 'success');
            try { onChanged?.(); } catch { /* ignore */ }
        },
    }));
}

function targetItems(ref, slotId, { notify, onChanged }) {
    return listAvatarTargets().map((t) => {
        if (slotId === '__mood__') {
            return { label: t.label, submenu: bucketItems(ref, t.value, { notify, onChanged }) };
        }
        return {
            label: t.label,
            onClick: () => {
                const res = applyRefToSlot(ref, t.value, slotId);
                if (!res) { notify?.('未找到目标角色', 'error'); return; }
                notify?.(`已设为 ${res.label} · ${res.slot}`, 'success');
                try { onChanged?.(); } catch { /* ignore */ }
            },
        };
    });
}

/**
 * 图库图片右键菜单。
 * @param {object} opts { x, y, ref, title, notify, onChanged, openAlbum }
 */
export function openGalleryImageMenu({ x = 0, y = 0, ref = '', title = '', notify, onChanged, openAlbum } = {}) {
    if (!ref) return null;
    const items = [
        { label: '快速查看', hint: '空格', onClick: () => openQuickLook({ kind: 'image', ref, title: title || '头像预览' }) },
        { sep: true },
        { label: '设为主头像', submenu: targetItems(ref, '__main__', { notify, onChanged }) },
        { label: '设为心情槽', submenu: targetItems(ref, '__mood__', { notify, onChanged }) },
        { sep: true },
        { label: '查看引用', onClick: () => showRefUsageDialog(ref, { title: title || '引用关系' }) },
        { label: '在相簿中显示', onClick: () => { try { openAlbum?.(ref); } catch { /* ignore */ } } },
    ];
    return openContextMenu({ x, y, title: title || '头像图片', items });
}

/**
 * 角色头像格图片右键菜单。
 * @param {object} opts { x, y, ref, slotId, setSlotRef, title, notify, openAlbum }
 */
export function openCharImageMenu({ x = 0, y = 0, ref = '', slotId = '__main__', setSlotRef, title = '', notify, openAlbum } = {}) {
    if (!ref || typeof setSlotRef !== 'function') return null;
    const buckets = getMoodBuckets();
    const items = [
        { label: '快速查看', hint: '空格', onClick: () => openQuickLook({ kind: 'image', ref, title: title || '头像预览' }) },
        { sep: true },
        {
            label: '设为主头像',
            disabled: slotId === '__main__',
            onClick: () => { try { setSlotRef('__main__', ref); notify?.('已设为主头像', 'success'); } catch { /* ignore */ } },
        },
        {
            label: '设为心情槽',
            submenu: buckets.map((b) => ({
                label: b.name,
                disabled: b.id === slotId,
                onClick: () => { try { setSlotRef(b.id, ref); notify?.(`已设为「${b.name}」`, 'success'); } catch { /* ignore */ } },
            })),
        },
        { sep: true },
        { label: '查看引用', onClick: () => showRefUsageDialog(ref, { title: title || '引用关系' }) },
        { label: '在相簿中显示', onClick: () => { try { openAlbum?.(ref); } catch { /* ignore */ } } },
    ];
    return openContextMenu({ x, y, title: title || '头像图片', items });
}
