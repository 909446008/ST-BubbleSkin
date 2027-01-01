/**
 * ST-BubbleSkin · 悬浮入口三端分化（D28）
 * - 电脑：贴边半藏圆球 + 液位水波生图进度 + 设置可选隐藏走扩展菜单
 * - 平板：边缘状态胶囊（仅上下移位、命中 ≥44px、不自由拖）
 * - 手机：贴边小圆点（自由拖 + 轻吸附、队列进行中放大显进度、可隐藏）
 */

import { getSettings, saveSettings } from './settings.js';
import { FF_BREAKPOINTS, classifyWidth, detectDeviceClass, isCoarsePointer, readSharedFormFactor } from './form-factor.js';

let fabPeekTimer = null;
let fabDoneTimer = null;
let fabBusy = false;

const MODE_RANK = { phone: 0, tablet: 1, desktop: 2 };

export function getFabFormFactor() {
    if (typeof window === 'undefined') return 'desktop';
    const shared = readSharedFormFactor();
    const dev = shared?.detectDeviceClass ? shared.detectDeviceClass(window) : detectDeviceClass(window);
    const container = shared?.classifyWidth ? shared.classifyWidth(window.innerWidth) : classifyWidth(window.innerWidth);
    const a = MODE_RANK[dev] ?? 2;
    const b = MODE_RANK[container] ?? 2;
    return a <= b ? dev : container;
}

export function isMobileTouchViewport() {
    if (typeof window === 'undefined') return false;
    return getFabFormFactor() === 'phone';
}

const IDLE_CLASSES = ['stbs-fab-peek', 'stbs-fab-mob-idle', 'stbs-fab-tab-idle'];

export function applyFabPosition(fab) {
    if (!fab) return;
    const pos = getSettings().fabPos || { side: 'right', topPercent: 68 };
    const mode = getFabFormFactor();
    const isPhone = mode === 'phone';
    const isTablet = mode === 'tablet';
    fab.setAttribute('data-fab-mode', mode);
    fab.classList.remove('stbs-fab-mode-desktop', 'stbs-fab-mode-tablet', 'stbs-fab-mode-phone');
    fab.classList.add(`stbs-fab-mode-${mode}`);
    const minTop = isPhone ? 64 : 56;
    const maxTop = window.innerHeight - (isPhone ? 96 : 60);
    let topPx = Math.max(minTop, Math.min(maxTop, (window.innerHeight * (pos.topPercent || 68)) / 100));
    // 与 LifeLink 悬浮入口同侧自动避让
    const peer = document.getElementById('ll-fab');
    if (peer && peer.style.display !== 'none') {
        const peerLeft = peer.classList.contains('ll-fab-side-left');
        const selfLeft = pos.side === 'left';
        if (peerLeft === selfLeft) {
            const peerTop = parseFloat(peer.style.top) || peer.getBoundingClientRect().top || 0;
            const gap = isTablet ? 64 : 56;
            if (peerTop > 0 && Math.abs(topPx - peerTop) < gap) {
                topPx = (peerTop + gap <= maxTop) ? (peerTop + gap) : Math.max(minTop, peerTop - gap);
            }
        }
    }
    fab.style.top = `${Math.round(topPx)}px`;
    fab.classList.toggle('stbs-fab-mobile', isPhone);
    fab.classList.toggle('stbs-fab-side-left', pos.side === 'left');
    fab.classList.toggle('stbs-fab-side-right', pos.side !== 'left');
    // 手机端左右留出 16px 安全边距，避开系统边缘侧滑返回手势热区
    const edgeGap = isPhone ? 16 : 10;
    if (pos.side === 'left') {
        fab.style.left = `${edgeGap}px`;
        fab.style.right = 'auto';
    } else {
        fab.style.right = `${edgeGap}px`;
        fab.style.left = 'auto';
    }
    if (isPhone || isTablet) fab.classList.remove('stbs-fab-peek');
}

export function scheduleFabIdle(fab, delay = 1500) {
    if (!fab) return;
    if (fabPeekTimer) clearTimeout(fabPeekTimer);
    fab.classList.remove(...IDLE_CLASSES);
    if (fabBusy) return;
    fabPeekTimer = setTimeout(() => {
        if (fab.classList.contains('stbs-fab-dragging') || fabBusy) return;
        const mode = getFabFormFactor();
        fab.setAttribute('data-fab-mode', mode);
        if (mode === 'phone') fab.classList.add('stbs-fab-mob-idle');
        else if (mode === 'tablet') fab.classList.add('stbs-fab-tab-idle');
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
        fab.classList.remove(...IDLE_CLASSES);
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
    let lastPointerOpenAt = 0;
    let lastDragEndAt = 0;

    fab.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        dragging = true;
        moved = false;
        if (fabPeekTimer) clearTimeout(fabPeekTimer);
        fab.classList.remove(...IDLE_CLASSES);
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
        // 触屏轻点常带 6–10px 手指抖动，阈值过低会把点按误判成拖动导致「点了没反应」
        const tapSlop = getFabFormFactor() === 'phone' ? 12 : 6;
        if (!moved && Math.hypot(dx, dy) > tapSlop) {
            moved = true;
            fab.classList.add('stbs-fab-dragging');
        }
        if (!moved) return;
        const mode = getFabFormFactor();
        const nextTop = Math.max(48, Math.min(window.innerHeight - 54, startTop + dy));
        if (mode === 'tablet') {
            // 平板状态胶囊只允许上下移位，避免与聊天区横向滚动抢手势
            return void (fab.style.top = `${Math.round(nextTop)}px`);
        }
        const pad = mode === 'phone' ? 14 : 6;
        const nextLeft = Math.max(pad, Math.min(window.innerWidth - 44 - pad, startLeft + dx));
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
            lastDragEndAt = Date.now();
            const rect = fab.getBoundingClientRect();
            const side = (rect.left + rect.width / 2) < window.innerWidth / 2 ? 'left' : 'right';
            const topPercent = Math.round((rect.top / Math.max(1, window.innerHeight)) * 100);
            const s = getSettings();
            const prev = s.fabPos || { side: 'right', topPercent: 68 };
            s.fabPos = { side: getFabFormFactor() === 'tablet' ? prev.side : side, topPercent: Math.max(8, Math.min(90, topPercent)) };
            saveSettings();
            applyFabPosition(fab);
        } else {
            lastPointerOpenAt = Date.now();
            clearFabDoneDot();
            onOpenSettings?.();
        }
        scheduleFabIdle(fab, 1500);
    };

    fab.addEventListener('pointerup', endDrag);
    fab.addEventListener('pointercancel', endDrag);
    // 手机 WebView 偶发 pointerup / click 丢失：touchend + click 双重兜底，450ms 去重
    const openFromFallback = () => {
        if (Date.now() - lastPointerOpenAt < 500 || Date.now() - lastDragEndAt < 500) return;
        lastPointerOpenAt = Date.now();
        clearFabDoneDot();
        onOpenSettings?.();
    };
    fab.addEventListener('touchend', (e) => {
        if (e.touches && e.touches.length) return;
        openFromFallback();
    }, { passive: true });
    fab.addEventListener('click', openFromFallback);
    let lastFabMode = getFabFormFactor();
    window.addEventListener('resize', () => {
        const mode = getFabFormFactor();
        if (mode !== lastFabMode) { lastFabMode = mode; scheduleFabIdle(fab, 120); }
        applyFabPosition(fab);
    });
}
