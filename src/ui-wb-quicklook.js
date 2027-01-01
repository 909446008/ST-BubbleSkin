/**
 * ST-BubbleSkin · Quick Look 大图浮层（P3 桌面增强，D12）
 * - 触发：焦点在带 data-ql 的图片 / 卡片元素上按空格；或点元素内自带的「眼睛」按钮（[data-ql-eye]）
 * - 内容：data-ql="image" + data-ql-ref（头像引用或 URL）→ 大图；data-ql="card" → 放大克隆预览
 * - 不切窗口、不改选择、不写配置；空格 / Esc / 点遮罩 / 关闭按钮均可关闭，键盘事件不穿透到工作台
 */

import { escapeHtml } from './utils.js';
import { getOverlayRoot } from './overlay-root.js';
import { isIdbRef, resolveIdbAvatarUrl } from './avatar-store.js';
import { resolveAssetOrAvatarUrl } from './aliases.js';

export const QL_EYE_HTML = '<span class="stbs-ql-eye" data-ql-eye role="button" tabindex="0" title="快速查看（空格）" aria-label="快速查看"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/></svg></span>';

let current = null;
let installed = false;

function resolveRefUrl(ref) {
    return new Promise((resolve) => {
        if (!ref) return resolve('');
        if (isIdbRef(ref)) {
            const cached = resolveIdbAvatarUrl(ref, (u) => resolve(u || ''));
            if (cached) return resolve(cached);
            setTimeout(() => resolve(''), 1200);
            return;
        }
        try { resolve(resolveAssetOrAvatarUrl(ref)); } catch { resolve(''); }
    });
}

export function closeQuickLook() {
    if (!current) return false;
    try { current.el?.remove(); } catch { /* ignore */ }
    current = null;
    return true;
}

export function isQuickLookOpen() {
    return Boolean(current);
}

/**
 * 打开 Quick Look 浮层。
 * @param {object} opts { kind: 'image'|'card', ref, title, sourceEl }
 */
export async function openQuickLook({ kind = 'image', ref = '', title = '', sourceEl = null } = {}) {
    if (typeof document === 'undefined') return null;
    closeQuickLook();
    const mask = document.createElement('div');
    mask.id = 'stbs-quicklook';
    mask.className = 'stbs-ql-mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-label', '快速查看');
    mask.innerHTML = `
        <div class="stbs-ql-card">
            <div class="stbs-ql-head">
                <b class="stbs-ql-title">${escapeHtml(title || '快速查看')}</b>
                <span class="stbs-ql-hint">空格 / Esc 关闭</span>
                <button type="button" class="stbs-ql-close" aria-label="关闭">×</button>
            </div>
            <div class="stbs-ql-body"></div>
        </div>
    `;
    const body = mask.querySelector('.stbs-ql-body');
    current = { el: mask, kind };
    mask.addEventListener('click', (e) => { if (e.target === mask) closeQuickLook(); });
    mask.querySelector('.stbs-ql-close').onclick = closeQuickLook;
    (getOverlayRoot() || document.body).appendChild(mask);

    if (kind === 'card' && sourceEl) {
        const w = Math.max(120, Math.round(sourceEl.offsetWidth || 320));
        const h = Math.max(48, Math.round(sourceEl.offsetHeight || 120));
        const scale = Math.max(1.2, Math.min(3.2, Math.max(380, w * 2.1) / w));
        const stage = document.createElement('div');
        stage.className = 'stbs-ql-cardstage';
        stage.style.width = `${Math.round(w * scale)}px`;
        stage.style.height = `${Math.round(h * scale)}px`;
        const clone = sourceEl.cloneNode(true);
        clone.removeAttribute('id');
        clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
        clone.querySelectorAll('[data-ql-eye], button').forEach((n) => n.remove());
        clone.classList.add('stbs-ql-clone');
        clone.style.position = 'absolute';
        clone.style.left = '0';
        clone.style.top = '0';
        clone.style.width = `${w}px`;
        clone.style.height = `${h}px`;
        clone.style.margin = '0';
        clone.style.pointerEvents = 'none';
        clone.style.transform = `scale(${scale})`;
        clone.style.transformOrigin = 'top left';
        stage.appendChild(clone);
        body.appendChild(stage);
        return mask;
    }

    const img = document.createElement('img');
    img.className = 'stbs-ql-img';
    img.alt = title || '预览';
    body.innerHTML = '<div class="stbs-ql-loading">读取大图…</div>';
    const url = await resolveRefUrl(ref);
    if (!current || current.el !== mask) return mask;
    body.innerHTML = '';
    if (!url) {
        body.innerHTML = '<div class="stbs-ql-loading">无法读取这张图片</div>';
        return mask;
    }
    img.src = url;
    body.appendChild(img);
    return mask;
}

/** 按元素上的 data-ql 约定打开（供空格 / 眼睛按钮 / 右键菜单共用） */
export function openQuickLookForElement(el) {
    if (!el) return null;
    const kind = el.dataset?.ql || 'image';
    const title = el.dataset?.qlTitle || el.getAttribute?.('aria-label') || '';
    if (kind === 'card') return openQuickLook({ kind: 'card', title, sourceEl: el });
    return openQuickLook({ kind: 'image', ref: el.dataset?.qlRef || '', title });
}

function onKeyDown(e) {
    if (current) {
        if (e.key === 'Escape' || e.key === ' ' || e.key === 'Spacebar') {
            e.preventDefault();
            e.stopPropagation();
            closeQuickLook();
        }
        return;
    }
    if (e.key !== ' ' && e.key !== 'Spacebar') return;
    if (e.defaultPrevented) return;
    const ae = document.activeElement;
    if (!ae || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '') || ae.isContentEditable) return;
    const t = ae.closest?.('[data-ql]');
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    openQuickLookForElement(t);
}

function onClickCapture(e) {
    const eye = e.target?.closest?.('[data-ql-eye]');
    if (!eye) return;
    const host = eye.closest('[data-ql]');
    if (!host) return;
    e.preventDefault();
    e.stopPropagation();
    openQuickLookForElement(host);
}

export function installQuickLook() {
    if (installed || typeof document === 'undefined') return;
    installed = true;
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('click', onClickCapture, true);
}
