/**
 * ST-BubbleSkin · 工作台「心情」App 视图（P2b，D22 跨域两半合一 + 列表-检查器）
 * 左栏分段：显示（展示方式 / 图标源 / 全局形态）· 映射（自定义词与 AI 分桶）· 色系（列表）
 * 右栏：对应分段的设置；色系分段为「列表 → 检查器」结构
 * 写回复用 palettes.js（色系数据 / AI 分类与设计）与 mood-icons.js / 旧弹窗
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import {
    MOOD_SHAPES,
    getMoodBuckets,
    getEffectiveMoodShape,
    normalizeMood,
    createCustomMoodBucket,
    deleteCustomMoodBucket,
    saveMoodBucketStyle,
    resetMoodBucketStyles,
    classifyMoodsWithAI,
    designMoodBucketsWithAI,
} from './palettes.js';
import {
    ICONIFY_COLLECTIONS,
    resolveMoodIcon,
    createMoodIconElement,
    normalizeIconMoodKey,
} from './mood-icons.js';
import { openMoodIconPicker } from './ui-mood-icon-picker.js';
import { openMoodBucketEditorModal } from './ui-mood-editor.js';
import { WB_ICO, wbSegHtml, wbMoreHtml } from './ui-wb-kit.js';
import { attachWbSideResizer } from './ui-wb-kit.js';

const view = {
    tab: 'display',        // display | mapping | buckets
    bucketId: '',
    mapQ: '',
    mapFilter: '',
    mapWord: '',
    mapBucketId: '',
    aiStatus: '',
    aiDrafts: [],
    designOpen: false,
    createOpen: false,
    editStyleOpen: false,
    moreOpen: false,
    narrowDetail: false,
};

const TABS = [
    ['display', '显示', '展示方式与全局形态'],
    ['mapping', '映射', '自定义心情词与 AI 分桶'],
    ['buckets', '色系', '情绪色系与图标'],
];

export function renderWorkbenchMoodView(host, props = {}) {
    if (!host) return;
    const {
        mode = 'dark',
        notify = () => {},
        onRerenderAll = () => {},
    } = props;

    host.innerHTML = '';
    host.classList.add('has-wbv');
    const root = document.createElement('div');
    root.className = 'wbv';
    root.innerHTML = `
        <aside class="wbv-side">
            <div class="wbv-tabs" style="padding:10px 10px 6px;"><span class="wbv-note">心情色标</span></div>
            <div class="wbv-seg" id="wbv-mood-seg" style="margin:0 10px 8px; align-self:flex-start;"></div>
            <div class="wbv-list" id="wbv-mood-side-list"></div>
            <div class="wbv-foot"><span class="wbv-note" id="wbv-mood-side-stat"></span></div>
        </aside>
        <section class="wbv-main" id="wbv-mood-main"></section>
    `;
    host.appendChild(root);
    attachWbSideResizer(root);
    const segEl = root.querySelector('#wbv-mood-seg');
    const sideListEl = root.querySelector('#wbv-mood-side-list');
    const mainEl = root.querySelector('#wbv-mood-main');

    const buckets = () => getMoodBuckets();
    const curBucket = () => {
        const list = buckets();
        if (!view.bucketId || !list.some((b) => b.id === view.bucketId)) view.bucketId = list[0]?.id || '';
        return list.find((b) => b.id === view.bucketId) || list[0] || null;
    };

    function bucketChip(b, small = false) {
        const c = b[mode] || b.dark || {};
        const sh = getEffectiveMoodShape(b);
        return `<span class="stbs-mood stbs-ms-${escapeHtml(sh)}" style="--stbs-mood-bg:${escapeHtml(c.bg || '')};--stbs-mood-border:${escapeHtml(c.border || '')};--stbs-mood-text:${escapeHtml(c.text || '')}; font-size:${small ? '10.5px' : '12px'};">${escapeHtml(b.name)}</span>`;
    }

    function paintSide() {
        const s = getSettings();
        segEl.innerHTML = wbSegHtml(TABS.map(([id, label]) => [id, label]), view.tab, 'data-tab');
        segEl.querySelectorAll('[data-tab]').forEach((b) => {
            b.onclick = () => { view.tab = b.dataset.tab; view.moreOpen = false; view.narrowDetail = false; paint(); };
        });
        sideListEl.innerHTML = '';
        const statEl = root.querySelector('#wbv-mood-side-stat');
        if (view.tab === 'buckets') {
            const list = buckets();
            curBucket();
            list.forEach((b) => {
                const row = document.createElement('div');
                row.className = `wbv-item ${view.bucketId === b.id ? 'is-sel' : ''}`;
                row.dataset.bid = b.id;
                row.innerHTML = `
                    <span class="wbv-item-txt">
                        <b class="wbv-item-name">${escapeHtml(b.name)}${b.isBuiltin ? '' : '<em class="wbch-tag">自建</em>'}</b>
                        <small class="wbv-item-sub">${escapeHtml((b.keywords || []).slice(0, 4).join('、') || '自定义情绪')}</small>
                    </span>
                    <span data-chip></span>
                `;
                row.querySelector('[data-chip]').innerHTML = bucketChip(b, true);
                row.onclick = () => { view.bucketId = b.id; view.editStyleOpen = false; view.moreOpen = false; view.narrowDetail = true; paint(); };
                sideListEl.appendChild(row);
            });
            statEl.textContent = `${list.length} 个色系 · ${s.moodStyleMode === 'per_mood' ? '按情绪独立' : '全局统一形态'}`;
        } else if (view.tab === 'mapping') {
            const count = Object.keys(s.moodOverrides || {}).length;
            sideListEl.innerHTML = `<div class="wbch-empty-inline" style="text-align:left; padding:8px 8px; line-height:1.6;">已记录 <b>${count}</b> 个自定义心情词。<br>在右侧添加新词、运行 AI 分桶，或管理现有映射。</div>`;
            statEl.textContent = `图标预设：${s.moodIconPreset === 'emoji' ? '表情' : '物象'}`;
        } else {
            const disp = { both: '图标与文字', badge: '仅文字', icon: '仅图标' }[s.moodDisplayMode || 'both'] || '图标与文字';
            sideListEl.innerHTML = `<div class="wbch-empty-inline" style="text-align:left; padding:8px 8px; line-height:1.6;">展示方式：<b>${disp}</b><br>全局形态：<b>${escapeHtml(MOOD_SHAPES.find((x) => x.id === (s.moodGlobalShape || 'pill'))?.name || '胶囊')}</b></div>`;
            statEl.textContent = '';
        }
    }

    function paintMain() {
        mainEl.innerHTML = '';
        if (view.tab === 'display') paintDisplay();
        else if (view.tab === 'mapping') paintMapping();
        else paintBuckets();
    }

    // ---------------- 显示 ----------------
    function paintDisplay() {
        const s = getSettings();
        const dispMode = s.moodDisplayMode || 'both';
        const iconPreset = s.moodIconPreset === 'emoji' ? 'emoji' : 'symbolic';
        const aiIconSrc = s.moodAiIconSource || 'emoji';
        const moodMode = s.moodStyleMode || 'global';
        const gShape = s.moodGlobalShape || 'pill';
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt"><div class="wbch-head-name"><b>情绪展示</b></div><div class="wbch-head-sub">心情色标在气泡里的呈现方式</div></div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">展示方式</div>
                ${wbSegHtml([['both', '图标与文字'], ['badge', '仅文字'], ['icon', '仅图标']], dispMode, 'data-disp')}
                <div class="wbv-note">与旧面板一致：文字是情绪色胶囊，图标按「物象 / 表情」预设挑一个。</div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">图标预设</div>
                ${wbSegHtml([['symbolic', '物象'], ['emoji', '表情']], iconPreset, 'data-preset')}
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">AI 图标源<span class="wbch-sec-sub">AI 分桶与设计时优先采用</span></div>
                <select class="stbs-select" data-f="aiSrc" style="max-width:240px; height:30px; font-size:12px;">
                    <option value="emoji" ${aiIconSrc === 'emoji' ? 'selected' : ''}>表情 / 符号</option>
                    ${ICONIFY_COLLECTIONS.map((c) => `<option value="${escapeHtml(c.id)}" ${aiIconSrc === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
                </select>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">形状模式</div>
                ${wbSegHtml([['global', '全局统一形态'], ['per_mood', '按情绪独立']], moodMode, 'data-msm')}
                ${moodMode === 'global' ? `
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>全局形态</span><small>所有情绪色系共用同一种外形</small></div>
                    <div class="wbv-row-v"><select class="stbs-select" data-f="gshape">
                        ${MOOD_SHAPES.map((sh) => `<option value="${sh.id}" ${gShape === sh.id ? 'selected' : ''}>${escapeHtml(sh.name)}</option>`).join('')}
                    </select></div>
                </div>` : '<div class="wbv-note">各情绪色系的形状由「色系」页里的「编辑样式」单独设置。</div>'}
            </div>
        `;
        mainEl.querySelectorAll('[data-disp]').forEach((b) => {
            b.onclick = () => { getSettings().moodDisplayMode = b.dataset.disp; saveSettings(); onRerenderAll(); paint(); };
        });
        mainEl.querySelectorAll('[data-preset]').forEach((b) => {
            b.onclick = () => { getSettings().moodIconPreset = b.dataset.preset; saveSettings(); onRerenderAll(); paint(); };
        });
        const srcSel = mainEl.querySelector('[data-f="aiSrc"]');
        srcSel.onchange = () => { getSettings().moodAiIconSource = srcSel.value; saveSettings(); };
        mainEl.querySelectorAll('[data-msm]').forEach((b) => {
            b.onclick = () => { getSettings().moodStyleMode = b.dataset.msm; saveSettings(); onRerenderAll(); paint(); };
        });
        const gs = mainEl.querySelector('[data-f="gshape"]');
        if (gs) gs.onchange = () => { getSettings().moodGlobalShape = gs.value; saveSettings(); onRerenderAll(); paint(); };
    }

    // ---------------- 映射 ----------------
    function paintMapping() {
        const s = getSettings();
        const list = buckets();
        const entries = Object.entries(s.moodOverrides || {});
        const q = view.mapQ.trim().toLowerCase();
        const shown = entries.filter(([w, bid]) => {
            if (view.mapFilter && bid !== view.mapFilter) return false;
            if (q && !w.toLowerCase().includes(q)) return false;
            return true;
        });
        if (!view.mapBucketId || !list.some((b) => b.id === view.mapBucketId)) view.mapBucketId = list[0]?.id || '';
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt"><div class="wbch-head-name"><b>自定义映射</b><em class="wbch-tag">${entries.length} 条</em></div><div class="wbch-head-sub">把心情词固定归到某个情绪色系，优先于关键词匹配</div></div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">添加映射</div>
                <div class="wbv-actions" style="flex-wrap:nowrap;">
                    <input class="stbs-input" data-f="word" placeholder="输入单个或多个心情词（逗号/顿号分隔）" value="${escapeHtml(view.mapWord)}" style="flex:1; min-width:0; height:30px; font-size:12px;" autocomplete="off" />
                    <select class="stbs-select" data-f="bucket" style="width:auto; height:30px; font-size:12px;">
                        ${list.map((b) => `<option value="${escapeHtml(b.id)}" ${view.mapBucketId === b.id ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
                    </select>
                    <button type="button" class="wbch-primary" data-act="add">添加</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="ai" ${view.aiStatus === '分类中…' ? 'disabled' : ''}>AI 分桶</button>
                </div>
                <div class="wbv-note" id="wbv-mood-ai-status">${escapeHtml(view.aiStatus)}</div>
                <div id="wbv-mood-ai-draft" style="display:${view.aiDrafts.length ? 'flex' : 'none'}; flex-direction:column; gap:6px;"></div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">现有映射<span class="wbch-sec-sub">显示 ${shown.length} / ${entries.length}</span></div>
                <div class="wbv-actions" style="flex-wrap:nowrap;">
                    <input class="stbs-input" data-f="mapq" placeholder="搜索心情词…" value="${escapeHtml(view.mapQ)}" style="flex:1; min-width:0; height:30px; font-size:12px;" autocomplete="off" />
                    <select class="stbs-select" data-f="mapfilter" style="width:auto; height:30px; font-size:12px;">
                        <option value="">全部色系</option>
                        ${list.map((b) => `<option value="${escapeHtml(b.id)}" ${view.mapFilter === b.id ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
                    </select>
                </div>
                <div style="display:flex; flex-direction:column; gap:4px;" id="wbv-mood-map-list"></div>
            </div>
        `;
        const wordEl = mainEl.querySelector('[data-f="word"]');
        wordEl.oninput = () => { view.mapWord = wordEl.value; };
        wordEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); mainEl.querySelector('[data-act="add"]')?.click(); } };
        const bSel = mainEl.querySelector('[data-f="bucket"]');
        bSel.onchange = () => { view.mapBucketId = bSel.value; };

        mainEl.querySelector('[data-act="add"]').onclick = () => {
            const raw = view.mapWord;
            const words = raw.split(/[,，、;；|\r\n]+/).map((x) => normalizeMood(x)).filter(Boolean);
            if (words.length === 0) return notify('请输入心情词', 'warning');
            const bid = bSel.value;
            const cur = getSettings();
            if (!cur.moodOverrides) cur.moodOverrides = {};
            words.forEach((w) => { cur.moodOverrides[w] = bid; });
            saveSettings(); onRerenderAll();
            view.mapWord = '';
            paint();
        };
        mainEl.querySelector('[data-act="ai"]').onclick = async (e) => {
            const btn = e.currentTarget;
            view.aiStatus = '分类中…';
            const st = mainEl.querySelector('#wbv-mood-ai-status');
            if (st) st.textContent = '分类中…';
            btn.disabled = true;
            try {
                view.aiDrafts = await classifyMoodsWithAI(view.mapWord);
                view.aiStatus = '';
            } catch (err) {
                view.aiStatus = `分类失败：${err.message}`;
            }
            paint();
        };

        // AI 草稿
        const draftBox = mainEl.querySelector('#wbv-mood-ai-draft');
        if (view.aiDrafts.length) {
            draftBox.style.display = 'flex';
            draftBox.innerHTML = `
                <div class="wbv-card" style="border-color:var(--wb-accent-line);">
                    <div class="wbv-card-t"><span>AI 分桶结果（可调整）</span>
                        <span class="wbv-actions"><button type="button" class="stbs-btn stbs-btn-sm" data-act="ai-apply">确认应用</button><button type="button" class="stbs-btn stbs-btn-sm" data-act="ai-clear">取消</button></span>
                    </div>
                    <div style="display:flex; flex-direction:column; gap:4px;" id="wbv-mood-ai-rows"></div>
                </div>
            `;
            const rowsBox = draftBox.querySelector('#wbv-mood-ai-rows');
            view.aiDrafts.forEach((it, idx) => {
                const r = document.createElement('div');
                r.className = 'wbv-actions';
                r.style.flexWrap = 'nowrap';
                r.innerHTML = `
                    <button type="button" class="wbv-iconbtn" data-ico title="点击修改图标"></button>
                    <b style="flex:1; min-width:0; font-size:12px;">${escapeHtml(it.word)}</b>
                    <select class="stbs-select" data-draft-b style="width:auto; height:28px; font-size:12px;">
                        ${list.map((b) => `<option value="${escapeHtml(b.id)}" ${it.bucketId === b.id ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
                    </select>
                `;
                r.querySelector('[data-ico]').appendChild(createMoodIconElement(it.icon || resolveMoodIcon(it.word, it.bucketId), it.word));
                r.querySelector('[data-ico]').onclick = () => openMoodIconPicker({
                    currentIcon: it.icon || '',
                    title: `选择图标 · ${it.word}`,
                    notify,
                    onPick: (v) => { view.aiDrafts[idx].icon = v; paintMain(); },
                });
                r.querySelector('[data-draft-b]').onchange = (e) => { view.aiDrafts[idx].bucketId = e.target.value; };
                rowsBox.appendChild(r);
            });
            draftBox.querySelector('[data-act="ai-clear"]').onclick = () => { view.aiDrafts = []; paint(); };
            draftBox.querySelector('[data-act="ai-apply"]').onclick = () => {
                const cur = getSettings();
                if (!cur.moodOverrides) cur.moodOverrides = {};
                if (!cur.moodWordIcons) cur.moodWordIcons = {};
                view.aiDrafts.forEach((it) => {
                    cur.moodOverrides[it.word] = it.bucketId;
                    const nk = normalizeIconMoodKey(it.word);
                    if (nk && it.icon) cur.moodWordIcons[nk] = it.icon;
                });
                const count = view.aiDrafts.length;
                view.aiDrafts = [];
                view.mapWord = '';
                saveSettings(); onRerenderAll(); paint();
                notify(`已应用 ${count} 条映射与图标`, 'success');
            };
        }

        // 映射列表
        const mapList = mainEl.querySelector('#wbv-mood-map-list');
        if (!shown.length) {
            mapList.innerHTML = '<div class="wbv-empty">暂无匹配的自定义映射</div>';
        }
        shown.forEach(([word, bid]) => {
            const b = list.find((x) => x.id === bid);
            const c = b ? (b[mode] || b.dark) : null;
            const nk = normalizeIconMoodKey(word);
            const row = document.createElement('div');
            row.className = 'wbv-list-row';
            if (c?.border) row.style.borderColor = c.border;
            row.innerHTML = `
                <button type="button" class="wbv-iconbtn" data-ico title="修改图标"></button>
                <span style="flex:1; min-width:0; display:flex; flex-direction:column; gap:1px;">
                    <b style="font-size:12px; color:var(--stbs-ui-title);">${escapeHtml(word)}</b>
                    <small class="wbv-note">${escapeHtml(b ? b.name : bid)}</small>
                </span>
                <button type="button" class="wbv-iconbtn wbv-danger" data-del title="删除映射">×</button>
            `;
            row.querySelector('[data-ico]').appendChild(createMoodIconElement(resolveMoodIcon(word, bid), word));
            const icoBtn = row.querySelector('[data-ico]');
            if (c?.text) icoBtn.style.color = c.text;
            icoBtn.onclick = () => openMoodIconPicker({
                currentIcon: getSettings().moodWordIcons?.[nk] || '',
                title: `设置图标 · ${word}`,
                notify,
                onPick: (v) => {
                    const cur = getSettings();
                    if (!cur.moodWordIcons) cur.moodWordIcons = {};
                    cur.moodWordIcons[nk] = v;
                    saveSettings(); onRerenderAll(); paintMain();
                },
                onReset: () => {
                    const cur = getSettings();
                    if (cur.moodWordIcons) delete cur.moodWordIcons[nk];
                    saveSettings(); onRerenderAll(); paintMain();
                },
            });
            row.querySelector('[data-del]').onclick = (e) => {
                bindSoftConfirm(e.currentTarget, () => {
                    const cur = getSettings();
                    delete cur.moodOverrides[word];
                    if (cur.moodWordIcons) delete cur.moodWordIcons[nk];
                    saveSettings(); onRerenderAll(); paint();
                });
            };
            mapList.appendChild(row);
        });

        const mapQ = mainEl.querySelector('[data-f="mapq"]');
        mapQ.onchange = () => { view.mapQ = mapQ.value; paintMain(); };
        mapQ.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); view.mapQ = mapQ.value; paintMain(); } };
        const mapFilter = mainEl.querySelector('[data-f="mapfilter"]');
        mapFilter.onchange = () => { view.mapFilter = mapFilter.value; paintMain(); };
    }

    // ---------------- 色系 ----------------
    function paintBuckets() {
        const s = getSettings();
        const b = curBucket();
        const moodMode = s.moodStyleMode || 'global';
        if (!b) {
            mainEl.innerHTML = '<div class="wbv-empty">还没有情绪色系</div>';
            return;
        }
        const c = b[mode] || b.dark || {};
        const sh = getEffectiveMoodShape(b);
        const bIco = resolveMoodIcon('', b.id);
        const canDesign = true;
        mainEl.innerHTML = `
            <div class="wbch-head">
                <button type="button" class="wbch-back" data-act="back" aria-label="返回列表">${WB_ICO.chevL}</button>
                <div class="wbch-head-txt">
                    <div class="wbch-head-name">
                        <b>${escapeHtml(b.name)}</b>
                        ${b.isBuiltin ? '<em class="wbch-tag">内置</em>' : '<em class="wbch-tag">自建</em>'}
                        <em class="wbch-tag">${moodMode === 'per_mood' ? '按情绪独立' : '跟随全局形态'}</em>
                    </div>
                    <div class="wbch-head-sub">${escapeHtml((b.keywords || []).slice(0, 8).join('、') || '自定义情绪')}</div>
                </div>
                <div class="wbch-head-acts">
                    <button type="button" class="wbch-primary" data-act="edit-style">编辑样式</button>
                    ${wbMoreHtml([
                        { act: 'design', label: 'AI 设计情绪胶囊' },
                        { act: 'new', label: '新建色系' },
                        { act: 'reset', label: '重置情绪样式与图标' },
                        ...(!b.isBuiltin ? [{ act: 'del', label: '删除色系', danger: true }] : []),
                    ], view.moreOpen, 'wbv-mood-more')}
                </div>
            </div>
            ${view.designOpen ? `
            <div class="wbch-sec">
                <div class="wbv-card" style="border-color:var(--wb-accent-line);">
                    <div class="wbv-card-t"><span>AI 设计情绪胶囊</span><button type="button" class="stbs-btn stbs-btn-sm" data-act="design-close">收起</button></div>
                    <input class="stbs-input" data-f="design-req" placeholder="期望风格（选填），如：赛博高对比 / 柔和糖果 / 古风印章" autocomplete="off" />
                    <div class="wbv-actions">
                        <button type="button" class="wbch-primary" data-act="design-run">生成并应用</button>
                        <span class="wbv-note" data-v="design-st"></span>
                    </div>
                </div>
            </div>` : ''}
            ${view.createOpen ? `
            <div class="wbch-sec">
                <div class="wbv-card">
                    <div class="wbv-card-t"><span>新建情绪色系</span><button type="button" class="stbs-btn stbs-btn-sm" data-act="create-close">收起</button></div>
                    <div class="wbv-actions" style="flex-wrap:nowrap;">
                        <input class="stbs-input" data-f="cm-name" placeholder="色系名称，如：微醺" style="flex:1; min-width:0; height:30px; font-size:12px;" autocomplete="off" />
                        <input type="color" data-f="cm-color" value="#d946ef" style="width:38px; height:30px; border:none; background:none; cursor:pointer;" />
                    </div>
                    <input class="stbs-input" data-f="cm-kw" placeholder="触发关键词（逗号分隔，选填）" style="height:30px; font-size:12px;" autocomplete="off" />
                    <div class="wbv-actions">
                        <button type="button" class="wbch-primary" data-act="create-save">保存色系</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" data-act="create-cancel">取消</button>
                    </div>
                </div>
            </div>` : ''}
            <div class="wbch-sec">
                <div class="wbch-sec-t">预览<span class="wbch-sec-sub">${mode === 'light' ? '浅色模式' : '深色模式'}</span></div>
                <div class="wbv-preview" style="flex-direction:column; gap:8px;">
                    ${bucketChip(b)}
                    <span class="wbv-note" style="font-size:10px;">字体色 ${escapeHtml(c.text || '')} · 边框 ${escapeHtml(c.border || '')}</span>
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">图标</div>
                <div class="wbv-actions">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="pick-icon"></button>
                    <span class="wbv-note">点按更换图标，或在图标选择器里重置</span>
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">颜色（${mode === 'light' ? '浅色' : '深色'}）</div>
                <div class="wbv-swatches">
                    <span class="wbv-pill"><i class="wbv-swatch" style="background:${escapeHtml(c.bg || '#888')};"></i>底色</span>
                    <span class="wbv-pill"><i class="wbv-swatch" style="background:${escapeHtml(c.border || '#888')};"></i>边框</span>
                    <span class="wbv-pill"><i class="wbv-swatch" style="background:${escapeHtml(c.text || '#888')};"></i>文字</span>
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">触发关键词<span class="wbch-sec-sub">${(b.keywords || []).length} 个</span></div>
                <div class="wbv-chip-row">
                    ${(b.keywords || []).length ? b.keywords.map((k) => `<span class="wbv-pill">${escapeHtml(k)}</span>`).join('') : '<span class="wbv-note">未设置，靠自定义映射归类</span>'}
                </div>
                <div class="wbv-note">关键词与形状在「编辑样式」里调整；内置色系可改配色与图标。</div>
            </div>
        `;
        const icoBtn = mainEl.querySelector('[data-act="pick-icon"]');
        icoBtn.appendChild(createMoodIconElement(bIco, b.name));
        icoBtn.appendChild(document.createTextNode(` ${bIco?.kind === 'img' ? '更换图标' : '更换图标'}`));
        icoBtn.onclick = () => openMoodIconPicker({
            currentIcon: getSettings().moodBucketIcons?.[b.id] || '',
            title: `图标 · ${b.name}`,
            notify,
            onPick: (v) => {
                const cur = getSettings();
                if (!cur.moodBucketIcons) cur.moodBucketIcons = {};
                cur.moodBucketIcons[b.id] = v;
                saveSettings(); onRerenderAll(); paint();
            },
            onReset: () => {
                const cur = getSettings();
                if (cur.moodBucketIcons) delete cur.moodBucketIcons[b.id];
                saveSettings(); onRerenderAll(); paint();
            },
        });

        const handlers = {
            back: () => { view.narrowDetail = false; view.moreOpen = false; paint(); },
            'edit-style': () => openMoodBucketEditorModal({ bucket: b, mode, notify, onSaved: () => { onRerenderAll(); paint(); } }),
            design: () => { view.moreOpen = false; view.createOpen = false; view.designOpen = !view.designOpen; paint(); },
            'design-close': () => { view.designOpen = false; paint(); },
            'design-run': async (e) => {
                const btn = e.currentTarget;
                const slot = mainEl.querySelector('[data-f="design-req"]');
                const stEl = mainEl.querySelector('[data-v="design-st"]');
                if (stEl) stEl.textContent = '设计中…';
                btn.disabled = true;
                try {
                    const items = await designMoodBucketsWithAI(slot?.value || '');
                    const cur = getSettings();
                    if (!cur.moodBucketIcons) cur.moodBucketIcons = {};
                    items.forEach((it) => {
                        saveMoodBucketStyle(it.id, { shape: it.shape, dark: it.dark, light: it.light });
                        if (it.icon) cur.moodBucketIcons[it.id] = it.icon;
                    });
                    cur.moodStyleMode = 'per_mood';
                    saveSettings(); onRerenderAll();
                    view.designOpen = false;
                    paint();
                    notify(`已应用 ${items.length} 项情绪样式与图标`, 'success');
                } catch (err) {
                    if (stEl) stEl.textContent = `失败：${err.message}`;
                    btn.disabled = false;
                }
            },
            new: () => { view.moreOpen = false; view.designOpen = false; view.createOpen = !view.createOpen; paint(); },
            'create-close': () => { view.createOpen = false; paint(); },
            'create-cancel': () => { view.createOpen = false; paint(); },
            'create-save': () => {
                try {
                    const created = createCustomMoodBucket({
                        name: mainEl.querySelector('[data-f="cm-name"]').value,
                        accentHex: mainEl.querySelector('[data-f="cm-color"]').value,
                        keywords: mainEl.querySelector('[data-f="cm-kw"]').value,
                    });
                    if (created?.id) view.bucketId = created.id;
                    view.createOpen = false;
                    onRerenderAll(); paint();
                    notify('已新增情绪色系', 'success');
                } catch (err) {
                    notify(err.message, 'error');
                }
            },
            reset: () => {
                view.moreOpen = false;
                getSettings().moodBucketIcons = {};
                resetMoodBucketStyles(); onRerenderAll(); paint();
                notify('已重置情绪样式与图标');
            },
            del: (e, el) => {
                bindSoftConfirm(el, () => {
                    deleteCustomMoodBucket(b.id);
                    view.bucketId = '';
                    onRerenderAll(); paint();
                    notify('已删除情绪色系');
                });
            },
        };
        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'more' || act === 'pick-icon') return;
            const fn = handlers[act];
            if (fn) el.onclick = (e) => fn(e, el);
        });
        mainEl.querySelector('#wbv-mood-more-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            view.moreOpen = !view.moreOpen;
            const menu = mainEl.querySelector('#wbv-mood-more');
            if (menu) menu.hidden = !view.moreOpen;
            e.currentTarget.setAttribute('aria-expanded', String(view.moreOpen));
        });
    }

    function paint() {
        const narrow = (root.clientWidth || host.clientWidth || 999) < 560;
        const enteringNarrow = narrow && view._narrow !== true;
        view._narrow = narrow;
        if (enteringNarrow) view.narrowDetail = false;
        root.classList.toggle('is-narrow', narrow);
        const hasSel = view.tab === 'buckets' && narrow && view.narrowDetail;
        root.classList.toggle('has-sel', hasSel);
        paintSide();
        paintMain();
    }

    if (typeof ResizeObserver !== 'undefined') {
        try {
            if (host.__wbvMoodRO) host.__wbvMoodRO.disconnect();
            let last = null;
            const ro = new ResizeObserver(() => {
                const n = (root.clientWidth || 0) < 560;
                if (n === last) return;
                last = n;
                paint();
            });
            ro.observe(root);
            host.__wbvMoodRO = ro;
        } catch { /* ignore */ }
    }
    paint();
}
