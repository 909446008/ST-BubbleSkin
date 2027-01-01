/**
 * ST-BubbleSkin · 桌面组件注册表（P4b，D26）
 * - 纯函数、只读：每张卡只有 id / title / defaultSize / minSize / defaultCollapsed / when(ctx) / render(ctx)
 * - render 返回 HTML 字符串；交互只用 data-wg-app / data-wg-focus 声明「直达」目标，由组件层转成 openApp
 * - 不 import 任何设置 / 存储 / 队列写接口（由 scripts/check-widget-readonly.mjs 守门）
 */

import { WIDGET_CHAR_LIMIT, WIDGET_RULE_LIMIT, WIDGET_OFF_FOLD } from './widget-data.js';

function esc(v) {
    return String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function focusAttr(focus) {
    if (!focus) return '';
    return ` data-wg-focus="${esc(encodeURIComponent(JSON.stringify(focus)))}"`;
}

function glyphOf(name) {
    const arr = Array.from(String(name || '').trim());
    return arr.length ? arr[0] : '?';
}

function renderChars(ctx) {
    const rows = Array.isArray(ctx.chars) ? ctx.chars : [];
    if (rows.length === 0) {
        return '<div class="stbs-wg-empty">当前会话还没有识别到角色</div>';
    }
    const shown = rows.slice(0, WIDGET_CHAR_LIMIT);
    const list = shown.map((row) => {
        const focus = { kind: 'char', id: row.key, name: row.name };
        return `<div class="stbs-wg-row${row.enabled ? '' : ' is-off'}">
            <button type="button" class="stbs-wg-row-main" data-wg-app="chars"${focusAttr(focus)} title="在角色中定位 ${esc(row.name)}">
                <span class="stbs-wg-av" aria-hidden="true">${esc(glyphOf(row.name))}</span>
                <span class="stbs-wg-name">${esc(row.name)}${row.isDemo ? '<em class="stbs-wg-tag">演示</em>' : ''}${row.enabled ? '' : '<em class="stbs-wg-tag">已停用</em>'}</span>
                <span class="stbs-wg-meta">${row.bubbleCount > 0 ? `${row.bubbleCount} 气泡` : '未出现'}</span>
            </button>
            <button type="button" class="stbs-wg-edit" data-wg-app="chars"${focusAttr(focus)} title="打开角色卡">编辑</button>
        </div>`;
    }).join('');
    const rest = rows.length > WIDGET_CHAR_LIMIT
        ? `<div class="stbs-wg-more">还有 ${rows.length - WIDGET_CHAR_LIMIT} 个角色，在角色 App 查看全部</div>`
        : '';
    return `<div class="stbs-wg-rows">${list}</div>${rest}`;
}

function renderRules(ctx) {
    const rows = Array.isArray(ctx.format) ? ctx.format : [];
    const enabledRows = rows.filter((r) => r.enabled);
    const disabledCount = rows.length - enabledRows.length;
    if (enabledRows.length === 0) {
        return `<div class="stbs-wg-empty">${rows.length === 0 ? '还没有配置解析规则' : '解析规则全部关闭'}</div>
            <div class="stbs-wg-foot"><button type="button" class="stbs-wg-goto" data-wg-app="rules"${focusAttr({ kind: 'rule', tab: 'block' })}>去处理</button></div>`;
    }
    const shown = enabledRows.slice(0, WIDGET_RULE_LIMIT);
    const list = shown.map((r) => {
        const focus = { kind: 'rule', tab: r.tab, ruleId: r.id };
        return `<button type="button" class="stbs-wg-rule is-${r.state}" data-wg-app="rules"${focusAttr(focus)} title="打开规则分段">
            <span class="stbs-wg-dot" aria-hidden="true"></span>
            <span class="stbs-wg-rule-name">${esc(r.name)}</span>
            <span class="stbs-wg-rule-state">${esc(r.stateLabel)}</span>
        </button>`;
    }).join('');
    const extra = [];
    if (enabledRows.length > WIDGET_RULE_LIMIT) extra.push(`还有 ${enabledRows.length - WIDGET_RULE_LIMIT} 条已启用`);
    if (disabledCount > 0) extra.push(`另有 ${disabledCount} 条已关闭`);
    const foot = extra.length
        ? `<div class="stbs-wg-more">${extra.join(' · ')}</div>`
        : '<div class="stbs-wg-more">命中只按当前样例判定</div>';
    return `<div class="stbs-wg-rules">${list}</div>${foot}`;
}

function renderStatus(ctx) {
    const st = ctx.status || { features: [], onCount: 0, offCount: 0, line: '' };
    const on = st.features.filter((f) => f.on);
    const off = st.features.filter((f) => !f.on);
    const chips = (arr) => arr.map((f) => `<span class="stbs-wg-chip${f.on ? ' is-on' : ''}">${esc(f.label)}</span>`).join('') || '<span class="stbs-wg-chip is-none">无</span>';
    const offShown = off.slice(0, WIDGET_OFF_FOLD);
    const offRest = off.length - offShown.length;
    return `<div class="stbs-wg-status-groups">
        <div class="stbs-wg-group"><b class="stbs-wg-group-t">已启动 <em>${on.length}</em></b><div class="stbs-wg-chips">${chips(on)}</div></div>
        <div class="stbs-wg-group"><b class="stbs-wg-group-t">已关掉 <em>${off.length}</em></b><div class="stbs-wg-chips">${chips(offShown)}${offRest > 0 ? `<span class="stbs-wg-chip is-more">等 ${offRest} 项</span>` : ''}</div></div>
    </div>`;
}

function renderAttention(ctx) {
    const list = Array.isArray(ctx.anomalies) ? ctx.anomalies : [];
    return `<div class="stbs-wg-alerts">${list.map((a) => `<div class="stbs-wg-alert">
        <span class="stbs-wg-alert-dot" aria-hidden="true"></span>
        <span class="stbs-wg-alert-text">${esc(a.text)}</span>
        <button type="button" class="stbs-wg-goto" data-wg-app="${esc(a.action?.appId || '')}"${focusAttr(a.action?.focus || null)}>直达</button>
    </div>`).join('')}</div>`;
}

export const DEFAULT_WIDGET_IDS = Object.freeze(['chars', 'rules', 'status', 'attention']);

export const WIDGET_REGISTRY = Object.freeze([
    Object.freeze({
        id: 'chars',
        title: '角色列表',
        defaultSize: Object.freeze({ w: 300, h: 300 }),
        minSize: Object.freeze({ w: 220, h: 140 }),
        defaultCollapsed: false,
        when: (ctx) => Boolean(ctx),
        headNote: (ctx) => `${(ctx?.chars || []).length} 个`,
        render: renderChars,
    }),
    Object.freeze({
        id: 'rules',
        title: '格式规则',
        defaultSize: Object.freeze({ w: 300, h: 210 }),
        minSize: Object.freeze({ w: 220, h: 120 }),
        defaultCollapsed: false,
        when: (ctx) => Boolean(ctx),
        headNote: (ctx) => `${(ctx?.format || []).filter((r) => r.enabled).length} 启用`,
        render: renderRules,
    }),
    Object.freeze({
        id: 'status',
        title: '状态摘要',
        defaultSize: Object.freeze({ w: 300, h: 170 }),
        minSize: Object.freeze({ w: 220, h: 96 }),
        defaultCollapsed: true,
        when: (ctx) => Boolean(ctx),
        headNote: (ctx) => ctx?.status?.line || '',
        render: renderStatus,
    }),
    Object.freeze({
        id: 'attention',
        title: '需关注',
        defaultSize: Object.freeze({ w: 300, h: 140 }),
        minSize: Object.freeze({ w: 220, h: 84 }),
        defaultCollapsed: false,
        when: (ctx) => Array.isArray(ctx?.anomalies) && ctx.anomalies.length > 0,
        headNote: (ctx) => `${(ctx?.anomalies || []).length} 项`,
        render: renderAttention,
    }),
]);

export function getWidgetDef(id) {
    return WIDGET_REGISTRY.find((d) => d.id === id) || null;
}

export function listWidgetDefs() {
    return WIDGET_REGISTRY.slice();
}
