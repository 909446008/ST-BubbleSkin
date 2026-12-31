/**
 * ST-BubbleSkin · 悬浮入口（桌面半藏贴边 / 手机避让系统边缘返回热区 + 液位水波生图进度 + 完成绿点）
 */

import { getSettings, saveSettings } from './settings.js';
import { FF_BREAKPOINTS, isCoarsePointer, readSharedFormFactor } from './form-factor.js';

let fabPeekTimer = null;
let fabDoneTimer = null;
let fabBusy = false;

export function isMobileTouchViewport() {
    if (typeof window === 'undefined') return false;
    const shared = readSharedFormFactor();
    const phone = shared ? shared.breakpoints.phone : FF_BREAKPOINTS.phone;
    const coarse = shared ? shared.isCoarsePointer() : isCoarsePointer();
    return window.innerWidth <= phone || Boolean(coarse);
}

export function applyFabPosition(fab) {
    if (!fab) return;
    const pos = getSettings().fabPos || { side: 'right', topPercent: 68 };
    const isMob = isMobileTouchViewport();
    const minTop = isMob ? 64 : 56;
    const maxTop = window.innerHeight - (isMob ? 96 : 60);
    let topPx = Math.max(minTop, Math.min(maxTop, (window.innerHeight * (pos.topPercent || 68)) / 100));
    // 与 LifeLink 悬浮球同侧自动避让，避免窄屏叠球吃点击
    const peer = document.getElementById('ll-fab');
    if (peer && peer.style.display !== 'none') {
        const peerLeft = peer.classList.contains('ll-fab-side-left');
        const selfLeft = pos.side === 'left';
        if (peerLeft === selfLeft) {
            const peerTop = parseFloat(peer.style.top) || peer.getBoundingClientRect().top || 0;
            if (peerTop > 0 && Math.abs(topPx - peerTop) < 54) {
                topPx = (peerTop + 56 <= maxTop) ? (peerTop + 56) : Math.max(minTop, peerTop - 56);
            }
        }
    }
    fab.style.top = `${Math.round(topPx)}px`;
    fab.classList.toggle('stbs-fab-mobile', isMob);
    fab.classList.toggle('stbs-fab-side-left', pos.side === 'left');
    fab.classList.toggle('stbs-fab-side-right', pos.side !== 'left');
    // 手机端左右留出 16px 安全边距，避开安卓全面屏 0~14px 边缘侧滑返回手势热区
    const edgeGap = isMob ? 16 : 10;
    if (pos.side === 'left') {
        fab.style.left = `${edgeGap}px`;
        fab.style.right = 'auto';
    } else {
        fab.style.right = `${edgeGap}px`;
        fab.style.left = 'auto';
    }
    if (isMob) fab.classList.remove('stbs-fab-peek');
}

export function scheduleFabIdle(fab, delay = 1500) {
    if (!fab) return;
    if (fabPeekTimer) clearTimeout(fabPeekTimer);
    fab.classList.remove('stbs-fab-peek', 'stbs-fab-mob-idle');
    if (fabBusy) return;
    fabPeekTimer = setTimeout(() => {
        if (fab.classList.contains('stbs-fab-dragging') || fabBusy) return;
        if (isMobileTouchViewport()) fab.classList.add('stbs-fab-mob-idle');
        else fab.classList.add('stbs-fab-peek');
    }, delay);
}

export function clearFabDoneDot() {
    if (fabDoneTimer) { clearTimeout(fabDoneTimer); fabDoneTimer = null; }
    const dot = document.querySelector('#stbs-fab .stbs-fab-dot');
    if (dot) dot.classList.remove('is-ok', 'is-warn');
}

export function flashFabDoneDot(hasError = false) {
    const dot = document.querySelector('#stbs-fab .stbs-fab-dot');
    if (!dot) return;
    clearFabDoneDot();
    dot.classList.add(hasError ? 'is-warn' : 'is-ok');
    fabDoneTimer = setTimeout(() => clearFabDoneDot(), 6000);
}

export function updateFabQueueVisual(snap) {
    const fab = document.getElementById('stbs-fab');
    if (!fab) return;
    const busy = snap.activeCount > 0;
    fabBusy = busy;
    fab.classList.toggle('stbs-fab-busy', busy);
    const liq = fab.querySelector('.stbs-fab-liquid');
    const cnt = fab.querySelector('.stbs-fab-count');
    if (busy) {
        fab.classList.remove('stbs-fab-peek', 'stbs-fab-mob-idle');
        clearFabDoneDot();
        if (liq) liq.style.setProperty('--stbs-fill', `${snap.fillPercent}%`);
        if (cnt) cnt.textContent = `${Math.min(snap.batchDone + 1, snap.batchTotal)}/${snap.batchTotal}`;
        fab.title = `BubbleSkin · 头像生成中 ${snap.batchDone}/${snap.batchTotal}`;
    } else {
        if (liq) liq.style.setProperty('--stbs-fill', '0%');
        if (cnt) cnt.textContent = '';
        const s = getSettings();
        fab.title = s.enabled ? 'BubbleSkin 设置' : 'BubbleSkin 已停用';
        scheduleFabIdle(fab, 1800);
    }
}

export function mountFab({ onOpenSettings, onOpenQueue, onSyncVisibility }) {
    if (document.getElementById('stbs-fab')) return;
    const fab = document.createElement('button');
    fab.id = 'stbs-fab';
    fab.type = 'button';
    fab.title = 'BubbleSkin 设置';
    fab.innerHTML = `
        <span class="stbs-fab-liquid" style="--stbs-fill:0%;"><i class="stbs-fab-wave"></i><i class="stbs-fab-wave stbs-fab-wave-b"></i></span>
        <span class="stbs-fab-glyph">B</span>
        <span class="stbs-fab-count"></span>
        <span class="stbs-fab-dot"></span>
    `;
    document.body.appendChild(fab);
    applyFabPosition(fab);
    onSyncVisibility?.();
    scheduleFabIdle(fab, 1500);

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    fab.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        dragging = true;
        moved = false;
        if (fabPeekTimer) clearTimeout(fabPeekTimer);
        fab.classList.remove('stbs-fab-peek', 'stbs-fab-mob-idle');
        startX = e.clientX;
        startY = e.clientY;
        const rect = fab.getBoundingClientRect();
        startLeft = rect.left;
        startTop = rect.top;
        fab.setPointerCapture(e.pointerId);
    });

    fab.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!moved && Math.hypot(dx, dy) > 6) {
            moved = true;
            fab.classList.add('stbs-fab-dragging');
        }
        if (!moved) return;
        const pad = isMobileTouchViewport() ? 14 : 6;
        const nextLeft = Math.max(pad, Math.min(window.innerWidth - 44 - pad, startLeft + dx));
        const nextTop = Math.max(48, Math.min(window.innerHeight - 54, startTop + dy));
        fab.style.left = `${Math.round(nextLeft)}px`;
        fab.style.right = 'auto';
        fab.style.top = `${Math.round(nextTop)}px`;
    });

    const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        fab.classList.remove('stbs-fab-dragging');
        try { fab.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        if (moved) {
            const rect = fab.getBoundingClientRect();
            const side = (rect.left + rect.width / 2) < window.innerWidth / 2 ? 'left' : 'right';
            const topPercent = Math.round((rect.top / Math.max(1, window.innerHeight)) * 100);
            const s = getSettings();
            s.fabPos = { side, topPercent: Math.max(8, Math.min(90, topPercent)) };
            saveSettings();
            applyFabPosition(fab);
        } else {
            clearFabDoneDot();
            onOpenSettings?.();
        }
        scheduleFabIdle(fab, 1500);
    };

    fab.addEventListener('pointerup', endDrag);
    fab.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', () => applyFabPosition(fab));
}
