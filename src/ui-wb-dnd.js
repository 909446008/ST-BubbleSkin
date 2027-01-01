/**
 * ST-BubbleSkin · 拖图入槽（P3 桌面增强）
 * - 拖源：图库网格图片（attachDragSource）
 * - 落点：角色头像格（主头像 / 情绪槽）、套系槽位、套系封面（attachDropTarget）
 * - 只传头像引用（avatar-store ref），写回仍由各自槽位原函数负责
 */

export const DRAG_MIME = 'application/x-stbs-ref';

let draggingRef = '';

export function getDraggingRef() {
    return draggingRef;
}

export function setDraggingRef(ref) {
    draggingRef = ref || '';
}

/** 把元素标为拖源：拖起时把引用写入 dataTransfer + 模块级兜底（供合成事件测试） */
export function attachDragSource(el, getRef) {
    if (!el) return;
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
        let ref = '';
        try { ref = String(typeof getRef === 'function' ? getRef() : getRef || '') || ''; } catch { ref = ''; }
        if (!ref) { e.preventDefault(); return; }
        setDraggingRef(ref);
        try {
            e.dataTransfer?.setData(DRAG_MIME, ref);
            e.dataTransfer?.setData('text/plain', ref);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
        } catch { /* ignore */ }
        el.classList.add('is-dragging');
    });
    el.addEventListener('dragend', () => {
        setDraggingRef('');
        el.classList.remove('is-dragging');
    });
}

function readRefFromEvent(e) {
    let ref = '';
    try { ref = e.dataTransfer?.getData?.(DRAG_MIME) || ''; } catch { ref = ''; }
    if (!ref) ref = getDraggingRef();
    return String(ref || '');
}

/** 把元素标为落点：拖入时高亮，松手把引用交给 onDrop(ref, event) */
export function attachDropTarget(el, onDrop, { accept = null } = {}) {
    if (!el) return;
    let depth = 0;
    const hasRef = (e) => {
        const types = (() => { try { return Array.from(e.dataTransfer?.types || []); } catch { return []; } })();
        return types.includes(DRAG_MIME) || Boolean(getDraggingRef());
    };
    el.addEventListener('dragenter', (e) => {
        if (!hasRef(e)) return;
        e.preventDefault();
        depth += 1;
        el.classList.add('is-drop-ok');
    });
    el.addEventListener('dragover', (e) => {
        if (!hasRef(e)) return;
        e.preventDefault();
        try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; } catch { /* ignore */ }
        el.classList.add('is-drop-ok');
    });
    el.addEventListener('dragleave', () => {
        depth = Math.max(0, depth - 1);
        if (depth === 0) el.classList.remove('is-drop-ok');
    });
    el.addEventListener('drop', (e) => {
        const ref = readRefFromEvent(e);
        depth = 0;
        el.classList.remove('is-drop-ok');
        if (!ref) return;
        if (typeof accept === 'function' && !accept(ref)) return;
        e.preventDefault();
        e.stopPropagation();
        setDraggingRef('');
        try { onDrop?.(ref, e); } catch (err) { console.error('[stbs dnd] 落点处理异常', err); }
    });
}
