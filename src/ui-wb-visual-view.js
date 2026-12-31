/**
 * ST-BubbleSkin · 工作台「外观」App 视图（P2b 表单型，D22 左栏分段 + 右栏分组卡片）
 * 分段：通用 / 排版 / 性能 / 主题预设 / 动效
 * 写回复用 settings / palettes / styles / motion / pickers 常量；业务与旧面板一致
 */

import { escapeHtml, bindSoftConfirm } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getAllStyles } from './palettes.js';
import { getAllMotions } from './motion.js';
import {
    THOUGHT_AVATAR_OPTIONS,
    MOOD_DISPLAY_OPTIONS,
    NARRATION_STYLE_OPTIONS,
    ALIGN_MODE_OPTIONS,
    SCENE_PRESETS,
} from './ui-visual-pickers.js';
import { WB_ICO, wbSegHtml, wbSwHtml, wbMoreHtml } from './ui-wb-kit.js';
import { attachWbSideResizer } from './ui-wb-kit.js';

const view = { tab: 'general', moreOpen: false };

const TABS = [
    ['general', '通用', '总开关与头像样式'],
    ['layout', '排版', '字号、密度、对齐与显示'],
    ['perf', '性能', '楼层渲染与头像库'],
    ['scene', '主题预设', '一键套用整套风格'],
    ['motion', '动效', '对白与心声动效'],
];

export function renderWorkbenchVisualView(host, props = {}) {
    if (!host) return;
    const {
        mode = 'dark',
        notify = () => {},
        onRerenderAll = () => {},
        renderLiveCanvas = () => {},
        syncFabVisibility = () => {},
        syncMotionRootClasses = () => {},
        exportConfig = null,
        importConfigFile = null,
        openAvatarLibrary = null,
        triggerRuleReparse = null,
        previewFocusMotionId = '',
        setPreviewFocusMotionId = () => {},
        setPreviewFocusStyleId = () => {},
        previewStreamDemo = false,
        toggleStreamPreview = null,
    } = props;

    host.innerHTML = '';
    host.classList.add('has-wbv');
    const root = document.createElement('div');
    root.className = 'wbv';
    root.innerHTML = `
        <aside class="wbv-side">
            <div class="wbv-tabs" style="padding:10px 10px 6px;"><span class="wbv-note">外观</span></div>
            <div class="wbv-list" id="wbv-vis-nav"></div>
            <div class="wbv-foot"><span class="wbv-note" id="wbv-vis-stat"></span></div>
        </aside>
        <section class="wbv-main" id="wbv-vis-main"></section>
    `;
    host.appendChild(root);
    attachWbSideResizer(root);
    const navEl = root.querySelector('#wbv-vis-nav');
    const mainEl = root.querySelector('#wbv-vis-main');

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
            row.onclick = () => { view.tab = id; view.moreOpen = false; paint(); };
            navEl.appendChild(row);
        });
        const s = getSettings();
        root.querySelector('#wbv-vis-stat').textContent = s.enabled ? '气泡渲染已开启' : '气泡渲染已停用';
    }

    const saveAll = () => { saveSettings(); onRerenderAll(); paint(); };

    function paintMain() {
        mainEl.innerHTML = '';
        if (view.tab === 'general') paintGeneral();
        else if (view.tab === 'layout') paintLayout();
        else if (view.tab === 'perf') paintPerf();
        else if (view.tab === 'scene') paintScene();
        else paintMotion();
    }

    // ---------------- 通用 ----------------
    function paintGeneral() {
        const s = getSettings();
        const curT = s.thoughtAvatarStyle || 'quiet';
        const ll = typeof window !== 'undefined' ? window.STLifeLinkBridge : null;
        const llReady = Boolean(ll?.ready);
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt">
                    <div class="wbch-head-name"><b>通用设置</b></div>
                    <div class="wbch-head-sub">${llReady ? `LifeLink 已连接${ll.version ? ' · v' + escapeHtml(ll.version) : ''}` : '独立模式 · 未检测到 LifeLink'}</div>
                </div>
                <div class="wbch-head-acts">
                    ${wbMoreHtml([
                        { act: 'export', label: '导出配置' },
                        { act: 'import', label: '导入配置' },
                    ], view.moreOpen, 'wbv-vis-more')}
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">气泡</div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>启用气泡渲染</span><small>关闭后聊天气泡恢复酒馆原始样式</small></div>
                    <div class="wbv-row-v">${wbSwHtml(Boolean(s.enabled), 'data-sw="enabled"')}</div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>用户消息靠右</span><small>你的发言气泡贴右显示</small></div>
                    <div class="wbv-row-v">${wbSwHtml(Boolean(s.alignUserRight), 'data-sw="alignUserRight"')}</div>
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">头像样式</div>
                <div class="wbv-grid">
                    ${THOUGHT_AVATAR_OPTIONS.map((opt) => `
                        <button type="button" class="wbv-opt ${curT === opt.id ? 'is-active' : ''}" data-tstyle="${opt.id}">
                            <span class="wbv-opt-t">${escapeHtml(opt.name)}</span>
                            <span class="wbv-opt-d">${opt.id === 'quiet' ? '静默思考点，不抢对白视线' : (opt.id === 'breathe' ? '呼吸光晕，情绪感更强' : (opt.id === 'minimal' ? '单线细框，克制干净' : '柔焦胶片，带颗粒感'))}</span>
                        </button>
                    `).join('')}
                </div>
                <div class="wbv-note">只影响心声气泡的头像外框；对白头像不受影响。</div>
            </div>
        `;
        mainEl.querySelectorAll('[data-sw]').forEach((btn) => {
            btn.onclick = () => {
                const k = btn.dataset.sw;
                const cur = getSettings();
                cur[k] = !cur[k];
                saveSettings();
                if (k === 'enabled') syncFabVisibility();
                onRerenderAll();
                paint();
            };
        });
        mainEl.querySelectorAll('[data-tstyle]').forEach((btn) => {
            btn.onclick = () => {
                const cur = getSettings();
                if ((cur.thoughtAvatarStyle || 'quiet') === btn.dataset.tstyle) return;
                cur.thoughtAvatarStyle = btn.dataset.tstyle;
                saveAll();
            };
        });
        mainEl.querySelectorAll('[data-act]').forEach((el) => {
            const act = el.dataset.act;
            if (act === 'more') return;
            if (act === 'export') el.onclick = () => { view.moreOpen = false; if (typeof exportConfig === 'function') exportConfig(); };
            if (act === 'import') el.onclick = (e) => {
                view.moreOpen = false;
                const btn = e.currentTarget;
                bindSoftConfirm(btn, () => {
                    const inp = document.createElement('input');
                    inp.type = 'file'; inp.accept = '.json,application/json';
                    inp.onchange = async () => {
                        const f = inp.files?.[0];
                        if (!f || typeof importConfigFile !== 'function') return;
                        try { await importConfigFile(f); notify('配置已导入（原配置已自动备份）', 'success'); }
                        catch (err) { notify(`导入失败：${err.message}`, 'error'); }
                    };
                    inp.click();
                }, { confirmText: '覆盖导入？' });
            };
        });
        mainEl.querySelector('#wbv-vis-more-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            view.moreOpen = !view.moreOpen;
            const menu = mainEl.querySelector('#wbv-vis-more');
            if (menu) menu.hidden = !view.moreOpen;
            e.currentTarget.setAttribute('aria-expanded', String(view.moreOpen));
        });
    }

    // ---------------- 排版 ----------------
    function paintLayout() {
        const s = getSettings();
        const fontCustom = Boolean(s.customFontSizeEnabled);
        const fontSize = Math.max(11, Math.min(24, Number(s.customFontSize) || 15));
        const maxWidth = Math.max(40, Math.min(100, Math.round(Number(s.bubbleMaxWidth) || 100)));
        const density = s.density || 'normal';
        const avatarMode = s.avatarMode || 'auto_card';
        const alignMode = s.bubbleAlignMode || 'left';
        const moodDisp = s.moodDisplayMode || 'both';
        const narr = s.narrationStyle || 'none';
        const streamOn = s.streamingStatusEnabled !== false;
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt"><div class="wbch-head-name"><b>排版与显示</b></div><div class="wbch-head-sub">密度、字号、对齐与气泡里的各个部件</div></div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">基础排版</div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>气泡密度</span></div>
                    <div class="wbv-row-v">${wbSegHtml([['compact', '紧凑'], ['normal', '标准'], ['relaxed', '宽松']], density, 'data-density')}</div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>正文字号</span><small>${fontCustom ? '自定义字号' : '跟随酒馆正文大小'}</small></div>
                    <div class="wbv-row-v">
                        ${wbSegHtml([['follow', '跟随酒馆'], ['custom', '自定义']], fontCustom ? 'custom' : 'follow', 'data-fs-mode')}
                        ${fontCustom ? `
                        <span class="wbv-actions" style="flex-wrap:nowrap; gap:2px;">
                            <button type="button" class="stbs-btn stbs-btn-sm" data-fs="dec">−</button>
                            <input type="number" step="0.5" min="11" max="24" class="stbs-input is-num" data-f="fs-num" value="${fontSize}" />
                            <button type="button" class="stbs-btn stbs-btn-sm" data-fs="inc">+</button>
                            <span class="wbv-note">px</span>
                        </span>` : ''}
                    </div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>最大宽度</span><small>气泡最宽占显示区的比例</small></div>
                    <div class="wbv-row-v">
                        ${wbSegHtml([[65, '65%'], [80, '80%'], [100, '铺满']], maxWidth, 'data-mw')}
                        <input type="number" min="40" max="100" step="5" class="stbs-input is-num" data-f="mw-num" value="${maxWidth}" title="40%–100%" />
                    </div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>头像来源</span></div>
                    <div class="wbv-row-v">${wbSegHtml([['auto_card', '优先角色图'], ['glyph', '仅文字']], avatarMode, 'data-avm')}</div>
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">对齐与样式</div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>对齐方式</span></div>
                    <div class="wbv-row-v">${wbSegHtml(ALIGN_MODE_OPTIONS.map((o) => [o.id, o.name]), alignMode, 'data-align')}</div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>心情展示</span></div>
                    <div class="wbv-row-v">${wbSegHtml(MOOD_DISPLAY_OPTIONS.map((o) => [o.id, o.name]), moodDisp, 'data-mooddisp')}</div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>旁白样式</span></div>
                    <div class="wbv-row-v">${wbSegHtml(NARRATION_STYLE_OPTIONS.map((o) => [o.id, o.name]), narr, 'data-narr')}</div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>流式状态提示</span><small>AI 输出过程中显示「讲话中 / 思索中」</small></div>
                    <div class="wbv-row-v">
                        ${wbSwHtml(streamOn, 'data-stream-on')}
                        ${streamOn ? `<button type="button" class="stbs-btn stbs-btn-sm ${previewStreamDemo ? 'stbs-btn-primary' : ''}" data-act="stream-try">${previewStreamDemo ? '停止试看' : '试看'}</button>` : ''}
                    </div>
                </div>
                ${streamOn ? `
                <div class="wbv-grid">
                    <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">对白提示文案</span><input class="stbs-input" data-f="stream-dlg" placeholder="讲话中……" value="${escapeHtml(s.streamingDialogueLabel ?? '讲话中……')}" /></label>
                    <label class="wbch-field" style="flex-direction:column; align-items:stretch; gap:3px;"><span style="min-width:0;">心声提示文案</span><input class="stbs-input" data-f="stream-tht" placeholder="思索中……" value="${escapeHtml(s.streamingThoughtLabel ?? '思索中……')}" /></label>
                </div>` : ''}
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">显示部件</div>
                <div class="wbv-row"><div class="wbv-row-k"><span>显示头像</span></div><div class="wbv-row-v">${wbSwHtml(s.showAvatar !== false, 'data-sw="showAvatar"')}</div></div>
                <div class="wbv-row"><div class="wbv-row-k"><span>显示性别角标</span></div><div class="wbv-row-v">${wbSwHtml(s.showGenderBadge !== false, 'data-sw="showGenderBadge"')}</div></div>
                <div class="wbv-row"><div class="wbv-row-k"><span>显示心情色标</span></div><div class="wbv-row-v">${wbSwHtml(s.showMoodBadge !== false, 'data-sw="showMoodBadge"')}</div></div>
                <div class="wbv-row"><div class="wbv-row-k"><span>提取行内混排对白</span><small>从旁白段落里拆出「名字：台词」</small></div><div class="wbv-row-v">${wbSwHtml(s.inlineExtract !== false, 'data-sw="inlineExtract"')}</div></div>
            </div>
        `;

        const setFs = (v) => { getSettings().customFontSize = Math.max(11, Math.min(24, Math.round((Number(v) || 15) * 2) / 2)); saveAll(); };
        const setMw = (v) => { getSettings().bubbleMaxWidth = Math.max(40, Math.min(100, Math.round(Number(v) || 100))); saveAll(); };
        mainEl.querySelectorAll('[data-density]').forEach((b) => { b.onclick = () => { getSettings().density = b.dataset.density; saveAll(); }; });
        mainEl.querySelectorAll('[data-fs-mode]').forEach((b) => { b.onclick = () => { getSettings().customFontSizeEnabled = b.dataset.fsMode === 'custom'; saveAll(); }; });
        mainEl.querySelectorAll('[data-fs]').forEach((b) => { b.onclick = () => { const cur = Number(getSettings().customFontSize) || 15; setFs(cur + (b.dataset.fs === 'inc' ? 0.5 : -0.5)); }; });
        const fsNum = mainEl.querySelector('[data-f="fs-num"]'); if (fsNum) fsNum.onchange = (e) => setFs(e.target.value);
        mainEl.querySelectorAll('[data-mw]').forEach((b) => { b.onclick = () => setMw(b.dataset.mw); });
        const mwNum = mainEl.querySelector('[data-f="mw-num"]'); if (mwNum) mwNum.onchange = (e) => setMw(e.target.value);
        mainEl.querySelectorAll('[data-avm]').forEach((b) => { b.onclick = () => { getSettings().avatarMode = b.dataset.avm; saveAll(); }; });
        mainEl.querySelectorAll('[data-align]').forEach((b) => { b.onclick = () => { getSettings().bubbleAlignMode = b.dataset.align; saveAll(); }; });
        mainEl.querySelectorAll('[data-mooddisp]').forEach((b) => { b.onclick = () => { getSettings().moodDisplayMode = b.dataset.mooddisp; saveAll(); }; });
        mainEl.querySelectorAll('[data-narr]').forEach((b) => { b.onclick = () => { getSettings().narrationStyle = b.dataset.narr; saveAll(); }; });

        mainEl.querySelector('[data-stream-on]').onclick = () => {
            const cur = getSettings();
            cur.streamingStatusEnabled = cur.streamingStatusEnabled === false;
            saveAll();
        };
        mainEl.querySelector('[data-act="stream-try"]')?.addEventListener('click', () => {
            if (typeof toggleStreamPreview === 'function') toggleStreamPreview();
            setTimeout(() => paint(), 0);
        });
        const dlgIn = mainEl.querySelector('[data-f="stream-dlg"]');
        if (dlgIn) dlgIn.onchange = (e) => { getSettings().streamingDialogueLabel = e.target.value; saveSettings(); renderLiveCanvas(); };
        const thtIn = mainEl.querySelector('[data-f="stream-tht"]');
        if (thtIn) thtIn.onchange = (e) => { getSettings().streamingThoughtLabel = e.target.value; saveSettings(); renderLiveCanvas(); };

        mainEl.querySelectorAll('[data-sw]').forEach((btn) => {
            btn.onclick = () => {
                const k = btn.dataset.sw;
                const cur = getSettings();
                cur[k] = !cur[k];
                saveSettings();
                if (k === 'inlineExtract' && typeof triggerRuleReparse === 'function') { triggerRuleReparse(); }
                onRerenderAll();
                paint();
            };
        });
    }

    // ---------------- 性能 ----------------
    function paintPerf() {
        const s = getSettings();
        const curLimit = Number(s.renderLimit);
        const limitVal = Number.isFinite(curLimit) && curLimit >= 0 ? curLimit : 4;
        const older = s.olderFloorMode === 'none' ? 'none' : 'lite';
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt"><div class="wbch-head-name"><b>渲染性能</b></div><div class="wbch-head-sub">楼层很多时只完整渲染最近几层，更早的轻量化</div></div>
                <div class="wbch-head-acts">
                    <button type="button" class="stbs-btn stbs-btn-sm" data-act="avlib">头像库</button>
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">完整渲染最近楼层</div>
                <div class="wbv-chip-row">
                    ${[2, 4, 8, 16, 0].map((n) => `<button type="button" class="wbv-seg-btn ${limitVal === n ? 'is-active' : ''}" data-lim="${n}" style="border:1px solid var(--wb-line); background:${limitVal === n ? 'var(--wb-accent-soft)' : 'var(--wb-surface-2)'};">${n === 0 ? '不限' : `${n} 层`}</button>`).join('')}
                    <input type="number" min="0" max="500" class="stbs-input is-num" data-f="lim-num" value="${limitVal}" title="0 表示不限" />
                </div>
                <div class="wbv-note">可选 2 / 4 / 8 / 16 层，或直接输入数字；0 表示不限。</div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">更早楼层处理${limitVal === 0 ? '（不限时无效）' : ''}</div>
                ${wbSegHtml([['lite', '轻渲染'], ['none', '不渲染']], older, 'data-older')}
                <div class="wbv-note">轻渲染保留气泡但跳过动效与头像细节；不渲染直接跳过更早楼层。</div>
            </div>
        `;
        const setLimit = (n) => {
            getSettings().renderLimit = Math.max(0, Math.min(500, Math.floor(Number(n) || 0)));
            saveAll();
        };
        mainEl.querySelectorAll('[data-lim]').forEach((b) => { b.onclick = () => setLimit(b.dataset.lim); });
        const limNum = mainEl.querySelector('[data-f="lim-num"]'); if (limNum) limNum.onchange = (e) => setLimit(e.target.value);
        mainEl.querySelectorAll('[data-older]').forEach((b) => { b.onclick = () => { getSettings().olderFloorMode = b.dataset.older; saveAll(); }; });
        mainEl.querySelector('[data-act="avlib"]').onclick = () => { if (typeof openAvatarLibrary === 'function') openAvatarLibrary(); };
    }

    // ---------------- 主题预设 ----------------
    function paintScene() {
        const s = getSettings();
        const styles = getAllStyles();
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt"><div class="wbch-head-name"><b>主题预设</b></div><div class="wbch-head-sub">一键切换整套风格，会覆盖允许的样式与动效</div></div>
                <div class="wbch-head-acts">
                    <button type="button" class="wbch-primary" data-act="reroll">重新随机</button>
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbv-grid">
                    ${SCENE_PRESETS.map((sc) => {
                        const m = sc.previewTheme === 'auto' ? mode : sc.previewTheme;
                        const c = sc.colors[m] || sc.colors.dark || sc.colors.light || {};
                        const active = s.activeScenePreset === sc.id;
                        return `
                        <button type="button" class="wbv-opt ${active ? 'is-active' : ''}" data-scene="${sc.id}">
                            <span class="wbv-opt-t"><i class="wbv-swatch" style="background:${escapeHtml(c.accent || '#888')};"></i>${escapeHtml(sc.name)}</span>
                            <span class="wbv-opt-d">${sc.enableStyles ? `${sc.enableStyles.length} 种样式` : '全部样式'} · 对白 ${escapeHtml(sc.dlgMotion)}</span>
                        </button>`;
                    }).join('')}
                </div>
                <div class="wbv-note">应用预设会把动效模式重置为「全部统一」，并只保留该预设允许的样式；之后仍可逐项微调。</div>
            </div>
        `;
        mainEl.querySelectorAll('[data-scene]').forEach((b) => {
            b.onclick = () => {
                const sc = SCENE_PRESETS.find((x) => x.id === b.dataset.scene);
                if (!sc) return;
                const cur = getSettings();
                cur.activeScenePreset = sc.id;
                if (!sc.enableStyles) cur.disabledStyles = [];
                else { const allow = new Set(sc.enableStyles); cur.disabledStyles = styles.map((x) => x.id).filter((id) => !allow.has(id)); }
                cur.motion.dialogueMode = 'global';
                cur.motion.thoughtMode = 'global';
                cur.motion.dialogueMotion = sc.dlgMotion;
                cur.motion.thoughtMotion = sc.thtMotion;
                setPreviewFocusStyleId(sc.sampleStyle || '');
                setPreviewFocusMotionId('');
                saveSettings(); syncMotionRootClasses(); onRerenderAll(); paint();
                notify(`已应用预设：${sc.name}`);
            };
        });
        mainEl.querySelector('[data-act="reroll"]').onclick = () => {
            getSettings().globalSeedSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
            saveSettings(); onRerenderAll(); paint();
            notify('已重新分配外观');
        };
    }

    // ---------------- 动效 ----------------
    function paintMotion() {
        const s = getSettings();
        const m = s.motion;
        const motions = getAllMotions();
        const optHtml = (selected) => motions.map((mt) => `<option value="${escapeHtml(mt.id)}" ${selected === mt.id ? 'selected' : ''}>${escapeHtml(mt.name)}</option>`).join('');
        mainEl.innerHTML = `
            <div class="wbch-head">
                <div class="wbch-head-txt"><div class="wbch-head-name"><b>动效</b></div><div class="wbch-head-sub">对白与心声的出现、悬停与呼吸动作</div></div>
                <div class="wbch-head-acts">
                    <select class="stbs-select" data-f="intensity" style="width:auto; height:28px; font-size:12px;">
                        <option value="soft" ${m.intensity === 'soft' ? 'selected' : ''}>强度：轻柔</option>
                        <option value="normal" ${m.intensity === 'normal' ? 'selected' : ''}>强度：标准</option>
                        <option value="vivid" ${m.intensity === 'vivid' ? 'selected' : ''}>强度：明显</option>
                    </select>
                </div>
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">对白动效</div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>启用对白动效</span></div>
                    <div class="wbv-row-v">${wbSwHtml(Boolean(m.dialogueEnabled), 'data-sw="dialogueEnabled"')}</div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>应用方式</span></div>
                    <div class="wbv-row-v">${wbSegHtml([['global', '全部统一'], ['per_character', '按角色区分']], m.dialogueMode === 'per_character' ? 'per_character' : 'global', 'data-dmode')}</div>
                </div>
                ${m.dialogueMode !== 'per_character' ? `<div class="wbv-row"><div class="wbv-row-k"><span>统一动效</span></div><div class="wbv-row-v"><select class="stbs-select" data-f="dmotion">${optHtml(m.dialogueMotion)}</select></div></div>` : '<div class="wbv-note">按角色区分时，由每个角色的动效覆盖决定（在「角色」App 检查器里设置）。</div>'}
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">心声动效</div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>启用心声动效</span></div>
                    <div class="wbv-row-v">${wbSwHtml(Boolean(m.thoughtEnabled), 'data-sw="thoughtEnabled"')}</div>
                </div>
                <div class="wbv-row">
                    <div class="wbv-row-k"><span>应用方式</span></div>
                    <div class="wbv-row-v">${wbSegHtml([['global', '全部统一'], ['per_character', '按角色区分']], m.thoughtMode === 'per_character' ? 'per_character' : 'global', 'data-tmode')}</div>
                </div>
                ${m.thoughtMode !== 'per_character' ? `<div class="wbv-row"><div class="wbv-row-k"><span>统一动效</span></div><div class="wbv-row-v"><select class="stbs-select" data-f="tmotion">${optHtml(m.thoughtMotion)}</select></div></div>` : '<div class="wbv-note">按角色区分时，由每个角色的动效覆盖决定。</div>'}
            </div>
            <div class="wbch-sec">
                <div class="wbch-sec-t">动效一览<span class="wbch-sec-sub">点击设置预览聚焦</span></div>
                <div class="wbv-grid">
                    ${motions.map((mt) => `
                        <button type="button" class="wbv-opt ${previewFocusMotionId === mt.id ? 'is-active' : ''}" data-mid="${escapeHtml(mt.id)}">
                            <span class="wbv-opt-t">${escapeHtml(mt.name)}<em class="wbch-tag">${mt.group === 'thought' ? '心声' : '对白'}</em></span>
                            <span class="wbv-opt-d">${escapeHtml(mt.desc || '')}</span>
                        </button>
                    `).join('')}
                </div>
            </div>
        `;
        const onChanged = () => { saveSettings(); syncMotionRootClasses(); onRerenderAll(); paint(); };
        const intSel = mainEl.querySelector('[data-f="intensity"]');
        intSel.onchange = () => { getSettings().motion.intensity = intSel.value; onChanged(); };
        const dSel = mainEl.querySelector('[data-f="dmotion"]');
        if (dSel) dSel.onchange = () => { getSettings().motion.dialogueMotion = dSel.value; onChanged(); };
        const tSel = mainEl.querySelector('[data-f="tmotion"]');
        if (tSel) tSel.onchange = () => { getSettings().motion.thoughtMotion = tSel.value; onChanged(); };
        mainEl.querySelectorAll('[data-sw]').forEach((btn) => {
            btn.onclick = () => { getSettings().motion[btn.dataset.sw] = !getSettings().motion[btn.dataset.sw]; onChanged(); };
        });
        mainEl.querySelectorAll('[data-dmode]').forEach((b) => { b.onclick = () => { getSettings().motion.dialogueMode = b.dataset.dmode; onChanged(); }; });
        mainEl.querySelectorAll('[data-tmode]').forEach((b) => { b.onclick = () => { getSettings().motion.thoughtMode = b.dataset.tmode; onChanged(); }; });
        mainEl.querySelectorAll('[data-mid]').forEach((item) => {
            item.onclick = () => {
                const id = item.dataset.mid;
                setPreviewFocusMotionId(previewFocusMotionId === id ? '' : id);
                renderLiveCanvas();
                paint();
            };
        });
    }

    function paint() {
        const narrow = (root.clientWidth || host.clientWidth || 999) < 560;
        root.classList.toggle('is-stack', narrow);
        paintNav();
        paintMain();
    }

    if (typeof ResizeObserver !== 'undefined') {
        try {
            if (host.__wbvVisRO) host.__wbvVisRO.disconnect();
            let last = null;
            const ro = new ResizeObserver(() => {
                const n = (root.clientWidth || 0) < 560;
                if (n === last) return;
                last = n;
                paint();
            });
            ro.observe(root);
            host.__wbvVisRO = ro;
        } catch { /* ignore */ }
    }
    paint();
}
