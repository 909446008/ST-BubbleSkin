/**
 * ST-BubbleSkin · 头像生成队列独立弹层抽屉（由顶栏队列胶囊直达，不再占用「角色」页签）
 */

import { renderAvatarQueueSub, patchAvatarQueueRowsInPlace } from './ui-avatar-queue.js';
import { getOverlayRoot } from './overlay-root.js';

let drawerMask = null;
let escHandler = null;
let currentNotify = () => {};

export function isQueueDrawerOpen() {
    return Boolean(drawerMask && drawerMask.isConnected);
}

export function closeQueueDrawer() {
    if (escHandler) {
        document.removeEventListener('keydown', escHandler, true);
        escHandler = null;
    }
    if (drawerMask) {
        drawerMask.remove();
        drawerMask = null;
    }
}

export function refreshQueueDrawer(snap = null) {
    if (!isQueueDrawerOpen()) return;
    if (snap && patchAvatarQueueRowsInPlace(snap)) return;
    const body = drawerMask.querySelector('#stbs-qdrawer-body');
    if (!body) return;
    const prevTop = body.scrollTop;
    body.innerHTML = '';
    renderAvatarQueueSub(body, {
        notify: currentNotify,
        renderModalContent: () => refreshQueueDrawer(),
    });
    body.scrollTop = prevTop;
}

export function openQueueDrawer({ notify = () => {} } = {}) {
    currentNotify = notify;
    if (isQueueDrawerOpen()) {
        refreshQueueDrawer();
        return;
    }
    drawerMask = document.createElement('div');
    drawerMask.id = 'stbs-qdrawer-mask';
    drawerMask.className = 'stbs-qdrawer-mask';
    drawerMask.innerHTML = `
        <div class="stbs-qdrawer" role="dialog" aria-label="头像生成队列">
            <div class="stbs-qdrawer-head">
                <b>头像队列</b>
                <button type="button" class="stbs-m-close" id="stbs-qdrawer-close" aria-label="关闭">×</button>
            </div>
            <div class="stbs-qdrawer-body" id="stbs-qdrawer-body"></div>
        </div>
    `;
    getOverlayRoot().appendChild(drawerMask);
    drawerMask.addEventListener('click', (e) => { if (e.target === drawerMask) closeQueueDrawer(); });
    drawerMask.querySelector('#stbs-qdrawer-close').onclick = closeQueueDrawer;
    escHandler = (e) => {
        if (e.key === 'Escape') {
            if (document.querySelector('.stbs-lb-mask, .stbs-csel-portal')) return;
            e.stopPropagation();
            closeQueueDrawer();
        }
    };
    document.addEventListener('keydown', escHandler, true);
    refreshQueueDrawer();
}
