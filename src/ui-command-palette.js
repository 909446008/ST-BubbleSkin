/**
 * ST-BubbleSkin · 电脑工作台命令面板（P3 桌面增强）
 * - 仅桌面工作台打开时响应快捷键；平板 / 手机不挂载、不响应
 * - 纯视图层：只经 window.__stbsWorkbench 公开 API 与现有菜单栏按钮触发，零业务写回
 * - 界面不展示平台绑定按键名
 */

import { escapeHtml } from './utils.js';
import { classifyWidth, readSharedFormFactor } from './form-factor.js';
import { on } from './view-bus.js';

const PALETTE_ID = 'stbs-cmd-palette';
let mounted = false;
const recentApps = [];
const recentEdits = [];
const APP_LABELS = Object.freeze({
    visual: '外观', styles: '样式', palettes: '配色', chars: '角色', mood: '心情', rules: '规则',
    gallery: '图库', image: '生图', models: '模型', tts: '语音', prompts: '提示词', settings: '设置',
});

function pushUnique(list, item, limit = 5) {
    const i = list.indexOf(item);
    if (i >= 0) list.splice(i, 1);
    list.unshift(item);
    if (list.length > limit) list.length = limit;
}

function appIdFromInstanceKey(key) {
    const m = String(key || '').match(/^app:([^:]+)/);
    return m ? m[1] : '';
}

function currentFocusedApp() {
    try { return appIdFromInstanceKey(window.__stbsWorkbench?.getWorkbenchSnapshot?.()?.focused); }
    catch { return ''; }
}

function isDesktopPaletteContext() {
    if (typeof window === 'undefined') return false;
    const shared = readSharedFormFactor();
    const width = Number(window.innerWidth) || 0;
    const cls = shared?.classifyWidth ? shared.classifyWidth(width) : classifyWidth(width);
    return cls === 'desktop';
}

function getWorkbenchRoot() {
    if (typeof document === 'undefined' || !isDesktopPaletteContext()) return null;
    return document.getElementById('stbs-workbench-root');
}

function buildCommands() {
    const api = typeof window !== 'undefined' ? window.__stbsWorkbench : null;
    const root = getWorkbenchRoot();
    if (!root) return [];
    const cmds = [];

    if (recentApps.length) {
        cmds.push(...recentApps.map((id) => ({
            id: `recent:app:${id}`, group: '最近打开', label: APP_LABELS[id] || id,
            words: `最近 打开 ${APP_LABELS[id] || ''} ${id}`,
            run: () => api?.openApp?.(id),
        })));
    }
    if (recentEdits.length) {
        cmds.push(...recentEdits.map((id) => ({
            id: `recent:edit:${id}`, group: '最近改动', label: `查看刚改过的 · ${APP_LABELS[id] || id}`,
            words: `最近 改动 修改 ${APP_LABELS[id] || ''} ${id}`,
            run: () => api?.openApp?.(id),
        })));
    }

    root.querySelectorAll('.stbs-wb-dock-btn[data-app]').forEach((btn) => {
        const id = btn.dataset.app;
        const label = String(btn.getAttribute('title') || btn.textContent || id).trim();
        cmds.push({
            id: `app:${id}`, group: '打开应用', label, words: `${label} ${id}`,
            run: () => api?.openApp?.(id),
        });
    });

    const clickBtn = (sel) => { const b = root.querySelector(sel); if (b) b.click(); };
    const menuAction = (keyword) => {
        clickBtn('#stbs-wb-window-menu-btn');
        const menu = root.querySelector('#stbs-wb-window-menu');
        const hit = Array.from(menu?.querySelectorAll('button, [role="menuitem"]') || [])
            .find((b) => String(b.textContent || '').includes(keyword));
        if (hit) hit.click();
        else clickBtn('#stbs-wb-window-menu-btn');
    };

    cmds.push(
        { id: 'act:overview', group: '窗口动作', label: '显示桌面 / 恢复窗口', words: '显示桌面 总览 恢复窗口 overview',
            run: () => api?.toggleOverview?.() },
        { id: 'act:tile', group: '窗口动作', label: '平铺所有窗口', words: '平铺 整理 窗口 tile',
            run: () => menuAction('平铺') },
        { id: 'act:preset-split', group: '窗口动作', label: '布局 · 左右对照', words: '左右 对照 两栏 分屏 布局 split',
            run: () => menuAction('左右对照') },
        { id: 'act:preset-three', group: '窗口动作', label: '布局 · 三栏并排', words: '三栏 三列 布局 three',
            run: () => menuAction('三栏并排') },
        { id: 'act:preset-preview', group: '窗口动作', label: '布局 · 预览优先', words: '预览 优先 布局 preview',
            run: () => menuAction('预览优先') },
        { id: 'act:closeall', group: '窗口动作', label: '收起所有窗口', words: '收起 全部 最小化 close all',
            run: () => menuAction('全部收起') },
        { id: 'act:windowed', group: '窗口动作', label: '切换窗口化 / 满屏', words: '窗口化 满屏 画布',
            run: () => clickBtn('#stbs-wb-windowed-btn') },
        { id: 'act:widgets', group: '桌面组件', label: '打开组件库', words: '组件 组件库 widget',
            run: () => clickBtn('#stbs-wb-widgets-btn') },
        { id: 'act:queue', group: '桌面组件', label: '查看头像生成队列', words: '队列 生图 queue',
            run: () => clickBtn('#stbs-wb-queue-btn') },
        { id: 'act:theme-auto', group: '外观', label: '切换外观 · 自动', words: '主题 外观 自动 theme auto',
            run: () => clickBtn('#stbs-wb-theme-seg button[data-tm="auto"]') },
        { id: 'act:theme-light', group: '外观', label: '切换外观 · 浅色', words: '主题 外观 浅色 light',
            run: () => clickBtn('#stbs-wb-theme-seg button[data-tm="light"]') },
        { id: 'act:theme-dark', group: '外观', label: '切换外观 · 深色', words: '主题 外观 深色 dark',
            run: () => clickBtn('#stbs-wb-theme-seg button[data-tm="dark"]') },
        { id: 'act:fab', group: '外观', label: '显示或隐藏悬浮入口', words: '悬浮 入口 球 fab',
            run: () => clickBtn('#stbs-wb-fab-btn') },
    );
    return cmds;
}

function closePalette() {
    const el = document.getElementById(PALETTE_ID);
    if (el) el.remove();
}

function openPalette() {
    if (!getWorkbenchRoot()) return;
    closePalette();
    const all = buildCommands();
    if (!all.length) return;

    const mask = document.createElement('div');
    mask.id = PALETTE_ID;
    mask.className = 'stbs-cmd-mask';
    mask.innerHTML = `
        <div class="stbs-cmd-panel" role="dialog" aria-label="命令面板">
            <div class="stbs-cmd-input-row">
                <span class="stbs-cmd-ico" aria-hidden="true">⌕</span>
                <input type="text" class="stbs-cmd-input" placeholder="搜索应用与操作" autocomplete="off" spellcheck="false" />
                <button type="button" class="stbs-cmd-close" aria-label="关闭">×</button>
            </div>
            <div class="stbs-cmd-list" role="listbox"></div>
            <div class="stbs-cmd-foot">方向键选择 · 确认执行 · 关闭面板</div>
        </div>
    `;
    document.body.appendChild(mask);
    const input = mask.querySelector('.stbs-cmd-input');
    const list = mask.querySelector('.stbs-cmd-list');
    let filtered = all.slice();
    let active = 0;

    const render = () => {
        if (!filtered.length) { list.innerHTML = '<div class="stbs-cmd-empty">无匹配结果</div>'; return; }
        let lastGroup = '';
        list.innerHTML = filtered.map((c, i) => {
            const head = c.group !== lastGroup ? `<div class="stbs-cmd-group">${escapeHtml(c.group)}</div>` : '';
            lastGroup = c.group;
            return `${head}<button type="button" class="stbs-cmd-item ${i === active ? 'is-on' : ''}" data-i="${i}" role="option">
                <span>${escapeHtml(c.label)}</span></button>`;
        }).join('');
        list.querySelectorAll('.stbs-cmd-item').forEach((b) => {
            b.onclick = () => { const c = filtered[Number(b.dataset.i)]; closePalette(); try { c?.run?.(); } catch { /* ignore */ } };
            b.onmouseenter = () => { active = Number(b.dataset.i); list.querySelectorAll('.stbs-cmd-item').forEach((x) => x.classList.toggle('is-on', x === b)); };
        });
    };

    const update = () => {
        const q = String(input.value || '').trim().toLowerCase();
        filtered = q ? all.filter((c) => String(c.words || c.label).toLowerCase().includes(q)) : all.slice();
        active = 0;
        render();
    };
    input.oninput = update;
    mask.onclick = (e) => { if (e.target === mask) closePalette(); };
    mask.querySelector('.stbs-cmd-close').onclick = closePalette;
    mask.onkeydown = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); return; }
        if (!filtered.length) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % filtered.length; render(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + filtered.length) % filtered.length; render(); }
        else if (e.key === 'Enter') {
            e.preventDefault();
            const c = filtered[active];
            closePalette();
            try { c?.run?.(); } catch { /* ignore */ }
        }
    };
    render();
    input.focus();
    return mask;
}

export function isCommandPaletteOpen() {
    return typeof document !== 'undefined' && Boolean(document.getElementById(PALETTE_ID));
}

export function toggleCommandPalette() {
    if (isCommandPaletteOpen()) { closePalette(); return false; }
    openPalette();
    return isCommandPaletteOpen();
}

export function mountCommandPalette() {
    if (mounted || typeof document === 'undefined') return;
    mounted = true;
    on('focus:changed', (payload) => {
        const id = appIdFromInstanceKey(payload?.instanceKey || payload?.key);
        if (id) pushUnique(recentApps, id, 5);
    });
    on('config:changed', () => {
        const id = currentFocusedApp();
        if (id) pushUnique(recentEdits, id, 5);
    });
    document.addEventListener('keydown', (e) => {
        if (!getWorkbenchRoot()) return;
        if ((e.metaKey || e.ctrlKey) && !e.altKey && String(e.key || '').toLowerCase() === 'k') {
            e.preventDefault();
            e.stopPropagation();
            toggleCommandPalette();
            return;
        }
        if (isCommandPaletteOpen() && !e.target?.closest?.(`#${PALETTE_ID}`)) {
            if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) {
                e.preventDefault();
                e.stopPropagation();
                const panel = document.querySelector(`#${PALETTE_ID} .stbs-cmd-panel`);
                panel?.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, bubbles: true }));
            }
        }
    }, true);
}
