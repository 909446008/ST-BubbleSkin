/**
 * ST-BubbleSkin · 角色 / 用户 / 演示 统一方案卡片组件
 * - 启用/停用拨动开关（静默保留配置不删除）
 * - 原地彻底改名（整套外观/头像/别称整体迁户）
 * - 同名多方案微标提示（同时开启时按每条气泡真随机抽取）
 * - 5 枚紧凑摘要芯片（配色、样式、双动效、性别、站位、别称）+ 轻打扰确认删除
 */

import { escapeHtml, normalizeName, getAvatarGlyph, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings, DEMO_CHAR_KEY, DEMO_CHAR_NAME, DEMO_CHAR_2_KEY, DEMO_CHAR_2_NAME, createDemoCharacterOverride, createDemoCharacter2Override } from './settings.js';
import { resolveCharacterVisual } from './palettes.js';
import { getAllMotions, resolveBubbleMotion } from './motion.js';
import { resolveGender } from './gender.js';
import { resolveAvatarImageUrl, suggestAliasesWithAI } from './aliases.js';
import { openCharSetsPopover } from './ui-char-sets-pop.js';
import { splitAliasInput, renameIdentityProfile, deleteIdentityProfile } from './profiles.js';
import { getChatCharacterInfo, saveManualCharacterNote, syncExternalCharacterInfo, getActiveChatIdStrict } from './external-memory.js';
import { renderCharacterAvatarSection, mountThumbImg } from './ui-char-avatars.js';
import { rerollCharacterTrueRandom, openCharPalettePicker, openCharStylePicker, openCharMotionPicker } from './ui-char-pickers.js';
import { ALL_TTS_VOICES, speakNow } from './tts.js';

const ICO_DICE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3.5"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg>';
const ICO_STAR_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const ICO_STAR_ON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const ICO_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/></svg>';
const ICO_CHEV_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const ICO_CHEV_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
const ICO_SPARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>';
const ICO_RESET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';

export function createProfileCard({
    kind = 'character', // character | user
    cardKey,
    profile = null,
    displayName,
    isDemo = false,
    demoKey = DEMO_CHAR_KEY,
    isVirtual = false,
    dupActiveCount = 0,
    mode = 'dark',
    expandedSet,
    activeTabMap,
    isPreviewing = false,
    ensureProfile,
    onSelectPreview,
    onDeleted,
    onOpenQueueTab = null,
    onOpenSetsTab = null,
    onOpenAvatarStation = null,
    notify,
    onRerenderAll,
    renderModalContent,
}) {
    const motions = getAllMotions();
    const ov = profile || {};
    const enabled = ov.enabled !== false;
    const isGlobal = Boolean(ov.isGlobal);
    const isExpanded = expandedSet.has(cardKey);
    const visKey = isDemo ? demoKey : displayName;
    const vis = resolveCharacterVisual({ rawName: visKey, isUnknown: false, profileOverride: profile });
    const gInfo = resolveGender(visKey, false, profile);
    const moodCount = Object.keys(ov.moodAvatars || {}).length;
    const myAliases = isDemo ? (Array.isArray(ov.demoAliases) ? ov.demoAliases : []) : (Array.isArray(ov.aliases) ? ov.aliases : []);
    const curTab = activeTabMap.get(cardKey) || 'avatar';
    const palColors = vis.palette ? (vis.palette[mode] || vis.palette.dark || {}) : {};
    const dlgM = resolveBubbleMotion({ type: 'dialogue', rawName: visKey, styleId: vis.style?.id || 'pill', profileOverride: profile });
    const thtM = resolveBubbleMotion({ type: 'thought', rawName: visKey, styleId: vis.style?.id || 'pill', profileOverride: profile });
    const mLabel = (v, id) => (v === 'none' ? '关' : (v === 'random' ? '随机' : (motions.find((x) => x.id === id)?.name.slice(0, 2) || '默认')));
    const genderTxt = gInfo.gender === 'female' ? '♀ 女' : (gInfo.gender === 'male' ? '♂ 男' : '? 未知');
    const gColor = gInfo.gender === 'female' ? '#e94b6a' : (gInfo.gender === 'male' ? '#3b8ef0' : '#7b8494');

    const row = document.createElement('div');
    row.className = `stbs-char-card stbs-char-row ${isPreviewing ? 'is-previewing' : ''} ${!enabled ? 'is-disabled' : ''}`;
    row.dataset.charName = displayName;
    row.dataset.charNorm = isDemo ? demoKey : normalizeName(displayName);
    row.dataset.charKind = isDemo ? 'demo' : kind;
    row.innerHTML = `
        <div class="stbs-char-head">
            <span class="stbs-toggle stbs-ch-en ${enabled ? 'on' : ''}" role="switch" aria-checked="${enabled}" title="${enabled ? '已启用' : '已停用'}"></span>
            <div class="stbs-char-thumb"><span>${escapeHtml(getAvatarGlyph(displayName))}</span><i style="background:${gColor};"></i></div>
            <div class="stbs-char-meta">
                <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                    <b class="stbs-char-name">${escapeHtml(displayName)}</b>
                    ${isDemo ? '<span class="stbs-demo-tag">演示</span>' : ''}
                    ${kind === 'user' && ov.isPersonaBound ? '<span class="stbs-user-badge">当前人设</span>' : ''}
                    ${dupActiveCount > 1 && enabled ? `<span class="stbs-dup-badge" title="存在 ${dupActiveCount} 套同名已启用方案，每条气泡随机切换">随机×${dupActiveCount}</span>` : ''}
                    ${moodCount > 0 ? `<span class="stbs-muted">${moodCount}图</span>` : ''}
                    ${myAliases.length > 0 ? `<span class="stbs-muted">${myAliases.length}别称</span>` : ''}
                </div>
            </div>
            <div style="display:flex; gap:2px; align-items:center;">
                <button type="button" class="stbs-row-ico stbs-ch-dice" title="随机重摇全套外观与动效">${ICO_DICE}</button>
                ${!isDemo ? `<button type="button" class="stbs-row-ico ${isGlobal ? 'star-on' : ''} stbs-ch-star" title="${isGlobal ? '取消全局收藏' : '设为全局生效'}">${isGlobal ? ICO_STAR_ON : ICO_STAR_OFF}</button>` : ''}
                ${isDemo
                    ? `<button type="button" class="stbs-row-ico stbs-ch-demo-reset" title="恢复演示默认">${ICO_RESET}</button>`
                    : (!isVirtual ? `<button type="button" class="stbs-row-ico danger stbs-ch-del" title="删除方案">${ICO_TRASH}</button>` : '')}
                <button type="button" class="stbs-row-ico stbs-ch-exp" title="${isExpanded ? '收起' : '展开改名、头像与别称'}">${isExpanded ? ICO_CHEV_UP : ICO_CHEV_DOWN}</button>
            </div>
        </div>
        <div class="stbs-attr-bar">
            <button type="button" class="stbs-attr-chip ${ov.paletteId ? 'is-locked' : ''} stbs-ac-pal"><span class="stbs-attr-dot" style="background:${escapeHtml(palColors.accent || palColors.bg || '#8b5cf6')};"></span><span>${escapeHtml(vis.palette?.name || '配色')}</span></button>
            <button type="button" class="stbs-attr-chip ${ov.styleId ? 'is-locked' : ''} stbs-ac-sty"><span>${escapeHtml(vis.style?.name || '样式')}</span></button>
            <button type="button" class="stbs-attr-chip ${(ov.dialogueMotion || ov.thoughtMotion) ? 'is-locked' : ''} stbs-ac-mot"><span>✦ ${escapeHtml(`${mLabel(ov.dialogueMotion, dlgM.id)}/${mLabel(ov.thoughtMotion, thtM.id)}`)}</span></button>
            <button type="button" class="stbs-attr-chip ${ov.gender ? 'is-locked' : ''} stbs-ac-gen"><span>${genderTxt}</span></button>
            <button type="button" class="stbs-attr-chip ${ov.alignSide ? 'is-locked' : ''} stbs-ac-side" title="点击循环切换站位（自动 / 靠左 / 靠右）"><span>${ov.alignSide === 'left' ? '靠左' : (ov.alignSide === 'right' ? '靠右' : '站位')}</span></button>
            <button type="button" class="stbs-attr-chip ${myAliases.length > 0 ? 'is-locked' : ''} stbs-ac-alias"><span>别称${myAliases.length > 0 ? ` (${myAliases.length})` : ''}</span></button>
            <button type="button" class="stbs-attr-chip stbs-ac-sets" title="切换或保存这个角色的头像套系"><span>套系</span></button>
        </div>
        <div class="stbs-char-detail" style="display:${isExpanded ? 'flex' : 'none'};"></div>
    `;

    const avRef = resolveAvatarImageUrl(isDemo ? demoKey : normalizeName(displayName), displayName, '', { profileOverride: profile, isUser: kind === 'user' });
    if (avRef) mountThumbImg(row.querySelector('.stbs-char-thumb'), avRef);

    const previewTarget = () => ({
        name: isDemo ? (ov.displayName || displayName) : displayName,
        key: isDemo ? demoKey : '',
        profileId: (!isDemo && profile?.id) ? profile.id : '',
        kind: isDemo ? 'demo' : kind,
    });

    const applyChange = (focusTarget = null) => {
        saveSettings();
        if (!isDemo) onRerenderAll();
        onSelectPreview(focusTarget || previewTarget());
    };

    const enSw = row.querySelector('.stbs-ch-en');
    if (enSw) enSw.onclick = (e) => { e.stopPropagation(); const t = ensureProfile(); t.enabled = t.enabled === false; saveSettings(); if (!isDemo) onRerenderAll(); renderModalContent(); };
    row.querySelector('.stbs-ch-dice').onclick = (e) => { e.stopPropagation(); rerollCharacterTrueRandom(ensureProfile(), { curPaletteId: vis.palette?.id || '', curStyleId: vis.style?.id || '', curDlgMotion: dlgM.id, curThtMotion: thtM.id }); applyChange(); };
    const starBtn = row.querySelector('.stbs-ch-star');
    if (starBtn) starBtn.onclick = (e) => { e.stopPropagation(); const t = ensureProfile(); t.isGlobal = !t.isGlobal; saveSettings(); onRerenderAll(); renderModalContent(); };
    const delBtn = row.querySelector('.stbs-ch-del');
    if (delBtn) bindSoftConfirm(delBtn, () => { deleteIdentityProfile(kind, profile.id); expandedSet.delete(cardKey); onRerenderAll(); if (onDeleted) onDeleted(); renderModalContent(); });
    const demoReset = row.querySelector('.stbs-ch-demo-reset');
    if (demoReset) demoReset.onclick = (e) => {
        e.stopPropagation();
        const cur = getSettings();
        if (demoKey === DEMO_CHAR_2_KEY) cur.demoProfile2 = createDemoCharacter2Override();
        else cur.demoProfile = createDemoCharacterOverride();
        saveSettings();
        onSelectPreview({ name: demoKey === DEMO_CHAR_2_KEY ? DEMO_CHAR_2_NAME : DEMO_CHAR_NAME, key: demoKey, profileId: '', kind: 'demo' });
    };

    row.querySelector('.stbs-ac-pal').onclick = (e) => { e.stopPropagation(); openCharPalettePicker({ title: `配色 · ${displayName}`, currentId: ov.paletteId || '', mode, onPick: (id) => { const t = ensureProfile(); t.paletteId = id || ''; applyChange(); } }); };
    row.querySelector('.stbs-ac-sty').onclick = (e) => { e.stopPropagation(); openCharStylePicker({ title: `样式 · ${displayName}`, currentId: ov.styleId || '', onPick: (id) => { const t = ensureProfile(); t.styleId = id || ''; applyChange(); } }); };
    row.querySelector('.stbs-ac-mot').onclick = (e) => { e.stopPropagation(); openCharMotionPicker({ title: `动效 · ${displayName}`, currentDialogue: ov.dialogueMotion || '', currentThought: ov.thoughtMotion || '', onSave: ({ dialogueMotion, thoughtMotion }) => { const t = ensureProfile(); t.dialogueMotion = dialogueMotion || ''; t.thoughtMotion = thoughtMotion || ''; applyChange(); } }); };
    row.querySelector('.stbs-ac-gen').onclick = (e) => { e.stopPropagation(); const ord = ['female', 'male', 'unknown', '']; const t = ensureProfile(); t.gender = ord[(ord.indexOf(t.gender || '') + 1) % ord.length]; applyChange(); };
    row.querySelector('.stbs-ac-side').onclick = (e) => { e.stopPropagation(); const t = ensureProfile(); t.alignSide = t.alignSide === '' ? 'left' : (t.alignSide === 'left' ? 'right' : ''); applyChange(); };
    row.querySelector('.stbs-ac-alias').onclick = (e) => { e.stopPropagation(); expandedSet.add(cardKey); activeTabMap.set(cardKey, 'alias'); onSelectPreview(previewTarget()); };
    const setsBtn = row.querySelector('.stbs-ac-sets');
    if (setsBtn) setsBtn.onclick = (e) => { e.stopPropagation(); openCharSetsPopover(setsBtn, { norm: displayName, displayName, kind, notify, onRerenderAll, onOpenSetsTab }); };

    const toggleExp = () => {
        if (expandedSet.has(cardKey)) { expandedSet.delete(cardKey); renderModalContent(); }
        else { expandedSet.add(cardKey); onSelectPreview(previewTarget()); }
    };
    row.querySelector('.stbs-ch-exp').onclick = (e) => { e.stopPropagation(); toggleExp(); };
    row.querySelector('.stbs-char-head').onclick = (e) => { if (!e.target.closest('button, .stbs-toggle')) toggleExp(); };

    if (isExpanded) {
        const detail = row.querySelector('.stbs-char-detail');
        detail.innerHTML = `
            <div class="stbs-row" style="gap:6px;">
                <span class="stbs-muted">${isDemo ? '演示名称' : '角色改名'}</span>
                <input class="stbs-input stbs-rename-in" value="${escapeHtml(displayName)}" style="flex:1;" />
                <button type="button" class="stbs-btn stbs-btn-sm stbs-rename-save">保存名称</button>
            </div>
            <div class="stbs-char-tabs">
                <button type="button" class="stbs-char-tab ${curTab === 'avatar' ? 'active' : ''}" data-ct="avatar">头像${moodCount > 0 ? ` (${moodCount})` : ''}</button>
                <button type="button" class="stbs-char-tab ${curTab === 'voice' ? 'active' : ''}" data-ct="voice">语音${ov.ttsVoice ? ' · 已配' : ''}</button>
                <button type="button" class="stbs-char-tab ${curTab === 'alias' ? 'active' : ''}" data-ct="alias">${kind === 'user' ? '映射称呼' : '别称'}${myAliases.length > 0 ? ` (${myAliases.length})` : ''}</button>
                ${!isDemo ? `<button type="button" class="stbs-char-tab ${curTab === 'info' ? 'active' : ''}" data-ct="info">角色信息</button>` : ''}
            </div>
            <div class="stbs-char-pane"></div>
        `;
        const renameInp = detail.querySelector('.stbs-rename-in');
        const doRename = () => {
            const nextName = renameInp.value.trim();
            if (!nextName || nextName === displayName) return;
            if (isDemo) { ensureProfile().displayName = nextName; saveSettings(); onSelectPreview({ name: nextName, key: demoKey, profileId: '', kind: 'demo' }); }
            else { const t = ensureProfile(); renameIdentityProfile(kind, t.id, nextName); onRerenderAll(); onSelectPreview({ name: nextName, key: '', profileId: t.id, kind }); }
        };
        detail.querySelector('.stbs-rename-save').onclick = doRename;
        renameInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doRename(); } };
        detail.querySelectorAll('.stbs-char-tab').forEach((tb) => { tb.onclick = () => { activeTabMap.set(cardKey, tb.dataset.ct); renderModalContent(); }; });

        const pane = detail.querySelector('.stbs-char-pane');
        if (curTab === 'avatar') {
            if (typeof onOpenAvatarStation === 'function') {
                const stationBar = document.createElement('div');
                stationBar.className = 'stbs-av-station-bar';
                stationBar.innerHTML = '<span class="stbs-muted">可在独立浮窗里边调边看预览</span><button type="button" class="stbs-btn stbs-btn-sm stbs-av-station-open">打开头像工位</button>';
                stationBar.querySelector('.stbs-av-station-open').onclick = () => {
                    onOpenAvatarStation({
                        toolKind: 'avatar-station',
                        target: isDemo ? (demoKey === DEMO_CHAR_2_KEY ? 'demo2' : 'demo1') : (profile?.id || ('char-' + normalizeName(displayName))),
                        title: isDemo ? (ov.displayName || displayName) : displayName,
                        kind: isDemo ? 'demo' : kind,
                        profile: ov,
                        norm: isDemo ? demoKey : normalizeName(displayName),
                        displayName,
                        genderText: (ov.gender || gInfo.gender) === 'female' ? '女性' : ((ov.gender || gInfo.gender) === 'male' ? '男性' : '未知'),
                        ensureOv: ensureProfile,
                    });
                };
                pane.appendChild(stationBar);
            }
            renderCharacterAvatarSection(pane, {
                kind: isDemo ? 'demo' : kind,
                profile: ov,
                norm: isDemo ? demoKey : normalizeName(displayName),
                displayName,
                genderText: (ov.gender || gInfo.gender) === 'female' ? '女性' : ((ov.gender || gInfo.gender) === 'male' ? '男性' : '未知'),
                ensureOv: ensureProfile,
                notify,
                onOpenQueueTab,
                onChanged: () => { if (!isDemo) onRerenderAll(); renderModalContent(); },
            });
        } else if (curTab === 'voice') {
            const curV = ov.ttsVoice || '';
            const curSpd = Number.isFinite(Number(ov.ttsSpeed)) && Number(ov.ttsSpeed) > 0 ? Number(ov.ttsSpeed) : 1.0;
            const curPit = Number.isFinite(Number(ov.ttsPitch)) ? Number(ov.ttsPitch) : 0;
            pane.innerHTML = `
                <div style="display:flex; flex-direction:column; gap:8px;">
                    <div class="stbs-row" style="gap:6px;">
                        <span class="stbs-muted">专属音色</span>
                        <select class="stbs-select stbs-ch-voice" style="flex:1;">
                            <option value="" ${!curV ? 'selected' : ''}>跟随全局默认</option>
                            ${ALL_TTS_VOICES.map((v) => `<option value="${escapeHtml(v.id)}" ${v.id === curV ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="stbs-row" style="gap:8px;">
                        <span class="stbs-muted" style="min-width:52px;">专属语速</span>
                        <input type="range" class="stbs-ch-spd" min="0.7" max="1.4" step="0.05" value="${curSpd}" style="flex:1;" />
                        <span class="stbs-muted stbs-ch-spdv" style="min-width:42px; text-align:right;">${ov.ttsSpeed ? `${curSpd.toFixed(2)}×` : '默认'}</span>
                    </div>
                    <div class="stbs-row" style="gap:8px;">
                        <span class="stbs-muted" style="min-width:52px;">专属语调</span>
                        <input type="range" class="stbs-ch-pit" min="-10" max="10" step="1" value="${curPit}" style="flex:1;" />
                        <span class="stbs-muted stbs-ch-pitv" style="min-width:42px; text-align:right;">${ov.ttsPitch !== undefined && ov.ttsPitch !== null ? `${curPit >= 0 ? '+' : ''}${curPit}Hz` : '默认'}</span>
                    </div>
                    <div class="stbs-row" style="justify-content:flex-end; gap:6px;">
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-ch-vreset">恢复默认</button>
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-ch-vtest">试听</button>
                    </div>
                </div>
            `;
            pane.querySelector('.stbs-ch-voice').onchange = (e) => { ensureProfile().ttsVoice = e.target.value; saveSettings(); };
            pane.querySelector('.stbs-ch-spd').oninput = (e) => { const v = Number(e.target.value) || 1; ensureProfile().ttsSpeed = v; pane.querySelector('.stbs-ch-spdv').textContent = `${v.toFixed(2)}×`; saveSettings(); };
            pane.querySelector('.stbs-ch-pit').oninput = (e) => { const v = Math.round(Number(e.target.value) || 0); ensureProfile().ttsPitch = v; pane.querySelector('.stbs-ch-pitv').textContent = `${v >= 0 ? '+' : ''}${v}Hz`; saveSettings(); };
            pane.querySelector('.stbs-ch-vreset').onclick = () => { const t = ensureProfile(); t.ttsVoice = ''; delete t.ttsSpeed; delete t.ttsPitch; saveSettings(); renderModalContent(); };
            pane.querySelector('.stbs-ch-vtest').onclick = () => {
                speakNow({ name: displayName, gender: ov.gender || gInfo.gender, text: `你好，我是${displayName}。`, onError: (err) => notify(`试听失败：${err.message}`, 'error') });
            };
        } else if (curTab === 'info' && !isDemo) {
            const hasChat = Boolean(getActiveChatIdStrict());
            const info = getChatCharacterInfo(displayName);
            const tblTag = info?.syncedTables?.length ? `${info.sourceLabel || '表格'} · ${info.syncedTables.join(' / ')}` : '';
            pane.innerHTML = `
                <div class="stbs-info-box">
                    <div class="stbs-row">
                        <span class="stbs-st-lb">${tblTag ? escapeHtml(tblTag) : '数据库 / 记忆表格同步资料'}</span>
                        <button type="button" class="stbs-btn stbs-btn-sm stbs-info-sync" ${hasChat ? '' : 'disabled'}>同步此人</button>
                    </div>
                    <div class="stbs-info-synced">${!hasChat ? '<span class="stbs-muted">进入具体会话后按会话隔离展示与同步</span>' : (info?.syncedText ? escapeHtml(info.syncedText) : '<span class="stbs-muted">暂未同步到表格记录，点右上角「同步此人」或上方「同步全部资料」获取</span>')}</div>
                    <label class="stbs-st-field">
                        <span class="stbs-st-lb">手填补充（本会话有效，优先用于 AI 生成头像，自动同步不覆盖）</span>
                        <textarea class="stbs-textarea stbs-info-manual" style="min-height:66px;" placeholder="可补充外貌、发色、衣着或性格细节…" ${hasChat ? '' : 'disabled'}>${escapeHtml(info?.manualNote || '')}</textarea>
                    </label>
                </div>
            `;
            const syncBtn = pane.querySelector('.stbs-info-sync');
            if (syncBtn) syncBtn.onclick = () => {
                const res = syncExternalCharacterInfo({ force: true, singleNorm: normalizeName(displayName) });
                if (!res.ok) notify(res.reason || '同步失败', 'warning');
                if (res.genderChanged) onRerenderAll();
                renderModalContent();
            };
            const manTa = pane.querySelector('.stbs-info-manual');
            if (manTa) manTa.onchange = () => { saveManualCharacterNote(displayName, manTa.value); };
        } else {
            pane.innerHTML = `
                <div class="stbs-row" style="gap:6px;">
                    <input class="stbs-input stbs-al-in" placeholder="${kind === 'user' ? '输入剧情里对你的称呼（逗号、顿号或空格可填多个）' : '输入别称（逗号、顿号或空格隔开可填多个）'}" style="flex:1;" />
                    ${kind !== 'user' ? `<button type="button" class="stbs-row-ico stbs-al-ai" title="AI 推荐 3 个高频别称">${ICO_SPARK}</button>` : ''}
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-al-add">添加</button>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
                    ${myAliases.length > 0 ? myAliases.map((a) => `<span class="stbs-pill">${escapeHtml(a)} <button type="button" class="stbs-al-del" data-a="${escapeHtml(a)}" style="border:none;background:none;color:inherit;cursor:pointer;padding:0 0 0 4px;">×</button></span>`).join('') : '<span class="stbs-muted">暂未绑定称呼</span>'}
                </div>
            `;
            const alIn = pane.querySelector('.stbs-al-in');
            const addAl = () => {
                const parts = splitAliasInput(alIn.value).filter((x) => normalizeName(x) !== normalizeName(displayName));
                if (!parts.length) return;
                const t = ensureProfile();
                const key = isDemo ? 'demoAliases' : 'aliases';
                t[key] = Array.from(new Set([...(Array.isArray(t[key]) ? t[key] : []), ...parts]));
                saveSettings(); if (!isDemo) onRerenderAll(); renderModalContent();
            };
            pane.querySelector('.stbs-al-add').onclick = addAl;
            alIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addAl(); } };
            const aiBtn = pane.querySelector('.stbs-al-ai');
            if (aiBtn) aiBtn.onclick = async () => { aiBtn.disabled = true; try { alIn.value = (await suggestAliasesWithAI(displayName, ov.gender || gInfo.gender)).join(', '); alIn.focus(); } catch (err) { notify(`推荐失败：${err.message}`, 'error'); } finally { aiBtn.disabled = false; } };
            pane.querySelectorAll('.stbs-al-del').forEach((btn) => { btn.onclick = () => { const t = ensureProfile(); const k = isDemo ? 'demoAliases' : 'aliases'; t[k] = (t[k] || []).filter((x) => x !== btn.dataset.a); saveSettings(); if (!isDemo) onRerenderAll(); renderModalContent(); }; });
        }
    }
    return row;
}
