/**
 * ST-BubbleSkin · 窗口实例判重键（零依赖）
 * 格式：App 为 app:<appId> 或 app:<appId>:<profileId>；工具窗为 tool:<toolId>:<target>
 */

const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const ID_MAX_LEN = 64;
const TARGET_MAX_LEN = 120;
const TARGET_FORBIDDEN = /[\s:\u0000-\u001f\u007f]/;

function isValidId(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= ID_MAX_LEN && ID_PATTERN.test(value);
}

function isValidTarget(value) {
    return typeof value === 'string'
        && value.length > 0
        && value.length <= TARGET_MAX_LEN
        && !TARGET_FORBIDDEN.test(value);
}

/**
 * 拼装实例键；任何非法输入返回空串，不抛异常。
 */
export function makeInstanceKey(kind, id, target) {
    if (kind === 'app') {
        if (!isValidId(id)) return '';
        if (target === undefined || target === null || target === '') return `app:${id}`;
        if (!isValidTarget(target)) return '';
        return `app:${id}:${target}`;
    }
    if (kind === 'tool') {
        if (!isValidId(id) || !isValidTarget(target)) return '';
        return `tool:${id}:${target}`;
    }
    return '';
}

export function makeAppInstanceKey(appId, profileId = '') {
    return makeInstanceKey('app', appId, profileId);
}

export function makeToolInstanceKey(toolId, target) {
    return makeInstanceKey('tool', toolId, target);
}

/**
 * 解析实例键；非法返回 null，合法返回 { kind, id, target }（App 无 target 时为空串）。
 */
export function parseInstanceKey(key) {
    if (typeof key !== 'string' || key.length === 0) return null;
    const parts = key.split(':');
    if (parts[0] === 'app') {
        if (parts.length === 2 && isValidId(parts[1])) {
            return { kind: 'app', id: parts[1], target: '' };
        }
        if (parts.length === 3 && isValidId(parts[1]) && isValidTarget(parts[2])) {
            return { kind: 'app', id: parts[1], target: parts[2] };
        }
        return null;
    }
    if (parts[0] === 'tool') {
        if (parts.length === 3 && isValidId(parts[1]) && isValidTarget(parts[2])) {
            return { kind: 'tool', id: parts[1], target: parts[2] };
        }
        return null;
    }
    return null;
}

export function isValidInstanceKey(key) {
    return parseInstanceKey(key) !== null;
}
