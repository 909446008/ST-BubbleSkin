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
    synthesizeMoodColorsFromHex,
} from './palettes.js';
import {
    ICONIFY_COLLECTIONS,
    resolveMoodIcon,
    createMoodIconElement,
    normalizeIconMoodKey,
} from './mood-icons.js';
import { openMoodIconPicker } from './ui-mood-icon-picker.js';
import { WB_ICO, wbSegHtml, wbMoreHtml, wbHeadHtml, wbEmptyTextHtml, createWbListInspectorShell, wbGuardScroll } from './ui-wb-kit.js';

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

function cssColorToHex(val, fallback = '#8b5cf6') {
    const raw = String(val || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(raw)) return raw;
    if (/^#[0-9a-f]{3}$/i.test(raw)) return '#' + raw.slice(1).split('').map((ch) => ch + ch).join('');
    const m = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
        const hex = (x) => Math.max(0, Math.min(255, Number(x) || 0)).toString(16).padStart(2, '0');
        return '#' + hex(m[1]) + hex(m[2]) + hex(m[3]);
    }
    return fallback;
}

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
            <div class="wbv-tabs" style="padding:10px 10px 4px;"><span class="wbv-note">心情色标</span></div>
            <div class="wbv-list" id="wbv-mood-side-list"></div>
            <div class="wbv-foot"><span class="wbv-note" id="wbv-mood-side-stat"></span></div>
        </aside>
        <section class="wbv-main" id="wbv-mood-main"></section>
    `;
    host.appendChild(root);
    const shell = createWbListInspectorShell({
        root, host, view, paint: () => paint(), roKey: '__wbvMoodRO',
        resetOnNarrow: () => { view.narrowDetail = false; },
    });
    shell.mount();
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
        const list = buckets();
        curBucket();
        const customCount = Object.keys(s.moodOverrides || {}).length;
        wbGuardScroll(sideListEl);
        const navItem = (id, title, sub, on) => `<button type="button" class="wbv-item wbv-nav-row ${on ? 'is-sel' : ''}" data-mo-nav="${id}">
            <span class="wbv-item-txt"><b class="wbv-item-name">${title}</b><small class="wbv-item-sub">${sub}</small></span>
        </button>`;
        sideListEl.innerHTML = `
            <div class="wbv-side-sec-t">设置</div>
            ${navItem('display', '展示设置', '展示方式 · 形状模式 · 图标源', view.tab === 'display')}
            ${navItem('mapping', '自定义映射', `已记录 ${customCount} 个词`, view.tab === 'mapping')}
            <div class="wbv-side-sec-t">情绪色系<span class="wbv-side-sec-n">${list.length}</span></div>
            ${list.map((b) => `<div class="wbv-item ${view.tab === 'buckets' && view.bucketId === b.id ? 'is-sel' : ''}" data-bid="${b.id}">
                <span class="wbv-item-txt">
                    <b class="wbv-item-name">${escapeHtml(b.name)}${b.isBuiltin ? '' : '<em class="wbch-tag">自建</em>'}</b>
                    <small class="wbv-item-sub">${escapeHtml((b.keywords || []).slice(0, 4).join('、') || '自定义情绪')}</small>
                </span>
                <span data-chip></span>
            </div>`).join('')}
        `;
        sideListEl.querySelectorAll('[data-mo-nav]').forEach((el) => {
            el.onclick = () => { view.tab = el.dataset.moNav; view.moreOpen = false; view.narrowDetail = true; paint(); };
        });
        sideListEl.querySelectorAll('[data-bid]').forEach((row) => {
            const b = list.find((x) => x.id === row.dataset.bid);
            if (b) row.querySelector('[data-chip]').innerHTML = bucketChip(b, true);
            row.onclick = () => { view.tab = 'buckets'; view.bucketId = row.dataset.bid; view.editStyleOpen = false; view.moreOpen = false; view.narrowDetail = true; paint(); };
        });
        const statEl = root.querySelector('#wbv-mood-side-stat');
        if (statEl) {
            if (view.tab === 'buckets') statEl.textContent = `${list.length} 个色系 · ${s.moodStyleMode === 'per_mood' ? '按情绪独立' : '全局统一形态'}`;
            else if (view.tab === 'mapping') statEl.textContent = `图标预设：${s.moodIconPreset === 'emoji' ? '表情' : '物象'}`;
            else statEl.textContent = '';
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
            ${wbHeadHtml({ back: true, name: '<b>情绪展示</b>', sub: '心情色标在气泡里的呈现方式' })}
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
                </div>` : '<div class="wbv-note">各情绪色系的形状、配色、图标与细分词，在「色系」页选中色系后直接调整。</div>'}
            </div>
        `;
        mainEl.querySelector('[data-act="back"]')?.addEventListener('click', () => { view.narrowDetail = false; paint(); });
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
            ${wbHeadHtml({ back: true, name: `<b>自定义映射</b><em class="wbch-tag">${entries.length} 条</em>`, sub: '把心情词固定归到某个情绪色系，优先于关键词匹配' })}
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
                r.querySelector('[data-ico]').onclick = (ev) => openMoodIconPicker({
                    anchor: ev.currentTarget,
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
            mapList.innerHTML = wbEmptyTextHtml('暂无匹配的自定义映射');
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
            icoBtn.onclick = (ev) => openMoodIconPicker({
                anchor: ev.currentTarget,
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

        mainEl.querySelector('[data-act="back"]')?.addEventListener('click', () => { view.narrowDetail = false; paint(); });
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
            mainEl.innerHTML = wbEmptyTextHtml('还没有情绪色系');
            return;
        }
        if (view._bkSeen !== b.id) { view._bkSeen = b.id; view.bkTextTouched = { dark: false, light: false }; }
        const c = b[mode] || b.dark || {};
        const accent = /^#[0-9a-f]{6}$/i.test(b.accentHex || '') ? b.accentHex : '#8b5cf6';
        const ico = resolveMoodIcon('', b.id);
        const customWords = Object.entries(s.moodOverrides || {}).filter(([, bid]) => bid === b.id).map(([w]) => w);
        const customSet = new Set(customWords);
        const words = Array.from(new Set([...customWords, ...(b.keywords || [])]));
        const wordOverrides = s.moodWordIcons || {};
        mainEl.innerHTML = `
            ${wbHeadHtml({
                back: true,
                name: `
                        <b>${escapeHtml(b.name)}</b>
                        ${b.isBuiltin ? '<em class="wbch-tag">内置</em>' : '<em class="wbch-tag">自建</em>'}
                        <em class="wbch-tag">${moodMode === 'per_mood' ? '按情绪独立' : '跟随全局形态'}</em>
                    `,
                sub: `${escapeHtml((b.keywords || []).slice(0, 8).join('、') || '自定义情绪')}`,
                acts: `
                    ${wbMoreHtml([
                        { act: 'design', label: 'AI 设计情绪胶囊' },
                        { act: 'new', label: '新建色系' },
                        { act: 'reset', label: '重置情绪样式与图标' },
                        ...(!b.isBuiltin ? [{ act: 'del', label: '删除色系', danger: true }] : []),
                    ], view.moreOpen, 'wbv-mood-more')}
                `,
            })}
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
                    <input class="stbs-input" data-f="cm-kw" placeholder="情绪词（逗号分隔，选填）" style="height:30px; font-size:12px;" autocomplete="off" />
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
                <div class="wbch-sec-t">形态与配色</div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>胶囊形态</span><small>${moodMode === 'per_mood' ? '该色系独立使用此处选的形态' : '当前跟随全局形态，修改后自动转为按情绪独立'}</small></div>
                    <div class="wbv-row-v"><select class="stbs-select" data-f="bk-shape">
                        ${MOOD_SHAPES.map((x) => `<option value="${x.id}" ${b.shape === x.id ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('')}
                    </select></div>
                </div>
                <div class="wbv-actions" style="gap:14px; flex-wrap:wrap;">
                    <label class="wbv-color"><span>主色</span><input type="color" data-f="bk-accent" value="${escapeHtml(accent)}" title="换主色会同时派生浅色与深色两套底色、边框与文字色"></label>
                    <label class="wbv-color"><span>${mode === 'light' ? '浅色文字' : '深色文字'}</span><input type="color" data-f="bk-text" value="${escapeHtml(cssColorToHex(c.text, mode === 'light' ? '#1e293b' : '#eef2ff'))}" title="只改当前模式的文字色"></label>
                </div>
                <div class="wbv-swatches">
                    <span class="wbv-pill"><i class="wbv-swatch" style="background:${escapeHtml(c.bg || '#888')};"></i>底色</span>
                    <span class="wbv-pill"><i class="wbv-swatch" style="background:${escapeHtml(c.border || '#888')};"></i>边框</span>
                    <span class="wbv-pill"><i class="wbv-swatch" style="background:${escapeHtml(c.text || '#888')};"></i>文字</span>
                </div>
                <div class="wbv-note">主色按当前取色自动派生浅色 / 深色两套；文字色可单独改。</div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">图标<span class="wbch-sec-sub">色系兜底图标</span></div>
                <div class="wbv-actions">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="pick-icon"></button>
                    <span class="wbv-note">没单独设置图标的情绪词，都跟随这个图标。</span>
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">细分情绪词<span class="wbch-sec-sub">${words.length} 个 · 点词可单独换图标</span></div>
                <div class="wbv-chip-row" id="wbv-bk-words">
                    ${words.length ? words.map((w) => {
                        const nk = normalizeIconMoodKey(w);
                        const hasOv = Boolean(wordOverrides[nk]);
                        return `<span class="wbv-word ${hasOv ? 'is-custom' : ''}" data-word="${escapeHtml(w)}" title="点击设置「${escapeHtml(w)}」的专属图标">
                            <span class="wbv-word-txt">${escapeHtml(w)}</span>
                            ${customSet.has(w) ? `<button type="button" class="wbv-word-del" title="移除「${escapeHtml(w)}」">×</button>` : ''}
                        </span>`;
                    }).join('') : '<span class="wbv-note">还没有细分词，可在下方添加</span>'}
                </div>
                <div class="wbv-actions" style="flex-wrap:nowrap;">
                    <input class="stbs-input" data-f="bk-newword" placeholder="添加细分情绪词（如：醋意），回车确认" style="flex:1; min-width:0; height:30px; font-size:12px;" autocomplete="off" />
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="add-word">添加</button>
                </div>
                <div class="wbv-note">小类（细分词）优先、大类（色系）兜底：这里只影响图标；识别归类仍看「映射」里的词。</div>
            </div>
        `;

        // 色系兜底图标按钮
        const icoBtn = mainEl.querySelector('[data-act="pick-icon"]');
        icoBtn.appendChild(createMoodIconElement(ico, b.name));
        icoBtn.appendChild(document.createTextNode(' 更换图标'));
        icoBtn.onclick = (ev) => openMoodIconPicker({
            anchor: ev.currentTarget,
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

        // 形态
        const shapeSel = mainEl.querySelector('[data-f="bk-shape"]');
        if (shapeSel) shapeSel.onchange = () => {
            saveMoodBucketStyle(b.id, { shape: shapeSel.value });
            const cur = getSettings();
            cur.moodStyleMode = 'per_mood';
            saveSettings(); onRerenderAll(); paint();
        };
        // 主色：派生深浅两套，已手改的文字色保留
        const accentInp = mainEl.querySelector('[data-f="bk-accent"]');
        if (accentInp) accentInp.onchange = () => {
            const val = /^#[0-9a-f]{6}$/i.test(accentInp.value) ? accentInp.value : '#8b5cf6';
            const synth = synthesizeMoodColorsFromHex(val);
            const patch = { accentHex: val, dark: { ...synth.dark }, light: { ...synth.light } };
            if (view.bkTextTouched?.dark) patch.dark.text = (b.dark || {}).text || synth.dark.text;
            if (view.bkTextTouched?.light) patch.light.text = (b.light || {}).text || synth.light.text;
            saveMoodBucketStyle(b.id, patch);
            saveSettings(); onRerenderAll(); paint();
        };
        // 当前模式文字色
        const textInp = mainEl.querySelector('[data-f="bk-text"]');
        if (textInp) textInp.onchange = () => {
            if (!view.bkTextTouched) view.bkTextTouched = { dark: false, light: false };
            view.bkTextTouched[mode] = true;
            saveMoodBucketStyle(b.id, { [mode]: { ...(b[mode] || {}), text: textInp.value } });
            saveSettings(); onRerenderAll(); paint();
        };
        // 细分词：点词换图标 / 自建词可删
        mainEl.querySelectorAll('#wbv-bk-words [data-word]').forEach((chip) => {
            const w = chip.dataset.word;
            const nk = normalizeIconMoodKey(w);
            const txtEl = chip.querySelector('.wbv-word-txt');
            try { chip.insertBefore(createMoodIconElement(resolveMoodIcon(w, b.id), w), txtEl || chip.firstChild); } catch { /* ignore */ }
            const delBtn = chip.querySelector('.wbv-word-del');
            if (delBtn) delBtn.onclick = (e) => {
                e.stopPropagation();
                bindSoftConfirm(delBtn, () => {
                    const cur = getSettings();
                    if (cur.moodOverrides) delete cur.moodOverrides[w];
                    if (cur.moodWordIcons) delete cur.moodWordIcons[nk];
                    saveSettings(); onRerenderAll(); paint();
                }, { confirmText: `移除「${w}」？` });
            };
            chip.onclick = (e) => {
                if (e.target.closest('.wbv-word-del')) return;
                openMoodIconPicker({
                    anchor: chip,
                    currentIcon: getSettings().moodWordIcons?.[nk] || '',
                    title: `细分词图标 · ${w}`,
                    notify,
                    onPick: (v) => {
                        const cur = getSettings();
                        if (!cur.moodWordIcons) cur.moodWordIcons = {};
                        cur.moodWordIcons[nk] = v;
                        saveSettings(); onRerenderAll(); paint();
                    },
                    onReset: () => {
                        const cur = getSettings();
                        if (cur.moodWordIcons) delete cur.moodWordIcons[nk];
                        saveSettings(); onRerenderAll(); paint();
                    },
                });
            };
        });
        // 添加细分词
        const addWordFn = () => {
            const inp = mainEl.querySelector('[data-f="bk-newword"]');
            const w = normalizeMood(inp?.value || '');
            if (!w) return;
            const cur = getSettings();
            if (!cur.moodOverrides) cur.moodOverrides = {};
            cur.moodOverrides[w] = b.id;
            saveSettings(); onRerenderAll(); paint();
        };
        const newWordInp = mainEl.querySelector('[data-f="bk-newword"]');
        if (newWordInp) newWordInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addWordFn(); } };

        const handlers = {
            back: () => { view.narrowDetail = false; view.moreOpen = false; paint(); },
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
            'add-word': () => { addWordFn(); },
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
        const { narrow } = shell.begin();
        shell.end(narrow, narrow && view.narrowDetail);
        paintSide();
        paintMain();
    }

    paint();
}
