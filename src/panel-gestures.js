/**
 * ST-BubbleSkin · 面板窗口手势（桌面拖拽/五向缩放/记忆尺寸 + 手机三档吸附抽屉）
 */

import { getSettings, saveSettings } from './settings.js';
import { shouldIgnoreEscClose } from './utils.js';
import { FF_BREAKPOINTS, classifyWidth } from './form-factor.js';

const MIN_W = 360;
const MIN_H = 440;
const MOBILE_BP = FF_BREAKPOINTS.phone;

function clampDesktopRect(rect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const maxW = Math.max(MIN_W, vw - 16);
    const maxH = Math.max(MIN_H, vh - 16);
    const width = Math.max(MIN_W, Math.min(maxW, Math.round(rect.width)));
    const height = Math.max(MIN_H, Math.min(maxH, Math.round(rect.height)));
    const left = Math.max(8, Math.min(Math.max(8, vw - width - 8), Math.round(rect.left)));
    const top = Math.max(8, Math.min(Math.max(8, vh - height - 8), Math.round(rect.top)));
    return { left, top, width, height };
}

function defaultDesktopRect() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(980, vw - 36);
    const height = Math.min(740, Math.round(vh * 0.84));
    return clampDesktopRect({
        left: Math.round((vw - width) / 2),
        top: Math.round((vh - height) / 2),
        width,
        height,
    });
}

function applyDesktopRect(modal, rect) {
    if (window.innerWidth <= MOBILE_BP) return;
    const r = clampDesktopRect(rect);
    modal.style.left = `${r.left}px`;
    modal.style.top = `${r.top}px`;
    modal.style.width = `${r.width}px`;
    modal.style.height = `${r.height}px`;
}

/** P4c：旧面板按自身宽度切档（D27 版型轴 = 容器宽）：<760 手机 / 760–1079 平板 / ≥1080 桌面 */
function applyPanelTier(modal) {
    if (!modal) return 'desktop';
    const w = Math.round(modal.getBoundingClientRect().width || Number(modal.clientWidth) || 0) || window.innerWidth;
    const tier = classifyWidth(w);
    modal.dataset.panelTier = tier;
    modal.classList.toggle('is-panel-phone', tier === 'phone');
    modal.classList.toggle('is-panel-tablet', tier === 'tablet');
    modal.classList.toggle('is-panel-desktop', tier === 'desktop');
    return tier;
}

export function bindPanelGestures(overlay, modal, { onClose }) {
    const saved = getSettings().modalRect;
    if (window.innerWidth > MOBILE_BP) {
        applyDesktopRect(modal, saved || defaultDesktopRect());
    } else {
        modal.style.height = '88dvh';
    }
    applyPanelTier(modal);
    // 旧面板拖缩 / 视口变化时按 modal 自身宽度切档（ResizeObserver 优先）
    let panelRo = null;
    if (typeof ResizeObserver !== 'undefined') {
        panelRo = new ResizeObserver(() => { try { applyPanelTier(modal); } catch { /* ignore */ } });
        panelRo.observe(modal);
    }

    const head = modal.querySelector('.stbs-m-head');
    const grabber = modal.querySelector('.stbs-sheet-grabber');

    // 1) 桌面端：拖标题栏移动 + 双击标题栏复位居中
    if (head) {
        head.addEventListener('dblclick', (e) => {
            if (window.innerWidth <= MOBILE_BP || e.target.closest('button, input, select')) return;
            const def = defaultDesktopRect();
            applyDesktopRect(modal, def);
            getSettings().modalRect = null;
            saveSettings();
        });
        head.addEventListener('pointerdown', (e) => {
            if (window.innerWidth <= MOBILE_BP || e.button !== 0) return;
            if (e.target.closest('button, input, select')) return;
            e.preventDefault();
            const startX = e.clientX;
            const startY = e.clientY;
            const r0 = modal.getBoundingClientRect();
            modal.classList.add('stbs-is-moving');
            head.setPointerCapture(e.pointerId);

            const onMove = (ev) => {
                applyDesktopRect(modal, {
                    left: r0.left + (ev.clientX - startX),
                    top: r0.top + (ev.clientY - startY),
                    width: r0.width,
                    height: r0.height,
                });
            };
            const onUp = () => {
                modal.classList.remove('stbs-is-moving');
                try { head.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                head.removeEventListener('pointermove', onMove);
                head.removeEventListener('pointerup', onUp);
                head.removeEventListener('pointercancel', onUp);
                const fin = modal.getBoundingClientRect();
                getSettings().modalRect = clampDesktopRect(fin);
                saveSettings();
                applyPanelTier(modal);
            };
            head.addEventListener('pointermove', onMove);
            head.addEventListener('pointerup', onUp);
            head.addEventListener('pointercancel', onUp);
        });
    }

    // 2) 桌面端：五向缩放手柄（右 / 左 / 下 / 右下 / 左下）
    modal.querySelectorAll('.stbs-rz').forEach((handle) => {
        handle.addEventListener('pointerdown', (e) => {
            if (window.innerWidth <= MOBILE_BP || e.button !== 0) return;
            e.preventDefault();
            const dir = handle.dataset.dir || 'se';
            const startX = e.clientX;
            const startY = e.clientY;
            const r0 = modal.getBoundingClientRect();
            modal.classList.add('stbs-is-resizing');
            handle.setPointerCapture(e.pointerId);

            const onMove = (ev) => {
                const dx = ev.clientX - startX;
                const dy = ev.clientY - startY;
                let left = r0.left;
                let width = r0.width;
                let height = r0.height;
                if (dir.includes('e')) width = r0.width + dx;
                if (dir.includes('w')) {
                    const nextW = Math.max(MIN_W, r0.width - dx);
                    left = r0.right - nextW;
                    width = nextW;
                }
                if (dir.includes('s')) height = r0.height + dy;
                applyDesktopRect(modal, { left, top: r0.top, width, height });
            };
            const onUp = () => {
                modal.classList.remove('stbs-is-resizing');
                try { handle.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                handle.removeEventListener('pointermove', onMove);
                handle.removeEventListener('pointerup', onUp);
                handle.removeEventListener('pointercancel', onUp);
                const fin = modal.getBoundingClientRect();
                getSettings().modalRect = clampDesktopRect(fin);
                saveSettings();
                applyPanelTier(modal);
            };
            handle.addEventListener('pointermove', onMove);
            handle.addEventListener('pointerup', onUp);
            handle.addEventListener('pointercancel', onUp);
        });
    });

    // 3) 移动端：顶部抓手三档吸附（54dvh 半屏 / 92dvh 全高 / 下滑关闭）
    let sheetSnap = 'full';
    const setSheetSnap = (snap) => {
        sheetSnap = snap;
        modal.style.height = snap === 'half' ? '54dvh' : '92dvh';
    };
    if (grabber) {
        grabber.addEventListener('pointerdown', (e) => {
            if (window.innerWidth > MOBILE_BP) return;
            e.preventDefault();
            const startY = e.clientY;
            const startH = modal.getBoundingClientRect().height;
            const t0 = Date.now();
            let moved = false;
            modal.classList.add('stbs-sheet-dragging');
            grabber.setPointerCapture(e.pointerId);

            const onMove = (ev) => {
                const dy = ev.clientY - startY;
                if (Math.abs(dy) > 5) moved = true;
                const vh = window.innerHeight;
                const nextH = Math.max(120, Math.min(vh * 0.94, startH - dy));
                modal.style.height = `${Math.round(nextH)}px`;
            };
            const onUp = (ev) => {
                modal.classList.remove('stbs-sheet-dragging');
                try { grabber.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                grabber.removeEventListener('pointermove', onMove);
                grabber.removeEventListener('pointerup', onUp);
                grabber.removeEventListener('pointercancel', onUp);
                if (!moved) {
                    setSheetSnap(sheetSnap === 'half' ? 'full' : 'half');
                    return;
                }
                const dy = ev.clientY - startY;
                const vh = window.innerHeight;
                const ratio = modal.getBoundingClientRect().height / Math.max(1, vh);
                const fastDown = dy > 90 && (Date.now() - t0) < 260;
                if (ratio < 0.30 || (fastDown && sheetSnap === 'half')) {
                    onClose();
                } else if (ratio < 0.72) {
                    setSheetSnap('half');
                } else {
                    setSheetSnap('full');
                }
            };
            grabber.addEventListener('pointermove', onMove);
            grabber.addEventListener('pointerup', onUp);
            grabber.addEventListener('pointercancel', onUp);
        });
    }

    // 4) 窗口缩放夹逼 & Esc 关闭
    const onWinResize = () => {
        if (window.innerWidth > MOBILE_BP) {
            applyDesktopRect(modal, getSettings().modalRect || defaultDesktopRect());
        } else {
            modal.style.left = '';
            modal.style.top = '';
            modal.style.width = '';
            setSheetSnap(sheetSnap);
        }
        applyPanelTier(modal);
    };
    const onKeyDown = (e) => {
        if (shouldIgnoreEscClose(e, { isMainModal: true })) return;
        onClose();
    };
    window.addEventListener('resize', onWinResize);
    document.addEventListener('keydown', onKeyDown);

    return () => {
        try { panelRo?.disconnect(); } catch { /* ignore */ }
        window.removeEventListener('resize', onWinResize);
        document.removeEventListener('keydown', onKeyDown);
    };
}
