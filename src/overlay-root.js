/**
 * ST-BubbleSkin · 浮层挂载根
 * 未进入工作台时返回 document.body（旧面板 / 手机端行为不变）；
 * 工作台打开时由 ui-overlay-host.js 把挂载根切到 #stbs-workbench-root（根内统一 z 变量）。
 * 零依赖（P0 自检要求）。
 */

export const WORKBENCH_ROOT_ID = 'stbs-workbench-root';

let overlayHost = null;

/**
 * 指定工作台根为浮层宿主；传入非元素或 null 表示解除。
 */
export function setOverlayHost(element) {
    if (!element || typeof element !== 'object' || element.nodeType !== 1) {
        overlayHost = null;
        return null;
    }
    overlayHost = element;
    return overlayHost;
}

export function getOverlayHost() {
    return overlayHost;
}

export function isWorkbenchOverlayActive() {
    return Boolean(overlayHost && overlayHost.isConnected !== false);
}

export function getOverlayRoot() {
    if (typeof document === 'undefined') return null;
    if (isWorkbenchOverlayActive()) return overlayHost;
    return document.body || document.documentElement || null;
}
