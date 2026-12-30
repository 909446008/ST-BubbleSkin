/**
 * ST-BubbleSkin · 外部数据源（龙血数据库 / 柚月记忆表格）一键同步栏与可视化规则配置
 */

import { escapeHtml } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { detectExternalMemorySources, readExternalTables } from './external-memory-adapters.js';
import { syncExternalCharacterInfo } from './external-memory.js';

let syncPanelOpen = false;

const DEFAULT_FIELD_RULES = {
    name: '姓名,角色名,名字,名称,角色,人物,name',
    gender: '性别,gender,sex',
    identity: '年龄,身份,职业,定位,阵营,头衔,关系,age,role',
    appearance: '外貌,长相,发型,发色,瞳色,衣着,服装,穿着,穿搭,外观,特征,服饰,装扮,appearance,outfit',
    note: '性格,备注,设定,背景,简介,状态,当前位置,情绪,好感,personality,status,note',
};

export function renderMemorySyncBar(host, { notify, onRerenderAll, renderModalContent }) {
    const s = getSettings();
    const cfg = s.memorySync || (s.memorySync = { source: 'auto', autoSync: true, autoCreateChars: false, selectedTables: [], tableKeywords: '人物,角色,档案,主角,NPC,状态', fieldRules: { ...DEFAULT_FIELD_RULES } });
    if (!cfg.fieldRules) cfg.fieldRules = { ...DEFAULT_FIELD_RULES };
    const det = detectExternalMemorySources();
    const { sourceLabel, tables } = readExternalTables(cfg.source || 'auto');
    const selected = Array.isArray(cfg.selectedTables) ? cfg.selectedTables : [];

    const wrap = document.createElement('div');
    wrap.className = 'stbs-msync-wrap';
    wrap.innerHTML = `
        <div class="stbs-row" style="gap:6px; flex-wrap:wrap;">
            <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ms-sync-all">同步全部资料</button>
                <button type="button" class="stbs-flag-chip ${cfg.autoSync !== false ? 'is-on' : ''}" id="stbs-ms-auto" title="数据库或表格更新时自动同步（零轮询）"><i></i>自动同步</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ms-toggle">${syncPanelOpen ? '收起规则 ▴' : '同步规则 ▾'}</button>
            </div>
            <span class="stbs-muted" id="stbs-ms-stat">${det.shujuku || det.gaigai ? `已连接 · ${escapeHtml(sourceLabel)}` : '未检测到数据库/记忆表格'}</span>
        </div>
        <div class="stbs-msync-panel" style="display:${syncPanelOpen ? 'flex' : 'none'};"></div>
    `;
    host.appendChild(wrap);

    const statEl = wrap.querySelector('#stbs-ms-stat');
    wrap.querySelector('#stbs-ms-auto').onclick = () => {
        cfg.autoSync = cfg.autoSync === false;
        saveSettings(); renderModalContent();
    };
    wrap.querySelector('#stbs-ms-toggle').onclick = () => {
        syncPanelOpen = !syncPanelOpen;
        renderModalContent();
    };
    wrap.querySelector('#stbs-ms-sync-all').onclick = () => {
        const res = syncExternalCharacterInfo({ force: true });
        if (!res.ok) {
            statEl.textContent = res.reason || '同步失败';
            notify(res.reason || '同步失败', 'warning');
            return;
        }
        const msg = `已同步 ${res.updated} 人${res.created ? `（新建 ${res.created} 人）` : ''}`;
        statEl.textContent = `${res.sourceLabel} · ${msg}`;
        if (res.genderChanged || res.created > 0) onRerenderAll();
        renderModalContent();
    };

    if (!syncPanelOpen) return;

    const panel = wrap.querySelector('.stbs-msync-panel');
    const allCols = Array.from(new Set(tables.flatMap((t) => t.headers || []).map((c) => String(c || '').replace(/^[#＃]+/, '').trim()).filter(Boolean)));
    panel.innerHTML = `
        <div class="stbs-row">
            <span class="stbs-muted" style="font-size:11.5px;">数据源</span>
            <div class="stbs-pills">
                ${[['auto', '自动'], ['shujuku', `龙血数据库${det.shujuku ? ' ●' : ''}`], ['gaigai', `柚月表格${det.gaigai ? ' ●' : ''}`]].map(([k, lb]) => `<button type="button" class="stbs-pill stbs-ms-src ${(cfg.source || 'auto') === k ? 'active' : ''}" data-src="${k}">${lb}</button>`).join('')}
            </div>
        </div>
        <label class="stbs-switch"><input type="checkbox" id="stbs-ms-autocreate" ${cfg.autoCreateChars ? 'checked' : ''} /> 同步时为表内新人物自动建档</label>
        <div style="display:flex; flex-direction:column; gap:5px;">
            <span class="stbs-muted" style="font-size:11.5px;">目标表格（不选则按关键词自动识别）</span>
            ${tables.length > 0 ? `<div style="display:flex; gap:5px; flex-wrap:wrap;">${tables.map((t) => `<button type="button" class="stbs-pill stbs-ms-tbl ${selected.includes(t.name) ? 'active' : ''}" data-t="${escapeHtml(t.name)}">${escapeHtml(t.name)} (${t.rows.length})</button>`).join('')}</div>` : '<span class="stbs-muted">当前会话未读取到表格，可配置自动识别关键词</span>'}
            <input class="stbs-input" id="stbs-ms-tkw" placeholder="自动识别表名关键词（逗号分隔）" value="${escapeHtml(cfg.tableKeywords || '')}" />
        </div>
        <div style="display:flex; flex-direction:column; gap:5px;">
            <div class="stbs-row">
                <span class="stbs-muted" style="font-size:11.5px;">字段列识别关键词（逗号分隔）</span>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ms-reset-rules">恢复默认</button>
            </div>
            ${allCols.length > 0 ? `<div class="stbs-muted" style="font-size:10.5px;">当前表列名：${escapeHtml(allCols.slice(0, 18).join('、'))}</div>` : ''}
            <div class="stbs-grid-2" style="gap:5px;">
                <label class="stbs-st-field"><span class="stbs-st-lb">姓名列</span><input class="stbs-input stbs-ms-fr" data-k="name" value="${escapeHtml(cfg.fieldRules.name || '')}" /></label>
                <label class="stbs-st-field"><span class="stbs-st-lb">性别列</span><input class="stbs-input stbs-ms-fr" data-k="gender" value="${escapeHtml(cfg.fieldRules.gender || '')}" /></label>
                <label class="stbs-st-field"><span class="stbs-st-lb">年龄与身份</span><input class="stbs-input stbs-ms-fr" data-k="identity" value="${escapeHtml(cfg.fieldRules.identity || '')}" /></label>
                <label class="stbs-st-field"><span class="stbs-st-lb">外貌与衣着</span><input class="stbs-input stbs-ms-fr" data-k="appearance" value="${escapeHtml(cfg.fieldRules.appearance || '')}" /></label>
            </div>
            <label class="stbs-st-field"><span class="stbs-st-lb">性格与状态</span><input class="stbs-input stbs-ms-fr" data-k="note" value="${escapeHtml(cfg.fieldRules.note || '')}" /></label>
        </div>
    `;

    panel.querySelectorAll('.stbs-ms-src').forEach((b) => { b.onclick = () => { cfg.source = b.dataset.src; saveSettings(); renderModalContent(); }; });
    panel.querySelector('#stbs-ms-autocreate').onchange = (e) => { cfg.autoCreateChars = e.target.checked; saveSettings(); };
    panel.querySelectorAll('.stbs-ms-tbl').forEach((b) => {
        b.onclick = () => {
            const set = new Set(cfg.selectedTables || []);
            if (set.has(b.dataset.t)) set.delete(b.dataset.t); else set.add(b.dataset.t);
            cfg.selectedTables = Array.from(set);
            saveSettings(); renderModalContent();
        };
    });
    panel.querySelector('#stbs-ms-tkw').onchange = (e) => { cfg.tableKeywords = e.target.value.trim(); saveSettings(); };
    panel.querySelectorAll('.stbs-ms-fr').forEach((inp) => { inp.onchange = () => { cfg.fieldRules[inp.dataset.k] = inp.value.trim(); saveSettings(); }; });
    panel.querySelector('#stbs-ms-reset-rules').onclick = () => {
        cfg.selectedTables = [];
        cfg.tableKeywords = '人物,角色,档案,主角,NPC,状态';
        cfg.fieldRules = { ...DEFAULT_FIELD_RULES };
        saveSettings(); renderModalContent();
    };
}
