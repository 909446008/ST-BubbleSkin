/**
 * ST-BubbleSkin · 工作台「设置」App 视图（P2b 表单型，D22 左栏分段 + 右栏分组卡片）
 * 分段：布局 / 配置 / 诊断（只读）
 * 导入导出与布局重置继续由 ui.js 注入的闭包执行，不改业务
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { getSettings } from './settings.js';
import { getAiProfiles } from './ai-client.js';
import { getImageProfiles } from './image-profiles.js';
import { getProfilesList } from './profiles.js';
import { getAllStyles, getAllPalettes } from './palettes.js';
import { loadQueueRecords } from './avatar-queue-store.js';
import { WORKSPACE_STORAGE_KEY } from './workspace-store.js';
import { WB_ICO } from './ui-wb-kit.js';
import { attachWbSideResizer } from './ui-wb-kit.js';

const view = { tab: 'layout', diagNote: '' };

const TABS = [
    ['layout', '布局', '工作台窗口与桌面'],
    ['config', '配置', '导入 / 导出配置包'],
    ['diag', '诊断', '只读状态与占用'],
];

export function renderWorkbenchSettingsView(host, props = {}) {
    if (!host) return;
    const {
        appVersion = '',
        notify = () => {},
        resetLayout = null,
        exportConfig = null,
        importConfigFile = null,
    } = props;
    host.innerHTML = '';
    host.classList.add('has-wbv');
    const root = document.createElement('div');
    root.className = 'wbv';
    root.innerHTML = `
        <aside class="wbv-side">
            <div class="wbv-tabs" style="padding:10px 10px 6px;"><span class="wbv-note">设置</span></div>
            <div class="wbv-list" id="wbv-set-nav"></div>
            <div class="wbv-foot"><span class="wbv-note">${escapeHtml(appVersion || '')}</span></div>
        </aside>
        <section class="wbv-main" id="wbv-set-main"></section>
    `;
    host.appendChild(root);
    attachWbSideResizer(root);
    const navEl = root.querySelector('#wbv-set-nav');
    const mainEl = root.querySelector('#wbv-set-main');

    function paintNav() {
        navEl.innerHTML = '';
        TABS.forEach(([id, label, desc]) => {
            const row = document.createElement('div');
            row.className = `wbv-item ${view.tab === id ? 'is-sel' : ''}`;
            row.dataset.tab = id;
            row.innerHTML = `
                <span class="wbv-item-txt"><b class="wbv-item-name">${label}</b><small class="wbv-item-sub">${desc}</small></span>
                <span class="wbv-item-thumb" style="width:14px;height:14px;background:none;color:var(--stbs-ui-muted);">${WB_ICO.chevR}</span>
            `;
            row.onclick = () => { view.tab = id; view.diagNote = ''; paint(); };
            navEl.appendChild(row);
        });
    }

    function diagRows() {
        const s = getSettings();
        const ai = getAiProfiles();
        const img = getImageProfiles();
        const styles = getAllStyles();
        const palettes = getAllPalettes();
        let queueCount = 0;
        try { queueCount = (loadQueueRecords() || []).length; } catch { /* ignore */ }
        let wsRaw = '';
        try { wsRaw = localStorage.getItem(WORKSPACE_STORAGE_KEY) || ''; } catch { /* ignore */ }
        let wsWindows = 0;
        try { const ws = JSON.parse(wsRaw); wsWindows = Array.isArray(ws?.windows) ? ws.windows.length : 0; } catch { /* ignore */ }
        let settingsBytes = 0;
        try { settingsBytes = new Blob([JSON.stringify(s)]).size; } catch { settingsBytes = JSON.stringify(s).length; }
        const ll = typeof window !== 'undefined' ? window.STLifeLinkBridge : null;
        const llReady = Boolean(ll?.ready);
        const kb = (n) => (n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`);
        const rows = [
            ['版本', escapeHtml(appVersion || '未知')],
            ['LifeLink 桥接', llReady ? `<span class="wbv-pill is-ok">已连接${ll.version ? ' · v' + escapeHtml(ll.version) : ''}</span>` : '<span class="wbv-pill">独立模式</span>'],
            ['当前主题', escapeHtml(s.themeMode || 'auto')],
            ['自定义样式', `${styles.filter((x) => x.isCustom).length} / ${styles.length}`],
            ['配色套数', `${palettes.length}（已启用 ${palettes.filter((p) => p.enabled).length}）`],
            ['角色档案', `角色 ${getProfilesList('character').length} · 用户 ${getProfilesList('user').length}`],
            ['语言模型方案', `${ai.length} · 默认 ${escapeHtml(ai.find((p) => p.id === s.aiDefaultProfileId)?.name || '未设')}`],
            ['生图引擎方案', `${img.length} · 默认 ${escapeHtml(img.find((p) => p.id === s.imageDefaultProfileId)?.name || '未设')}`],
            ['头像队列记录', `${queueCount} 条`],
            ['工作台布局记录', `${wsWindows} 个窗口 · ${kb(wsRaw.length)}`],
            ['设置包体积', kb(settingsBytes)],
            ['本地头像引用', `${Array.isArray(s.lockedAvatarKeys) ? s.lockedAvatarKeys.length : 0} 个锁定`],
        ];
        return rows.map(([k, v]) => `<div class="wbv-row"><div class="wbv-row-k"><span>${k}</span></div><div class="wbv-row-v"><span class="wbv-note" style="font-size:12px;">${v}</span></div></div>`).join('');
    }

    function paintMain() {
        mainEl.innerHTML = '';
        if (view.tab === 'layout') {
            mainEl.innerHTML = `
                <div class="wbch-head">
                    <div class="wbch-head-txt"><div class="wbch-head-name"><b>布局</b></div><div class="wbch-head-sub">窗口位置、大小与平铺状态会自动保存</div></div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">工作台</div>
                    <div class="wbv-row">
                        <div class="wbv-row-k"><span>恢复默认布局</span><small>清掉已记的窗口位置与尺寸，下次打开回到默认档位</small></div>
                        <div class="wbv-row-v"><button type="button" class="stbs-btn stbs-btn-sm" data-act="reset-layout">恢复默认布局</button></div>
                    </div>
                </div>
                <div class="wbv-note">点桌面空白处或 Dock 的「桌面」可进入总览，再点一次恢复；也可按 Esc 退出总览。</div>
            `;
            mainEl.querySelector('[data-act="reset-layout"]').onclick = () => {
                if (typeof resetLayout === 'function') resetLayout();
                notify('布局已恢复默认');
                paintMain();
            };
        } else if (view.tab === 'config') {
            mainEl.innerHTML = `
                <div class="wbch-head">
                    <div class="wbch-head-txt"><div class="wbch-head-name"><b>配置包</b></div><div class="wbch-head-sub">把整套 BubbleSkin 设置导出为 JSON，或从 JSON 恢复</div></div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">导出</div>
                    <div class="wbv-row">
                        <div class="wbv-row-k"><span>导出配置</span><small>包含外观、角色、规则、提示词、模型与生图方案</small></div>
                        <div class="wbv-row-v"><button type="button" class="stbs-btn stbs-btn-sm" data-act="export">导出配置</button></div>
                    </div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">导入</div>
                    <div class="wbv-row">
                        <div class="wbv-row-k"><span>导入配置</span><small>会覆盖当前配置，导入前自动备份原配置</small></div>
                        <div class="wbv-row-v"><button type="button" class="stbs-btn stbs-btn-sm" data-act="import">选择文件…</button></div>
                    </div>
                </div>
            `;
            mainEl.querySelector('[data-act="export"]').onclick = () => {
                if (typeof exportConfig === 'function') exportConfig();
            };
            mainEl.querySelector('[data-act="import"]').onclick = (e) => {
                const btn = e.currentTarget;
                bindSoftConfirm(btn, () => {
                    const inp = document.createElement('input');
                    inp.type = 'file';
                    inp.accept = '.json,application/json';
                    inp.onchange = async () => {
                        const f = inp.files?.[0];
                        if (!f || typeof importConfigFile !== 'function') return;
                        try {
                            await importConfigFile(f);
                            notify('配置已导入（原配置已自动备份）', 'success');
                        } catch (err) {
                            notify(`导入失败：${err.message}`, 'error');
                        }
                    };
                    inp.click();
                }, { confirmText: '覆盖导入？' });
            };
        } else {
            mainEl.innerHTML = `
                <div class="wbch-head">
                    <div class="wbch-head-txt"><div class="wbch-head-name"><b>诊断</b></div><div class="wbch-head-sub">只读信息，不会改动任何配置</div></div>
                    <div class="wbch-head-acts"><button type="button" class="stbs-btn stbs-btn-sm" data-act="refresh-diag">刷新</button></div>
                </div>
                <div class="wbch-sec">
                    <div class="wbch-sec-t">状态与占用</div>
                    ${diagRows()}
                </div>
            `;
            mainEl.querySelector('[data-act="refresh-diag"]').onclick = () => { paintMain(); };
        }
        mainEl.querySelectorAll('.wbch-back').forEach((b) => { b.onclick = () => { view.tab = 'layout'; paint(); }; });
    }

    function paint() {
        const narrow = (root.clientWidth || host.clientWidth || 999) < 560;
        root.classList.toggle('is-stack', narrow);
        paintNav();
        paintMain();
    }

    if (typeof ResizeObserver !== 'undefined') {
        try {
            if (host.__wbvSetRO) host.__wbvSetRO.disconnect();
            let last = null;
            const ro = new ResizeObserver(() => {
                const n = (root.clientWidth || 0) < 560;
                if (n === last) return;
                last = n;
                paint();
            });
            ro.observe(root);
            host.__wbvSetRO = ro;
        } catch { /* ignore */ }
    }
    paint();
}
