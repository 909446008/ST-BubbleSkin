/**
 * ST-BubbleSkin · 角色 -> 心情色标（AI 批量分桶可微调确认 + 自定义情绪色系 + 10 大情绪色系）
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getOverlayRoot } from './overlay-root.js';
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

const ICO_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICO_DEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>';

let aiMoodDrafts = [];

export function renderCharsMoodSub(body, { mode, notify, onRerenderAll, renderModalContent }) {
    const s = getSettings();
    const buckets = getMoodBuckets();
    const overrides = s.moodOverrides || {};
    const dispMode = s.moodDisplayMode || 'both';
    const iconPreset = s.moodIconPreset === 'emoji' ? 'emoji' : 'symbolic';
    const aiIconSrc = s.moodAiIconSource || 'emoji';

    // 0) 情绪展示（紧凑 2 行总控）
    const dispCard = document.createElement('div');
    dispCard.className = 'stbs-card';
    dispCard.innerHTML = `
        <div class="stbs-card-title">
            <span>情绪展示</span>
            <select class="stbs-select" id="stbs-mai-src" style="width:auto; min-width:128px; padding:3px 8px; font-size:12px;" title="AI 分桶与设计时优先采用的图标源">
                <option value="emoji" ${aiIconSrc === 'emoji' ? 'selected' : ''}>AI 图标：表情/符号</option>
                ${ICONIFY_COLLECTIONS.map((c) => `<option value="${escapeHtml(c.id)}" ${aiIconSrc === c.id ? 'selected' : ''}>AI 图标：${escapeHtml(c.name)}</option>`).join('')}
            </select>
        </div>
        <div class="stbs-row" style="gap:8px;">
            <div class="stbs-pills">
                ${[['both', '图标与文字'], ['badge', '仅文字'], ['icon', '仅图标']].map(([k, lb]) => `<button type="button" class="stbs-pill stbs-mdisp-pill ${dispMode === k ? 'active' : ''}" data-m="${k}">${lb}</button>`).join('')}
            </div>
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-mpre-pill ${iconPreset === 'symbolic' ? 'active' : ''}" data-p="symbolic">物象</button>
                <button type="button" class="stbs-pill stbs-mpre-pill ${iconPreset === 'emoji' ? 'active' : ''}" data-p="emoji">表情</button>
            </div>
        </div>
    `;
    body.appendChild(dispCard);
    dispCard.querySelectorAll('.stbs-mdisp-pill').forEach((btn) => {
        btn.onclick = () => { getSettings().moodDisplayMode = btn.dataset.m; saveSettings(); onRerenderAll(); renderModalContent(); };
    });
    dispCard.querySelectorAll('.stbs-mpre-pill').forEach((btn) => {
        btn.onclick = () => { getSettings().moodIconPreset = btn.dataset.p; saveSettings(); onRerenderAll(); renderModalContent(); };
    });
    dispCard.querySelector('#stbs-mai-src').onchange = (e) => {
        getSettings().moodAiIconSource = e.target.value; saveSettings();
    };

    // 1) 手动映射 + AI 批量分桶（默认不铺屏，所有自定义词收纳至「管理映射」紧凑弹窗）
    const entries = Object.entries(overrides);
    const mapCard = document.createElement('div');
    mapCard.className = 'stbs-card';
    mapCard.innerHTML = `
        <div class="stbs-card-title">
            <span>自定义映射</span>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-mood-manage" ${entries.length === 0 ? 'disabled' : ''}>管理映射（${entries.length}）</button>
        </div>
        <div class="stbs-row">
            <input class="stbs-input" id="stbs-mood-word" placeholder="输入单个或多个心情词（逗号/顿号分隔）" style="flex:1; min-width:160px;" />
            <select class="stbs-select" id="stbs-mood-bucket" style="width:auto; min-width:116px;">
                ${buckets.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
            </select>
            <button type="button" class="stbs-btn stbs-btn-primary" id="stbs-mood-add">添加</button>
            <button type="button" class="stbs-btn" id="stbs-mood-ai">AI 分桶</button>
        </div>
        <div id="stbs-mood-ai-status" class="stbs-muted"></div>
        <div id="stbs-mood-ai-draft" style="display:none; flex-direction:column; gap:6px;"></div>
    `;
    body.appendChild(mapCard);

    const statusEl = mapCard.querySelector('#stbs-mood-ai-status');
    const draftBox = mapCard.querySelector('#stbs-mood-ai-draft');

    const paintAiDrafts = () => {
        if (aiMoodDrafts.length === 0) { draftBox.style.display = 'none'; draftBox.innerHTML = ''; return; }
        draftBox.style.display = 'flex';
        draftBox.innerHTML = `
            <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:8px;">
                <div class="stbs-row">
                    <b>AI 分桶结果（可调整）</b>
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-md-apply">确认应用</button>
                        <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-md-clear">取消</button>
                    </div>
                </div>
                <div style="display:flex; flex-direction:column; gap:6px;" id="stbs-md-rows"></div>
            </div>
        `;
        const rowsBox = draftBox.querySelector('#stbs-md-rows');
        aiMoodDrafts.forEach((it, idx) => {
            const r = document.createElement('div');
            r.className = 'stbs-row';
            const left = document.createElement('div');
            left.style.cssText = 'display:flex; align-items:center; gap:7px;';
            const icoBtn = document.createElement('button');
            icoBtn.type = 'button';
            icoBtn.className = 'stbs-icp-btn';
            icoBtn.title = '点击修改图标';
            icoBtn.appendChild(createMoodIconElement(it.icon || resolveMoodIcon(it.word, it.bucketId), it.word));
            icoBtn.onclick = () => openMoodIconPicker({
                currentIcon: it.icon || '',
                title: `选择图标 · ${it.word}`,
                notify,
                onPick: (v) => { aiMoodDrafts[idx].icon = v; paintAiDrafts(); },
            });
            const lbl = document.createElement('b');
            lbl.textContent = it.word;
            left.append(icoBtn, lbl);

            const sel = document.createElement('select');
            sel.className = 'stbs-select stbs-md-sel';
            sel.style.cssText = 'width:auto; min-width:130px;';
            sel.innerHTML = buckets.map((b) => `<option value="${escapeHtml(b.id)}" ${it.bucketId === b.id ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('');
            sel.onchange = () => { aiMoodDrafts[idx].bucketId = sel.value; };
            r.append(left, sel);
            rowsBox.appendChild(r);
        });
        draftBox.querySelector('#stbs-md-clear').onclick = () => { aiMoodDrafts = []; paintAiDrafts(); };
        draftBox.querySelector('#stbs-md-apply').onclick = () => {
            const cur = getSettings();
            if (!cur.moodOverrides) cur.moodOverrides = {};
            if (!cur.moodWordIcons) cur.moodWordIcons = {};
            aiMoodDrafts.forEach((it) => {
                cur.moodOverrides[it.word] = it.bucketId;
                const nk = normalizeIconMoodKey(it.word);
                if (nk && it.icon) cur.moodWordIcons[nk] = it.icon;
            });
            const count = aiMoodDrafts.length;
            aiMoodDrafts = [];
            saveSettings(); onRerenderAll(); renderModalContent();
            notify(`已应用 ${count} 条映射与图标`, 'success');
        };
    };
    paintAiDrafts();

    mapCard.querySelector('#stbs-mood-add').onclick = () => {
        const raw = mapCard.querySelector('#stbs-mood-word').value;
        const words = raw.split(/[,，、;；|\r\n]+/).map((x) => normalizeMood(x)).filter(Boolean);
        if (words.length === 0) return notify('请输入心情词', 'warning');
        const bid = mapCard.querySelector('#stbs-mood-bucket').value;
        const cur = getSettings();
        words.forEach((w) => { cur.moodOverrides[w] = bid; });
        saveSettings(); onRerenderAll(); renderModalContent();
    };
    mapCard.querySelector('#stbs-mood-ai').onclick = async (e) => {
        const raw = mapCard.querySelector('#stbs-mood-word').value;
        const btn = e.currentTarget;
        btn.disabled = true; statusEl.textContent = '分类中…';
        try {
            aiMoodDrafts = await classifyMoodsWithAI(raw);
            statusEl.textContent = '';
            paintAiDrafts();
        } catch (err) {
            statusEl.textContent = `分类失败：${err.message}`;
        } finally {
            btn.disabled = false;
        }
    };

    const openManageModal = () => {
        let q = '';
        let filterBid = '';
        const mask = document.createElement('div');
        mask.className = 'stbs-av-lightbox-mask';
        if (document.documentElement.classList.contains('stbs-ui-theme-light')) mask.classList.add('stbs-ui-light');
        mask.innerHTML = `
            <div class="stbs-av-lightbox-card stbs-mmap-dlg" role="dialog" aria-label="自定义心情映射管理">
                <div class="stbs-av-lightbox-head">
                    <span class="stbs-av-lightbox-title" id="stbs-mm-title">自定义映射</span>
                    <button type="button" class="stbs-av-lightbox-close" aria-label="关闭">×</button>
                </div>
                <div class="stbs-row" style="gap:6px;">
                    <input class="stbs-input" id="stbs-mm-q" placeholder="搜索心情词…" style="flex:1;" />
                    <select class="stbs-select" id="stbs-mm-b" style="width:auto; min-width:110px;">
                        <option value="">全部色系</option>
                        ${buckets.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
                    </select>
                </div>
                <div class="stbs-mmap-chips" id="stbs-mm-grid"></div>
            </div>
        `;
        getOverlayRoot().appendChild(mask);
        const close = () => { mask.remove(); document.removeEventListener('keydown', onEsc); };
        const onEsc = (e) => { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', onEsc);
        mask.onclick = (e) => { if (e.target === mask) close(); };
        mask.querySelector('.stbs-av-lightbox-close').onclick = close;

        const paintGrid = () => {
            const curOverrides = getSettings().moodOverrides || {};
            const allEntries = Object.entries(curOverrides);
            mask.querySelector('#stbs-mm-title').textContent = `自定义映射（${allEntries.length}）`;
            const list = allEntries.filter(([w, bid]) => {
                if (filterBid && bid !== filterBid) return false;
                if (q && !w.toLowerCase().includes(q.toLowerCase())) return false;
                return true;
            });
            const grid = mask.querySelector('#stbs-mm-grid');
            grid.innerHTML = '';
            if (list.length === 0) {
                grid.innerHTML = '<div class="stbs-muted" style="padding:18px 0; text-align:center; width:100%;">暂无匹配的自定义映射</div>';
                return;
            }
            list.forEach(([word, bid]) => {
                const b = buckets.find((x) => x.id === bid);
                const c = b ? (b[mode] || b.dark) : null;
                const nk = normalizeIconMoodKey(word);
                const chip = document.createElement('span');
                chip.className = 'stbs-mmap-chip';
                if (c?.border) chip.style.borderColor = c.border;
                if (c?.text) chip.style.setProperty('--stbs-mood-text', c.text);
                const icoBtn = document.createElement('button');
                icoBtn.type = 'button';
                icoBtn.className = 'stbs-mmap-ico';
                icoBtn.title = '修改图标';
                icoBtn.appendChild(createMoodIconElement(resolveMoodIcon(word, bid), word));
                icoBtn.onclick = () => openMoodIconPicker({
                    currentIcon: getSettings().moodWordIcons?.[nk] || '',
                    title: `设置图标 · ${word}`,
                    notify,
                    onPick: (v) => {
                        const cur = getSettings();
                        if (!cur.moodWordIcons) cur.moodWordIcons = {};
                        cur.moodWordIcons[nk] = v;
                        saveSettings(); onRerenderAll(); paintGrid();
                    },
                    onReset: () => {
                        const cur = getSettings();
                        if (cur.moodWordIcons) delete cur.moodWordIcons[nk];
                        saveSettings(); onRerenderAll(); paintGrid();
                    },
                });
                const lbl = document.createElement('span');
                lbl.className = 'stbs-mmap-txt';
                lbl.innerHTML = `<b>${escapeHtml(word)}</b><em>${escapeHtml(b ? b.name : bid)}</em>`;
                const del = document.createElement('button');
                del.type = 'button';
                del.className = 'stbs-mmap-del';
                del.title = '删除映射';
                del.textContent = '×';
                bindSoftConfirm(del, () => {
                    const cur = getSettings();
                    delete cur.moodOverrides[word];
                    if (cur.moodWordIcons) delete cur.moodWordIcons[nk];
                    saveSettings(); onRerenderAll(); renderModalContent(); paintGrid();
                });
                chip.append(icoBtn, lbl, del);
                grid.appendChild(chip);
            });
        };
        mask.querySelector('#stbs-mm-q').oninput = (e) => { q = e.target.value.trim(); paintGrid(); };
        mask.querySelector('#stbs-mm-b').onchange = (e) => { filterBid = e.target.value; paintGrid(); };
        paintGrid();
    };
    const manageBtn = mapCard.querySelector('#stbs-mood-manage');
    if (manageBtn) manageBtn.onclick = openManageModal;

    // 2) 情绪色系样式管理（全局统一 / 按情绪独立 + AI 设计 + 单色系编辑 + 新建）
    const infoCard = document.createElement('div');
    infoCard.className = 'stbs-card';
    const moodMode = s.moodStyleMode || 'global';
    const gShape = s.moodGlobalShape || 'pill';
    infoCard.innerHTML = `
        <div class="stbs-card-title">
            <span>情绪色系（${buckets.length}）</span>
            <div style="display:flex; gap:5px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-cmood-open">+ 新建</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-mood-design-open">AI 设计</button>
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-mood-style-reset">重置</button>
            </div>
        </div>
        <div class="stbs-row">
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-msm-pill ${moodMode === 'global' ? 'active' : ''}" data-m="global">全局统一形态</button>
                <button type="button" class="stbs-pill stbs-msm-pill ${moodMode === 'per_mood' ? 'active' : ''}" data-m="per_mood">按情绪独立</button>
            </div>
            <select class="stbs-select" id="stbs-mood-gshape" style="width:auto; min-width:118px; display:${moodMode === 'global' ? 'block' : 'none'};">
                ${MOOD_SHAPES.map((sh) => `<option value="${sh.id}" ${gShape === sh.id ? 'selected' : ''}>${escapeHtml(sh.name)}</option>`).join('')}
            </select>
        </div>
        <div id="stbs-mood-design-slot"></div>
        <div id="stbs-cmood-slot"></div>
        <div class="stbs-grid-2" id="stbs-mood-grid"></div>
    `;
    body.appendChild(infoCard);

    infoCard.querySelectorAll('.stbs-msm-pill').forEach((btn) => {
        btn.onclick = () => { getSettings().moodStyleMode = btn.dataset.m; saveSettings(); onRerenderAll(); renderModalContent(); };
    });
    infoCard.querySelector('#stbs-mood-gshape').onchange = (e) => {
        getSettings().moodGlobalShape = e.target.value; saveSettings(); onRerenderAll(); renderModalContent();
    };
    infoCard.querySelector('#stbs-mood-style-reset').onclick = () => {
        getSettings().moodBucketIcons = {};
        resetMoodBucketStyles(); onRerenderAll(); renderModalContent(); notify('已重置情绪样式与图标');
    };

    const gridEl = infoCard.querySelector('#stbs-mood-grid');
    buckets.forEach((b) => {
        const c = b[mode] || b.dark;
        const sh = getEffectiveMoodShape(b);
        const bIco = resolveMoodIcon('', b.id);
        const item = document.createElement('div');
        item.className = 'stbs-mood-card';
        item.style.setProperty('--stbs-mood-text', c.text);
        item.innerHTML = `
            <div class="stbs-row" style="flex-wrap:nowrap; gap:6px;">
                <div style="display:flex; align-items:center; gap:5px; min-width:0;">
                    <span class="stbs-mood stbs-ms-${escapeHtml(sh)}" style="--stbs-mood-bg:${escapeHtml(c.bg)};--stbs-mood-border:${escapeHtml(c.border)};--stbs-mood-text:${escapeHtml(c.text)};">${escapeHtml(b.name)}</span>
                    <button type="button" class="stbs-icp-btn stbs-bm-ico" style="width:24px; height:24px;" title="更换图标"></button>
                </div>
                <div style="display:flex; gap:2px; flex:0 0 auto;">
                    <button type="button" class="stbs-row-ico stbs-bm-edit" title="编辑样式">${ICO_EDIT}</button>
                    ${!b.isBuiltin ? `<button type="button" class="stbs-row-ico danger stbs-bm-del" title="删除">${ICO_DEL}</button>` : ''}
                </div>
            </div>
            <div class="stbs-mood-card-kw">${escapeHtml((b.keywords || []).slice(0, 8).join('、') || '自定义情绪')}</div>
        `;
        const icoBtn = item.querySelector('.stbs-bm-ico');
        icoBtn.appendChild(createMoodIconElement(bIco, b.name));
        icoBtn.onclick = () => openMoodIconPicker({
            currentIcon: getSettings().moodBucketIcons?.[b.id] || '',
            title: `图标 · ${b.name}`,
            notify,
            onPick: (v) => {
                const cur = getSettings();
                if (!cur.moodBucketIcons) cur.moodBucketIcons = {};
                cur.moodBucketIcons[b.id] = v;
                saveSettings(); onRerenderAll(); renderModalContent();
            },
            onReset: () => {
                const cur = getSettings();
                if (cur.moodBucketIcons) delete cur.moodBucketIcons[b.id];
                saveSettings(); onRerenderAll(); renderModalContent();
            },
        });
        item.querySelector('.stbs-bm-edit').onclick = () => openMoodBucketEditorModal({
            bucket: b,
            mode,
            notify,
            onSaved: () => { onRerenderAll(); renderModalContent(); },
        });
        const dBtn = item.querySelector('.stbs-bm-del');
        if (dBtn) bindSoftConfirm(dBtn, () => { deleteCustomMoodBucket(b.id); onRerenderAll(); renderModalContent(); notify('已删除情绪色系'); });
        gridEl.appendChild(item);
    });

    infoCard.querySelector('#stbs-mood-design-open').onclick = () => {
        const slot = infoCard.querySelector('#stbs-mood-design-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        slot.innerHTML = `
            <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:7px;">
                <div class="stbs-row">
                    <b>AI 设计情绪胶囊</b>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="mdg-close">收起</button>
                </div>
                <input class="stbs-input" id="mdg-req" placeholder="期望风格（选填），如：赛博高对比 / 柔和糖果 / 古风印章" />
                <div class="stbs-row">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="mdg-run">生成并应用</button>
                    <span class="stbs-muted" id="mdg-st"></span>
                </div>
            </div>
        `;
        slot.querySelector('#mdg-close').onclick = () => { slot.innerHTML = ''; };
        slot.querySelector('#mdg-run').onclick = async (e) => {
            const btn = e.currentTarget;
            const stEl = slot.querySelector('#mdg-st');
            btn.disabled = true; stEl.textContent = '设计中…';
            try {
                const items = await designMoodBucketsWithAI(slot.querySelector('#mdg-req').value);
                const cur = getSettings();
                if (!cur.moodBucketIcons) cur.moodBucketIcons = {};
                items.forEach((it) => {
                    saveMoodBucketStyle(it.id, { shape: it.shape, dark: it.dark, light: it.light });
                    if (it.icon) cur.moodBucketIcons[it.id] = it.icon;
                });
                cur.moodStyleMode = 'per_mood';
                saveSettings(); onRerenderAll(); renderModalContent();
                notify(`已应用 ${items.length} 项情绪样式与图标`, 'success');
            } catch (err) {
                stEl.textContent = `失败：${err.message}`;
            } finally {
                btn.disabled = false;
            }
        };
    };
    infoCard.querySelector('#stbs-cmood-open').onclick = () => {
        const slot = infoCard.querySelector('#stbs-cmood-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        slot.innerHTML = `
            <div class="stbs-rule-item" style="border-color:#8b5cf6; gap:8px;">
                <div class="stbs-row">
                    <input class="stbs-input" id="cm-name" placeholder="色系名称，如：微醺" style="flex:1;" />
                    <input type="color" id="cm-color" value="#d946ef" style="width:40px; height:34px; border:none; background:none; cursor:pointer;" />
                </div>
                <input class="stbs-input" id="cm-kw" placeholder="触发关键词（逗号分隔，选填）" />
                <div style="display:flex; gap:6px;">
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="cm-save">保存</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="cm-cancel">取消</button>
                </div>
            </div>
        `;
        slot.querySelector('#cm-cancel').onclick = () => { slot.innerHTML = ''; };
        slot.querySelector('#cm-save').onclick = () => {
            try {
                createCustomMoodBucket({
                    name: slot.querySelector('#cm-name').value,
                    accentHex: slot.querySelector('#cm-color').value,
                    keywords: slot.querySelector('#cm-kw').value,
                });
                onRerenderAll(); renderModalContent();
                notify('已新增情绪色系', 'success');
            } catch (err) {
                notify(err.message, 'error');
            }
        };
    };
}
