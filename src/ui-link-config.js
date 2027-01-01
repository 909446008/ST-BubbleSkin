/**
 * ST-BubbleSkin · 双装联动配置（仅 LifeLink 共存时渲染）
 * - LifeLink 任务路由：跟随默认 / 不启用模型 / 指定 BubbleSkin 方案 / 酒馆当前
 * - LifeLink 功能开关：主动生态、轻弹幕、正文回流、注入、世界观自适应等
 * 单装时零 DOM、零配置写入；所有写回经 STLifeLinkBridge 具名方法，不直接碰对方存储。
 */

import { escapeHtml } from './utils.js';
import { getLifeLinkBridge } from './bridge.js';
import { getAiProfiles } from './ai-client.js';
import { enhanceBubbleSelects } from './ui-select.js';

export function isLifeLinkConfigAvailable() {
    return Boolean(getLifeLinkBridge());
}

export function renderLifeLinkConfigSection(host, { notify = () => {} } = {}) {
    if (!host) return false;
    host.innerHTML = '';
    const bridge = getLifeLinkBridge();
    if (!bridge) return false;

    const tasks = Array.isArray(bridge.getLinkTaskCatalog?.()) ? bridge.getLinkTaskCatalog() : [];
    const features = Array.isArray(bridge.getLinkFeatureCatalog?.()) ? bridge.getLinkFeatureCatalog() : [];
    const profiles = getAiProfiles() || [];
    const linkVer = String(bridge.version || '');

    const routeOptions = (current) => `
        <option value="" ${!current ? 'selected' : ''}>跟随 LifeLink 默认</option>
        <option value="__disabled__" ${current === '__disabled__' ? 'selected' : ''}>不启用模型</option>
        <option value="st_quiet" ${current === 'st_quiet' ? 'selected' : ''}>酒馆当前主聊天接口</option>
        ${profiles.map((p) => `<option value="bridge:${escapeHtml(p.id)}" ${current === `bridge:${p.id}` ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
    `;

    const wrap = document.createElement('div');
    wrap.className = 'stbs-linkcfg';
    wrap.innerHTML = `
        <div class="stbs-linkcfg-banner">
            <span class="stbs-link-pill is-on"><i class="stbs-link-dot"></i>LifeLink ${escapeHtml(linkVer)}</span>
            <span>LifeLink 的模型与功能开关在此统一设置，单装时不显示本区</span>
        </div>
        <div class="stbs-card stbs-linkcfg-card">
            <div class="stbs-card-title"><span>LifeLink 任务路由</span></div>
            <div class="stbs-grid-2">
                ${tasks.map((t) => {
                    const cur = bridge.getLinkTaskRoute?.(t.id)?.ref || '';
                    return `<label class="stbs-linkcfg-field">
                        <span class="stbs-muted">${escapeHtml(t.label)}</span>
                        <select class="stbs-select stbs-linkcfg-route" data-task="${escapeHtml(t.id)}">${routeOptions(cur)}</select>
                    </label>`;
                }).join('')}
            </div>
        </div>
        <div class="stbs-card stbs-linkcfg-card">
            <div class="stbs-card-title"><span>LifeLink 功能开关</span></div>
            <div class="stbs-linkcfg-feats">
                ${features.map((f) => `
                    <label class="stbs-switch">
                        <input type="checkbox" class="stbs-linkcfg-feat" data-feat="${escapeHtml(f.id)}" ${f.enabled ? 'checked' : ''} />
                        <span>${escapeHtml(f.label)}</span>
                    </label>
                `).join('')}
            </div>
        </div>
    `;
    host.appendChild(wrap);
    enhanceBubbleSelects(wrap);

    wrap.querySelectorAll('.stbs-linkcfg-route').forEach((sel) => {
        sel.onchange = () => {
            const taskId = sel.dataset.task;
            const val = sel.value;
            // 「不启用模型」作为任务路由值落盘，LifeLink 侧直接跳过该任务的模型调用
            const ok = Boolean(bridge.setLinkTaskRoute?.(taskId, val));
            if (!ok) {
                sel.value = bridge.getLinkTaskRoute?.(taskId)?.ref || '';
                enhanceBubbleSelects(wrap);
                notify('同步 LifeLink 任务路由失败', 'error');
                return;
            }
            notify('已同步 LifeLink 任务路由');
        };
    });
    wrap.querySelectorAll('.stbs-linkcfg-feat').forEach((chk) => {
        chk.onchange = () => {
            const ok = Boolean(bridge.setLinkFeature?.(chk.dataset.feat, chk.checked));
            if (!ok) {
                chk.checked = !chk.checked;
                notify('同步 LifeLink 功能开关失败', 'error');
                return;
            }
            notify('已同步 LifeLink 功能开关');
        };
    });
    return true;
}
