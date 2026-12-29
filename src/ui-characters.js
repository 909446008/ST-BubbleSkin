/**
 * ST-BubbleSkin · 角色 -> 角色列表（合并性别识别 + 对话隔离 + 全局人物切换 + 折叠摘要卡 + 多情绪头像）
 */

import { escapeHtml, normalizeName, getAvatarGlyph } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getAllPalettes, getAllStyles, resolveCharacterVisual } from './palettes.js';
import { getAllMotions } from './motion.js';
import { getCurrentChatKey, resolveGender } from './gender.js';
import { resolveAvatarImageUrl } from './aliases.js';
import { renderCharacterAvatarSection, mountThumbImg } from './ui-char-avatars.js';

const ICO_EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const ICO_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/></svg>';
const ICO_CHEV_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const ICO_CHEV_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';

let charScope = 'chat'; // chat | global | all
const expandedNorms = new Set();

export function renderCharsUnifiedSub(body, { previewFocusChar, setPreviewChar, notify, onRerenderAll, renderModalContent }) {
    const s = getSettings();
    const g = s.gender;
    const chatKey = getCurrentChatKey();
    const palettes = getAllPalettes();
    const styles = getAllStyles();
    const motions = getAllMotions();
    const overrides = s.characterOverrides || {};
    const curSessionGender = (g.sessionCache && g.sessionCache[chatKey]) || {};

    // 1) 收集当前对话出场角色 + 净化历史预览误写入的样式名假角色
    const inChatDomNorms = new Set();
    const inChatNorms = new Set();
    const displayMap = new Map();
    try {
        document.querySelectorAll('#chat .stbs-bubble[data-stbs-norm]').forEach((el) => {
            const norm = el.dataset.stbsNorm || '';
            const disp = el.dataset.stbsName || norm;
            if (norm && disp !== '未知') {
                inChatDomNorms.add(norm);
                inChatNorms.add(norm);
                if (!displayMap.has(norm)) displayMap.set(norm, disp);
            }
        });
    } catch { /* ignore */ }

    const styleGhostNames = new Set();
    styles.forEach((st) => {
        if (!st?.name) return;
        styleGhostNames.add(normalizeName(st.name));
        styleGhostNames.add(normalizeName(st.name.slice(0, 4)));
    });
    let purgedGhosts = false;
    Object.keys(curSessionGender).forEach((norm) => {
        if (norm && styleGhostNames.has(norm) && !inChatDomNorms.has(norm) && !overrides[norm]) {
            delete curSessionGender[norm];
            purgedGhosts = true;
        }
    });
    if (purgedGhosts) saveSettings();

    Object.keys(curSessionGender).forEach((norm) => {
        if (norm) { inChatNorms.add(norm); if (!displayMap.has(norm)) displayMap.set(norm, norm); }
    });
    Object.entries(overrides).forEach(([norm, ov]) => {
        if (!norm) return;
        if (Array.isArray(ov?.seenChats) && ov.seenChats.includes(chatKey)) inChatNorms.add(norm);
        if (!displayMap.has(norm)) displayMap.set(norm, norm);
    });

    const visibleList = Array.from(displayMap.entries()).filter(([norm]) => {
        const ov = overrides[norm];
        const isGlobal = Boolean(ov?.isGlobal);
        if (charScope === 'chat') return inChatNorms.has(norm);
        if (charScope === 'global') return isGlobal;
        return true;
    });

    const aliasEntries = Object.entries(s.aliases || {});

    // 顶部筛选（含置顶直达「称呼归并」）+ 添加角色 + 全员随机
    const card = document.createElement('div');
    card.className = 'stbs-card';
    card.innerHTML = `
        <div class="stbs-card-title">
            <span>${charScope === 'alias' ? '称呼归并与识别' : `角色列表（${visibleList.length}）`}</span>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-ch-reroll-all">重新随机</button>
                ${s.globalSeedSalt ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ch-reset-salt">重置随机</button>' : ''}
            </div>
        </div>
        <div class="stbs-row">
            <div class="stbs-pills">
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'chat' ? 'active' : ''}" data-sc="chat">当前对话</button>
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'global' ? 'active' : ''}" data-sc="global">全局人物</button>
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'all' ? 'active' : ''}" data-sc="all">全部</button>
                <button type="button" class="stbs-pill stbs-cs-pill ${charScope === 'alias' ? 'active' : ''}" data-sc="alias">称呼归并${aliasEntries.length ? ` (${aliasEntries.length})` : ''}</button>
            </div>
            ${charScope !== 'alias' ? `<div style="display:flex; gap:6px; flex:1; min-width:150px;"><input class="stbs-input" id="stbs-ch-name" placeholder="添加角色名" style="flex:1;" /><button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ch-add">+ 添加</button></div>` : ''}
        </div>
        <div id="stbs-ch-list" style="display:flex; flex-direction:column; gap:7px;"></div>
    `;
    body.appendChild(card);

    card.querySelectorAll('.stbs-cs-pill').forEach((btn) => {
        btn.onclick = () => { charScope = btn.dataset.sc; renderModalContent(); };
    });
    card.querySelector('#stbs-ch-reroll-all').onclick = () => {
        getSettings().globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        saveSettings(); onRerenderAll(); renderModalContent(); notify('已重新分配外观');
    };
    const resetSalt = card.querySelector('#stbs-ch-reset-salt');
    if (resetSalt) resetSalt.onclick = () => { getSettings().globalSeedSalt = ''; saveSettings(); onRerenderAll(); renderModalContent(); };
    const addCharBtn = card.querySelector('#stbs-ch-add');
    if (addCharBtn) {
        addCharBtn.onclick = () => {
            const norm = normalizeName(card.querySelector('#stbs-ch-name').value.trim());
            if (!norm) return notify('请输入角色名称', 'warning');
            const cur = getSettings();
            if (!cur.characterOverrides[norm]) cur.characterOverrides[norm] = { seenChats: [chatKey] };
            else {
                if (!Array.isArray(cur.characterOverrides[norm].seenChats)) cur.characterOverrides[norm].seenChats = [];
                if (!cur.characterOverrides[norm].seenChats.includes(chatKey)) cur.characterOverrides[norm].seenChats.push(chatKey);
            }
            if (charScope === 'global') cur.characterOverrides[norm].isGlobal = true;
            expandedNorms.add(norm);
            saveSettings(); renderModalContent();
        };
    }

    const listEl = card.querySelector('#stbs-ch-list');
    if (charScope === 'alias') {
        listEl.innerHTML = `
            <div class="stbs-grid-2">
                <label class="stbs-switch"><input type="checkbox" id="stbs-al-auto" ${s.aliasAutoMatch !== false ? 'checked' : ''} /> 自动识别昵称敬称</label>
                <label class="stbs-switch"><input type="checkbox" id="stbs-al-ai" ${s.aliasAiInfer ? 'checked' : ''} /> AI 辅助别名识别</label>
                <label class="stbs-switch"><input type="checkbox" id="stbs-g-autorec" ${g.autoRecord ? 'checked' : ''} /> 记住当前会话性别</label>
                <label class="stbs-switch"><input type="checkbox" id="stbs-g-ai" ${g.aiInferEnabled ? 'checked' : ''} /> AI 辅助性别识别</label>
            </div>
            <div class="stbs-row">
                <input class="stbs-input" id="stbs-al-from" placeholder="别名，如：晚晚" style="flex:1; min-width:90px;" />
                <span class="stbs-muted">→</span>
                <input class="stbs-input" id="stbs-al-to" placeholder="主名，如：林晚" style="flex:1; min-width:90px;" />
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-al-add">绑定</button>
            </div>
            ${aliasEntries.length > 0
                ? `<div style="display:flex; gap:6px; flex-wrap:wrap;">${aliasEntries.map(([a, b]) => `<span class="stbs-pill">${escapeHtml(a)} → ${escapeHtml(b)} <button type="button" class="stbs-al-del" data-a="${escapeHtml(a)}" style="border:none;background:none;color:inherit;cursor:pointer;padding:0 0 0 4px;">×</button></span>`).join('')}</div>`
                : '<div class="stbs-muted">暂无手动别名绑定</div>'}
        `;
        listEl.querySelector('#stbs-al-auto').onchange = (e) => { getSettings().aliasAutoMatch = e.target.checked; saveSettings(); onRerenderAll(); };
        listEl.querySelector('#stbs-al-ai').onchange = (e) => { getSettings().aliasAiInfer = e.target.checked; saveSettings(); };
        listEl.querySelector('#stbs-g-autorec').onchange = (e) => { getSettings().gender.autoRecord = e.target.checked; saveSettings(); };
        listEl.querySelector('#stbs-g-ai').onchange = (e) => { getSettings().gender.aiInferEnabled = e.target.checked; saveSettings(); };
        listEl.querySelector('#stbs-al-add').onclick = () => {
            const from = normalizeName(listEl.querySelector('#stbs-al-from').value.trim());
            const to = normalizeName(listEl.querySelector('#stbs-al-to').value.trim());
            if (!from || !to || from === to) return notify('请填写有效的别名与主名', 'warning');
            const cur = getSettings();
            if (!cur.aliases) cur.aliases = {};
            cur.aliases[from] = to;
            cur.aliasBlocklist = (cur.aliasBlocklist || []).filter((x) => x !== from);
            saveSettings(); onRerenderAll(); renderModalContent();
        };
        listEl.querySelectorAll('.stbs-al-del').forEach((btn) => {
            btn.onclick = () => { delete getSettings().aliases[btn.dataset.a]; saveSettings(); onRerenderAll(); renderModalContent(); };
        });
        return;
    }
    if (visibleList.length === 0) {
        listEl.innerHTML = `<div class="stbs-muted">${charScope === 'global' ? '暂无全局人物（展开任意角色点「设为全局」即可跨对话保留）' : '当前对话暂无已识别角色'}</div>`;
    } else {
        visibleList.forEach(([norm, displayName]) => {
            const ov = overrides[norm] || {};
            const isGlobal = Boolean(ov.isGlobal);
            const isExpanded = expandedNorms.has(norm);
            const vis = resolveCharacterVisual({ rawName: displayName, isUnknown: false });
            const gInfo = resolveGender(displayName, false);
            const moodCount = Object.keys(ov.moodAvatars || {}).length;
            const ensureOv = () => {
                const cur = getSettings();
                if (!cur.characterOverrides[norm]) cur.characterOverrides[norm] = { seenChats: [chatKey] };
                return cur.characterOverrides[norm];
            };

            const row = document.createElement('div');
            row.className = `stbs-char-card ${previewFocusChar === displayName ? 'is-previewing' : ''}`;
            const gColor = gInfo.gender === 'female' ? '#e94b6a' : (gInfo.gender === 'male' ? '#3b8ef0' : '#7b8494');
            row.innerHTML = `
                <div class="stbs-char-head">
                    <div class="stbs-char-thumb"><span>${escapeHtml(getAvatarGlyph(displayName))}</span><i style="background:${gColor};"></i></div>
                    <div class="stbs-char-meta">
                        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                            <b>${escapeHtml(displayName)}</b>
                            ${isGlobal ? '<span class="stbs-global-tag">全局</span>' : ''}
                            ${moodCount > 0 ? `<span class="stbs-muted">${moodCount} 情绪图</span>` : ''}
                        </div>
                        <div class="stbs-muted">${escapeHtml(vis.palette?.name || '')} · ${escapeHtml(vis.style?.name || '')}</div>
                    </div>
                    <div style="display:flex; gap:2px; align-items:center;">
                        <button type="button" class="stbs-row-ico ${previewFocusChar === displayName ? 'active' : ''} stbs-ch-prev" title="预览">${ICO_EYE}</button>
                        <button type="button" class="stbs-row-ico danger stbs-ch-del" title="${inChatNorms.has(norm) ? '重置外观配置' : '删除角色'}">${ICO_TRASH}</button>
                        <button type="button" class="stbs-row-ico stbs-ch-exp" title="${isExpanded ? '收起' : '展开'}">${isExpanded ? ICO_CHEV_UP : ICO_CHEV_DOWN}</button>
                    </div>
                </div>
                <div class="stbs-char-detail" style="display:${isExpanded ? 'flex' : 'none'};"></div>
            `;

            const avRef = resolveAvatarImageUrl(norm, displayName, '');
            if (avRef) mountThumbImg(row.querySelector('.stbs-char-thumb'), avRef);

            row.querySelector('.stbs-ch-prev').onclick = (e) => {
                e.stopPropagation();
                setPreviewChar(previewFocusChar === displayName ? '' : displayName);
            };
            row.querySelector('.stbs-ch-del').onclick = (e) => {
                e.stopPropagation();
                const cur = getSettings();
                delete cur.characterOverrides[norm];
                if (cur.gender?.sessionCache?.[chatKey]) delete cur.gender.sessionCache[chatKey][norm];
                expandedNorms.delete(norm);
                if (previewFocusChar === displayName) setPreviewChar('');
                saveSettings(); onRerenderAll(); renderModalContent();
                notify(inChatNorms.has(norm) ? `已重置「${displayName}」` : `已删除「${displayName}」`);
            };
            const toggleExp = () => {
                if (expandedNorms.has(norm)) expandedNorms.delete(norm); else expandedNorms.add(norm);
                renderModalContent();
            };
            row.querySelector('.stbs-ch-exp').onclick = (e) => { e.stopPropagation(); toggleExp(); };
            row.querySelector('.stbs-char-head').onclick = (e) => { if (!e.target.closest('button')) toggleExp(); };

            if (isExpanded) {
                const detail = row.querySelector('.stbs-char-detail');
                detail.innerHTML = `
                    <div class="stbs-row">
                        <button type="button" class="stbs-btn stbs-btn-sm ${isGlobal ? 'stbs-btn-primary' : ''} stbs-ov-global">${isGlobal ? '★ 全局人物（点击取消）' : '☆ 设为全局人物'}</button>
                        <div style="display:flex; gap:5px;">
                            <button type="button" class="stbs-btn stbs-btn-sm stbs-ov-reroll">随机</button>
                            ${overrides[norm] ? `<button type="button" class="stbs-btn stbs-btn-sm stbs-btn-danger stbs-ov-del">${inChatNorms.has(norm) ? '重置' : '删除'}</button>` : ''}
                        </div>
                    </div>
                    <div class="stbs-grid-2">
                        <select class="stbs-select stbs-ov-pal">
                            <option value="">配色：自动</option>
                            ${palettes.map((p) => `<option value="${escapeHtml(p.id)}" ${ov.paletteId === p.id ? 'selected' : ''}>配色：${escapeHtml(p.name)}</option>`).join('')}
                        </select>
                        <select class="stbs-select stbs-ov-sty">
                            <option value="">样式：自动</option>
                            ${styles.map((st) => `<option value="${escapeHtml(st.id)}" ${ov.styleId === st.id ? 'selected' : ''}>样式：${escapeHtml(st.name)}</option>`).join('')}
                        </select>
                        <select class="stbs-select stbs-ov-mot">
                            <option value="">动效：跟随全局</option>
                            <option value="none" ${ov.dialogueMotion === 'none' ? 'selected' : ''}>动效：关闭</option>
                            ${motions.map((mt) => `<option value="${escapeHtml(mt.id)}" ${ov.dialogueMotion === mt.id ? 'selected' : ''}>动效：${escapeHtml(mt.name)}</option>`).join('')}
                        </select>
                        <select class="stbs-select stbs-ov-gen">
                            <option value="">性别：自动（当前 ${gInfo.gender === 'female' ? '女' : gInfo.gender === 'male' ? '男' : '未知'}）</option>
                            <option value="female" ${ov.gender === 'female' ? 'selected' : ''}>性别：女</option>
                            <option value="male" ${ov.gender === 'male' ? 'selected' : ''}>性别：男</option>
                            <option value="unknown" ${ov.gender === 'unknown' ? 'selected' : ''}>性别：未知</option>
                        </select>
                    </div>
                `;
                detail.querySelector('.stbs-ov-global').onclick = () => {
                    const t = ensureOv();
                    t.isGlobal = !t.isGlobal;
                    if (t.isGlobal && !t.gender && gInfo.gender !== 'unknown') t.gender = gInfo.gender;
                    saveSettings(); onRerenderAll(); renderModalContent();
                    notify(t.isGlobal ? `已设为全局人物：${displayName}` : `已取消全局：${displayName}`);
                };
                detail.querySelector('.stbs-ov-pal').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.paletteId = e.target.value; else delete t.paletteId; saveSettings(); onRerenderAll(); renderModalContent(); };
                detail.querySelector('.stbs-ov-sty').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.styleId = e.target.value; else delete t.styleId; saveSettings(); onRerenderAll(); renderModalContent(); };
                detail.querySelector('.stbs-ov-mot').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.dialogueMotion = e.target.value; else delete t.dialogueMotion; saveSettings(); onRerenderAll(); renderModalContent(); };
                detail.querySelector('.stbs-ov-gen').onchange = (e) => { const t = ensureOv(); if (e.target.value) t.gender = e.target.value; else delete t.gender; saveSettings(); onRerenderAll(); renderModalContent(); };
                detail.querySelector('.stbs-ov-reroll').onclick = () => {
                    const t = ensureOv();
                    delete t.paletteId; delete t.styleId; delete t.dialogueMotion; delete t.thoughtMotion;
                    t.rerollSalt = (Number(t.rerollSalt) || 0) + 1;
                    saveSettings(); onRerenderAll(); renderModalContent();
                };
                const delBtn = detail.querySelector('.stbs-ov-del');
                if (delBtn) delBtn.onclick = () => {
                    delete getSettings().characterOverrides[norm];
                    expandedNorms.delete(norm);
                    if (previewFocusChar === displayName) setPreviewChar('');
                    saveSettings(); onRerenderAll(); renderModalContent();
                };
                renderCharacterAvatarSection(detail, {
                    norm, displayName, ensureOv, notify,
                    onChanged: () => { onRerenderAll(); renderModalContent(); },
                });
            }
            listEl.appendChild(row);
        });
    }
}
