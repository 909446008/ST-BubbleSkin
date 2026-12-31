/**
 * ST-BubbleSkin · 工作台浮层宿主
 * - 进入工作台：把浮层挂载根切到 #stbs-workbench-root（根自身 z-index:100030 + isolation:isolate，根内全部用 1–90 变量）
 * - 退出工作台：挂载根回退 document.body，旧面板与手机端照旧
 * 各浮层模块统一从 overlay-root.js 取 getOverlayRoot() 作为挂载点，本模块只负责绑定 / 释放工作台根。
 */

import {
    WORKBENCH_ROOT_ID,
    getOverlayHost,
    getOverlayRoot,
    isWorkbenchOverlayActive,
    setOverlayHost,
} from './overlay-root.js';

export { WORKBENCH_ROOT_ID, getOverlayRoot, isWorkbenchOverlayActive };

/**
 * 注册工作台根为浮层宿主，返回当前生效的挂载根。
 */
export function bindWorkbenchOverlayHost(root) {
    if (!root || typeof root !== 'object' || root.nodeType !== 1) return null;
    setOverlayHost(root);
    return getOverlayRoot();
}

/**
 * 解除工作台根（仅当它仍是当前宿主时才解除），返回是否解除成功。
 */
export function releaseWorkbenchOverlayHost(root) {
    const current = getOverlayHost();
    if (!current) return false;
    if (root && current !== root) return false;
    setOverlayHost(null);
    return true;
}

export function isWorkbenchOverlayHost(root) {
    return Boolean(root) && getOverlayHost() === root;
}
