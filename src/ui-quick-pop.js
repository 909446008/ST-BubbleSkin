/**
 * ST-BubbleSkin · 正文气泡角色快捷浮层（P4d 重构，D28）
 * - 三端形态按 D27 容器档位（<760 手机 / 760–1079 平板 / ≥1080 桌面）：
 *   桌面 = 锚定 Popover（约 300px，常用 + 更多展开低频项）
 *   平板 = 同一锚定 Popover 加宽（360px）、行高 ≥44px、点外关闭；上下余量不足降级底部 Sheet
 *   手机 = 底部 Sheet（头像 + 角色名 + 当前套系一行 + 配色 / 样式 / 重摇 / 生成头像 四个大按钮 + 「更多设置」跳角色 App），Sheet 内不开二级
 * - 高频外露：配色 / 样式 / 动效 / 生成头像 / 随机；低频收「更多」：头像链接 / 性别 / 定制样式 / 套系 / 拆开别名归并 / 打开角色 App
 * - 定制样式升可拖工具窗（不落盘草稿，应用才写回）；套系入口归位（浮层内列表切换，管理跳图库→相簿）
 * - 共用 targetProfile 解析与写回函数；移除 640 硬编码断点
 */

import { escapeHtml, normalizeName, shouldIgnoreEscClose } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getAllPalettes, getEnabledPalettes, getAllStyles, getEnabledStyles, resolveCharacterVisual } from './palettes.js';
import { getAllMotions } from './motion.js';
import { resolveGender, getCurrentChatKey } from './gender.js';
import { getProfilesList, getProfileById, createIdentityProfile } from './profiles.js';
import { injectCustomStylesCss } from './styles.js';
import { renderVisualStyleEditor } from './style-editor.js';
import { isIdbRef, resolveIdbAvatarUrl } from './avatar-store.js';
import { enqueueAvatarTasks } from './avatar-queue.js';
import { openAvatarLightbox } from './ui-avatar-lightbox.js';
import { classifyWidth, detectDeviceClass, resolveFormFactor } from './form-factor.js';
import { enhanceBubbleSelects } from './ui-select.js';
import { buildLinkQuickHtml, bindLinkQuick } from './ui-link-quick.js';

let quickPop = null;
let quickBackdrop = null;
let bound = false;
let escHandler = null;
let openState = null;

export function closeQuickPopover() {
    if (escHandler) { try { document.removeEventListener('keydown', escHandler, true); } catch { /* ignore */ } escHandler = null; }
    const tool = document.getElementById('stbs-qp-toolwin');
    if (tool && openState && openState.toolOpen) {
        try { openState.toolCancel?.(); } catch { /* ignore */ }
    }
    if (quickPop) { quickPop.remove(); quickPop = null; }
    if (quickBackdrop) { quickBackdrop.remove(); quickBackdrop = null; }
    openState = null;
}

/** P4d：形态判定走 form-factor 三轴（设备上限 + 容器宽），键为 desktop / tablet / phone */
function detectQuickMode() {
    if (typeof window === 'undefined') return 'desktop';
    const dev = detectDeviceClass(window);
    const w = Number(window.innerWidth) || 0;
    const ff = resolveFormFactor({ deviceClass: dev, containerWidth: w });
    return ff.tier || classifyWidth(w);
}

export function bindQuickPopoverTrigger(deps) {
    if (bound) return;
    bound = true;
    document.addEventListener('click', (e) => {
        if (quickPop && !quickPop.contains(e.target)
            && !e.target.closest?.('.stbs-avatar, .stbs-name, .stbs-csel-portal, #stbs-quick-backdrop, #stbs-qp-toolwin')) {
            closeQuickPopover();
        }
        const trigger = e.target.closest?.('.stbs-avatar, .stbs-name');
        if (!trigger) return;
        // 工作台内经壁纸/预览气泡触发时不弹聊天气泡快调（点气泡定位角色卡在 P1b 接入）
        if (trigger.closest('#stbs-workbench-root')) return;
        if (trigger.closest('#stbs-modal')) {
            if (trigger.classList.contains('stbs-avatar') && trigger.closest('.stbs-canvas-body')) {
                const bbl = trigger.closest('.stbs-bubble');
                const imgSrc = trigger.querySelector('.stbs-avatar-img')?.getAttribute('src') || '';
                if (bbl && imgSrc) {
                    e.stopPropagation();
                    const nm = bbl.dataset.stbsName || '头像预览';
                    const md = bbl.dataset.stbsMood || '';
                    openAvatarLightbox({ ref: imgSrc, title: md ? `${nm} · ${md}` : nm, notify: deps.notify });
                }
            }
            return;
        }
        const bubble = trigger.closest('.stbs-bubble');
        if (!bubble) return;
        const displayName = bubble.dataset.stbsName || '';
        const norm = bubble.dataset.stbsNorm || '';
        if (!norm || displayName === '未知') {
            deps.notify('未署名角色不支持固定外观', 'warning');
            return;
        }
        e.stopPropagation();
        openQuickPopover(bubble, trigger.getBoundingClientRect(), displayName, norm, deps);
    });
}

/** 可拖风格工具窗：D28「定制样式」由内联编辑器升可拖工具窗；关闭 / 取消丢弃未应用草稿 */
function openStyleToolWindow(anchorRect, { existing, notify, onPreview, onSaved, onCancel }) {
    document.getElementById('stbs-qp-toolwin')?.remove();
    const win = document.createElement('div');
    win.id = 'stbs-qp-toolwin';
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-label', '定制样式');
    win.innerHTML = `
        <div class="stbs-qp-toolbar" data-qp-tool-bar="1">
            <b>定制样式 · ${escapeHtml(existing?.name || '专属')}</b>
            <button type="button" class="stbs-qp-toolclose" title="关闭（丢弃未应用草稿）" aria-label="关闭">×</button>
        </div>
        <div class="stbs-qp-toolbody" id="stbs-qp-toolbody"></div>
    `;
    document.body.appendChild(win);
    // 靠浮层右侧或下方，越界夹回视口
    const w = Math.min(430, window.innerWidth - 16);
    const h = Math.min(620, window.innerHeight - 32);
    win.style.width = `${w}px`;
    win.style.height = `${h}px`;
    let left = Math.max(8, Math.min(window.innerWidth - w - 8, (anchorRect?.left ?? 24) + 12));
    let top = Math.max(8, Math.min(window.innerHeight - h - 8, (anchorRect?.top ?? 24)));
    win.style.left = `${Math.round(left)}px`;
    win.style.top = `${Math.round(top)}px`;

    const bar = win.querySelector('[data-qp-tool-bar]');
    bar.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest?.('button')) return;
        e.preventDefault();
        const sx = e.clientX; const sy = e.clientY;
        const ox = win.getBoundingClientRect().left; const oy = win.getBoundingClientRect().top;
        bar.setPointerCapture(e.pointerId);
        const onMove = (ev) => {
            const nx = Math.max(6 - w + 60, Math.min(window.innerWidth - 60, ox + ev.clientX - sx));
            const ny = Math.max(6, Math.min(window.innerHeight - 40, oy + ev.clientY - sy));
            win.style.left = `${Math.round(nx)}px`;
            win.style.top = `${Math.round(ny)}px`;
        };
        const onUp = () => {
            bar.removeEventListener('pointermove', onMove);
            bar.removeEventListener('pointerup', onUp);
            bar.removeEventListener('pointercancel', onUp);
        };
        bar.addEventListener('pointermove', onMove);
        bar.addEventListener('pointerup', onUp);
        bar.addEventListener('pointercancel', onUp);
    });
    let cancelled = false;
    const finish = (fn) => { if (cancelled) return; cancelled = true; win.remove(); fn?.(); };
    win.querySelector('.stbs-qp-toolclose').onclick = () => finish(() => onCancel?.());
    renderVisualStyleEditor(win.querySelector('#stbs-qp-toolbody'), {
        existing,
        notify,
        onPreview,
        onCancel: () => finish(() => onCancel?.()),
        onSaved: (saved) => finish(() => onSaved?.(saved)),
    });
    return win;
}

function openQuickPopover(bubble, rect, displayName, norm, { getEffectiveThemeMode, notify, onRerenderAll, openCharsTab, openSetsTab }) {
    closeQuickPopover();
    const mode = detectQuickMode();
    const kind = bubble.dataset.stbsIsUser === '1' ? 'user' : 'character';
    const pinnedId = bubble.dataset.stbsProfileId || '';
    const findTargetProfile = () => {
        if (pinnedId) {
            const byId = getProfileById(kind, pinnedId);
            if (byId) return byId;
        }
        const list = getProfilesList(kind);
        return list.find((p) => p && p.enabled !== false && normalizeName(p.name) === norm)
            || list.find((p) => p && normalizeName(p.name) === norm)
            || null;
    };
    let targetProfile = findTargetProfile();
    const ov = targetProfile || {};
    const palettes = getAllPalettes();
    const styles = getAllStyles();
    const motions = getAllMotions();
    const bblType = bubble.dataset.stbsType || 'dialogue';
    const curMotion = bblType === 'thought' ? ov.thoughtMotion : ov.dialogueMotion;
    const curGender = ov.gender || resolveGender(displayName, false, targetProfile).gender;
    const rawNorm = bubble.dataset.stbsRawNorm || norm;
    const isAliased = rawNorm && rawNorm !== norm;
    const moodBkt = bubble.dataset.stbsMoodBucket || '';
    const moodName = bubble.dataset.stbsMood || '主头像';
    const activeAvRef = (moodBkt && ov.moodAvatars?.[moodBkt]) || ov.avatarUrl || bubble.querySelector('.stbs-avatar-img')?.getAttribute('src') || '';

    const linkHtml = buildLinkQuickHtml({ displayName, norm, bubble });
    const pop = document.createElement('div');
    pop.id = 'stbs-quick-pop';
    pop.dataset.qpMode = mode;
    pop.dataset.qpForm = mode === 'phone' ? 'sheet' : 'popover';
    if (getEffectiveThemeMode() === 'light') pop.classList.add('stbs-ui-light');

    const headHtml = (extraClass = '') => `
        <div class="stbs-qp-head ${extraClass}">
            <div class="stbs-qp-headmain">
                <span class="stbs-qp-av" id="stbs-qp-av-zoom" title="点击查看 256×256 原图"></span>
                <span class="stbs-qp-title">${escapeHtml(displayName)}${isAliased ? ` <small>→ ${escapeHtml(norm)}</small>` : ''}</span>
            </div>
            <button type="button" class="stbs-qp-close" aria-label="关闭">×</button>
        </div>`;

    if (mode === 'phone') {
        // 手机：底部 Sheet；Sheet 内不开二级（配色 / 样式 点一下换下一个；其余低频去角色 App）
        pop.innerHTML = `
            <div class="stbs-qp-sheet-grabber" aria-hidden="true"></div>
            ${headHtml('is-sheet')}
            <div class="stbs-qp-sheet-sets"><span>头像套系</span><b id="stbs-qp-sets-cur">读取中…</b></div>
            <div class="stbs-qp-sheet-grid">
                <button type="button" class="stbs-qp-sheet-btn" data-sheet-act="palette"><span class="k">配色</span><span class="v" id="stbs-qp-sheet-pal">当前</span><span class="nx" id="stbs-qp-sheet-pal-nx"></span></button>
                <button type="button" class="stbs-qp-sheet-btn" data-sheet-act="style"><span class="k">样式</span><span class="v" id="stbs-qp-sheet-style">当前</span><span class="nx" id="stbs-qp-sheet-style-nx"></span></button>
                <button type="button" class="stbs-qp-sheet-btn" data-sheet-act="reroll"><span class="k">重摇</span><span class="v">随机换一批</span></button>
                <button type="button" class="stbs-qp-sheet-btn is-pri" data-sheet-act="gen"><span class="k">生成头像</span><span class="v">加入生图队列</span></button>
            </div>
            <div id="stbs-qp-gen-status" class="stbs-qp-note" style="margin-top:8px;"></div>
            ${linkHtml}
            <button type="button" class="stbs-qp-sheet-more" id="stbs-qp-open-all">更多设置：头像链接 / 性别 / 定制样式 / 套系 ›</button>
        `;
    } else {
        // 桌面 / 平板：锚定 Popover，常用外露 + 「更多」展开低频项
        pop.innerHTML = `
            ${headHtml()}
            <div class="stbs-qp-sec stbs-qp-freq">
                <div class="stbs-qp-row"><label>配色</label><select id="stbs-qp-palette" class="stbs-select"><option value="">自动</option>${palettes.map((p) => `<option value="${escapeHtml(p.id)}" ${ov.paletteId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}${p.enabled ? '' : '（已停用）'}</option>`).join('')}</select></div>
                <div class="stbs-qp-row"><label>样式</label><select id="stbs-qp-style" class="stbs-select"><option value="">自动</option>${styles.map((st) => `<option value="${escapeHtml(st.id)}" ${ov.styleId === st.id ? 'selected' : ''}>${escapeHtml(st.name)}</option>`).join('')}</select></div>
                <div class="stbs-qp-row"><label>${bblType === 'thought' ? '心声动效' : '对白动效'}</label><select id="stbs-qp-motion" class="stbs-select"><option value="">跟随全局</option><option value="none" ${curMotion === 'none' ? 'selected' : ''}>关闭</option>${motions.map((mt) => `<option value="${escapeHtml(mt.id)}" ${curMotion === mt.id ? 'selected' : ''}>${escapeHtml(mt.name)}</option>`).join('')}</select></div>
                <div class="stbs-qp-quick">
                    <button type="button" class="stbs-qp-btn is-pri" id="stbs-qp-gen-av">生成头像</button>
                    <button type="button" class="stbs-qp-btn" id="stbs-qp-reroll">随机</button>
                </div>
                <div id="stbs-qp-gen-status" class="stbs-qp-note" style="margin-top:6px;"></div>
            </div>
            ${linkHtml}
            <button type="button" class="stbs-qp-more-toggle" id="stbs-qp-more-toggle" aria-expanded="false">更多外观与资料 <span aria-hidden="true">⌄</span></button>
            <div class="stbs-qp-more" id="stbs-qp-more" hidden>
                <div class="stbs-qp-row"><label>头像图片链接（留空自动）</label><input class="stbs-input" id="stbs-qp-avatar" placeholder="https://..." value="${escapeHtml(ov.avatarUrl || '')}" /></div>
                <div class="stbs-qp-row"><label>性别</label><div class="stbs-qp-gender-group">${[['female', '女'], ['male', '男'], ['unknown', '未知']].map(([g, lb]) => `<button type="button" class="stbs-qp-gbtn ${curGender === g ? 'active' : ''}" data-g="${g}">${lb}</button>`).join('')}</div></div>
                <div class="stbs-qp-row"><label>专属外观</label><button type="button" class="stbs-qp-btn" id="stbs-qp-custom-style">定制样式…</button></div>
                <div class="stbs-qp-sets-row"><button type="button" class="stbs-qp-btn" id="stbs-qp-sets-toggle" aria-expanded="false">头像套系</button><span class="stbs-qp-note" id="stbs-qp-sets-cur"></span></div>
                <div id="stbs-qp-sets-panel" class="stbs-qp-sets" hidden></div>
                ${isAliased ? '<div class="stbs-qp-row"><button type="button" class="stbs-qp-btn" id="stbs-qp-unalias">拆开别名归并</button></div>' : ''}
                <div class="stbs-qp-foot"><button type="button" class="stbs-qp-btn" id="stbs-qp-open-all">打开角色 App</button></div>
            </div>
        `;
    }

    document.body.appendChild(pop);
    quickPop = pop;
    openState = { pop, mode, toolOpen: false, toolCancel: null };

    const showBackdrop = () => {
        if (quickBackdrop) return;
        quickBackdrop = document.createElement('div');
        quickBackdrop.id = 'stbs-quick-backdrop';
        quickBackdrop.onclick = closeQuickPopover;
        document.body.appendChild(quickBackdrop);
    };
    if (mode === 'phone') showBackdrop();

    const layout = () => {
        if (mode === 'phone' || pop.dataset.qpForm === 'sheet') return;
        const pr = pop.getBoundingClientRect();
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        let top = rect.bottom + 8;
        if (top + pr.height > vh - 10) top = rect.top - pr.height - 8;
        if (top < 8) {
            if (mode === 'tablet') {
                // 平板上下余量不足 → 降级底部 Sheet
                pop.dataset.qpForm = 'sheet';
                pop.style.left = '';
                pop.style.top = '';
                showBackdrop();
                return;
            }
            top = Math.max(8, vh - pr.height - 8);
        }
        const left = Math.max(10, Math.min(rect.left, Math.max(10, vw - pr.width - 10)));
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(Math.max(8, top))}px`;
    };
    if (mode !== 'phone') {
        pop.style.visibility = 'hidden';
        layout();
        pop.style.visibility = 'visible';
    }

    escHandler = (e) => {
        if (e.key !== 'Escape') return;
        if (shouldIgnoreEscClose(e)) return;
        e.stopPropagation();
        closeQuickPopover();
    };
    document.addEventListener('keydown', escHandler, true);

    // ---- 共用：targetProfile 解析 / 写回 ----
    const ensureOv = () => {
        if (!targetProfile) {
            targetProfile = findTargetProfile() || createIdentityProfile(kind, {
                name: displayName || norm,
                isGlobal: kind === 'user',
                chatKey: getCurrentChatKey(),
            });
            bubble.dataset.stbsProfileId = targetProfile.id;
        }
        return targetProfile;
    };
    const doGenAvatar = () => {
        const stEl = pop.querySelector('#stbs-qp-gen-status');
        enqueueAvatarTasks([{
            targetKind: kind,
            targetProfileId: targetProfile?.id || bubble.dataset.stbsProfileId || '',
            targetNorm: norm,
            targetName: displayName,
            slotId: moodBkt || '__main__',
            slotLabel: moodName,
            alsoSetMain: Boolean(moodBkt),
            autoPlace: true,
            prompt: '',
            aiWriteIfEmpty: true,
            moodName: moodName || '平静自然',
        }]);
        if (stEl) stEl.textContent = '已加入后台生图队列，可随时关闭';
    };
    const doReroll = () => {
        const t = ensureOv();
        delete t.paletteId; delete t.styleId; delete t.dialogueMotion; delete t.thoughtMotion;
        t.rerollSalt = (Number(t.rerollSalt) || 0) + 1;
        saveSettings();
        if (mode !== 'phone') {
            ['#stbs-qp-palette', '#stbs-qp-style', '#stbs-qp-motion'].forEach((id) => { const el = pop.querySelector(id); if (el) el.value = ''; });
            enhanceBubbleSelects(pop);
        } else {
            paintSheetLabels();
        }
        onRerenderAll();
        notify(`已更新「${displayName}」的外观`);
    };
    const paintSetsCur = () => {
        const el = pop.querySelector('#stbs-qp-sets-cur');
        if (!el) return;
        import('./avatar-sets.js').then(({ getActiveAvatarSetIdFor, listAvatarSetsFor }) => {
            const mine = listAvatarSetsFor(norm);
            const cur = mine.find((s) => s.id === getActiveAvatarSetIdFor(norm));
            el.textContent = mine.length ? `${mine.length} 套${cur ? ' · ' + cur.name : ''}` : '暂无套系';
        }).catch(() => {});
    };
    // 手机 Sheet：按钮上直接给出「当前生效名 + 下一项」（自动时解析出生效项），点之前心里有数
    const sheetPickInfo = (which) => {
        const isPal = which === 'palette';
        const pool = isPal ? getEnabledPalettes() : getEnabledStyles();
        const all = isPal ? getAllPalettes() : getAllStyles();
        const key = isPal ? 'paletteId' : 'styleId';
        let effId = ov[key] || '';
        let effName = '';
        if (!effId) {
            try {
                const rv = resolveCharacterVisual({ rawName: norm, isUnknown: false, messageSeed: '', profileOverride: targetProfile || null });
                const obj = isPal ? rv?.palette : rv?.style;
                if (obj) { effId = obj.id || ''; effName = obj.name || ''; }
            } catch { /* ignore */ }
        }
        if (!effName) effName = (all.find((x) => x.id === effId) || {}).name || '自动';
        let next = null;
        if (pool.length) {
            const curIdx = pool.findIndex((x) => x.id === effId);
            next = pool[(curIdx + 1) % pool.length];
            if (!next) next = pool[0];
        }
        return { effId, effName, next };
    };
    const paintSheetLabels = () => {
        const put = (which, vId, nxId) => {
            const vEl = pop.querySelector(vId);
            const nxEl = pop.querySelector(nxId);
            const info = sheetPickInfo(which);
            if (vEl) vEl.textContent = `当前 · ${info.effName}`;
            if (nxEl) nxEl.textContent = info.next ? `下一项 · ${info.next.name}` : '无下一项';
        };
        put('palette', '#stbs-qp-sheet-pal', '#stbs-qp-sheet-pal-nx');
        put('style', '#stbs-qp-sheet-style', '#stbs-qp-sheet-style-nx');
    };
    const cyclePick = (which) => {
        const t = ensureOv();
        const pool = which === 'palette' ? getEnabledPalettes() : getEnabledStyles();
        const key = which === 'palette' ? 'paletteId' : 'styleId';
        if (!pool.length) { notify(which === 'palette' ? '没有可用的配色' : '没有可用的样式', 'warning'); return; }
        const info = sheetPickInfo(which);
        const curIdx = pool.findIndex((x) => x.id === info.effId);
        const next = pool[(curIdx + 1) % pool.length] || pool[0];
        t[key] = next.id;
        ov[key] = next.id;
        saveSettings();
        onRerenderAll();
        paintSheetLabels();
        notify(which === 'palette' ? `配色：${next.name}` : `样式：${next.name}`);
    };

    // ---- 双装联动：联系 TA（单装零 DOM） ----
    bindLinkQuick(pop, { displayName, norm, bubble, notify, close: closeQuickPopover });

    // ---- 头像 / 关闭 / 通用 ----
    pop.querySelector('.stbs-qp-close').onclick = closeQuickPopover;
    const avZoom = pop.querySelector('#stbs-qp-av-zoom');
    if (avZoom && activeAvRef) {
        const applyAv = (u) => { if (u) avZoom.style.backgroundImage = `url("${u.replace(/"/g, '\\"')}")`; };
        if (isIdbRef(activeAvRef)) { const c = resolveIdbAvatarUrl(activeAvRef, applyAv); if (c) applyAv(c); } else applyAv(activeAvRef);
        avZoom.onclick = () => openAvatarLightbox({ ref: activeAvRef, title: displayName, notify });
    }

    if (mode === 'phone') {
        paintSheetLabels();
        paintSetsCur();
        pop.querySelectorAll('.stbs-qp-sheet-btn').forEach((btn) => {
            btn.onclick = () => {
                const act = btn.dataset.sheetAct;
                if (act === 'palette') cyclePick('palette');
                else if (act === 'style') cyclePick('style');
                else if (act === 'reroll') doReroll();
                else if (act === 'gen') doGenAvatar();
            };
        });
        pop.querySelector('#stbs-qp-open-all').onclick = () => { closeQuickPopover(); openCharsTab(); };
        return;
    }

    // ---- 桌面 / 平板：常用项 ----
    enhanceBubbleSelects(pop);
    pop.querySelector('#stbs-qp-palette').onchange = (ev) => { const t = ensureOv(); if (ev.target.value) t.paletteId = ev.target.value; else delete t.paletteId; ov.paletteId = ev.target.value || ''; saveSettings(); onRerenderAll(); };
    pop.querySelector('#stbs-qp-style').onchange = (ev) => { const t = ensureOv(); if (ev.target.value) t.styleId = ev.target.value; else delete t.styleId; ov.styleId = ev.target.value || ''; saveSettings(); onRerenderAll(); };
    pop.querySelector('#stbs-qp-motion').onchange = (ev) => { const t = ensureOv(); const k = bblType === 'thought' ? 'thoughtMotion' : 'dialogueMotion'; if (ev.target.value) t[k] = ev.target.value; else delete t[k]; saveSettings(); onRerenderAll(); };
    pop.querySelector('#stbs-qp-gen-av').onclick = doGenAvatar;
    pop.querySelector('#stbs-qp-reroll').onclick = doReroll;

    // ---- 更多（低频） ----
    const moreToggle = pop.querySelector('#stbs-qp-more-toggle');
    const moreEl = pop.querySelector('#stbs-qp-more');
    moreToggle.onclick = () => {
        const next = moreEl.hidden;
        moreEl.hidden = !next;
        moreToggle.setAttribute('aria-expanded', next ? 'true' : 'false');
        moreToggle.classList.toggle('is-open', next);
        layout();
    };
    const unaliasBtn = pop.querySelector('#stbs-qp-unalias');
    if (unaliasBtn) unaliasBtn.onclick = () => {
        const cur = getSettings();
        if (cur.aliases) delete cur.aliases[rawNorm];
        if (!Array.isArray(cur.aliasBlocklist)) cur.aliasBlocklist = [];
        if (!cur.aliasBlocklist.includes(rawNorm)) cur.aliasBlocklist.push(rawNorm);
        saveSettings(); onRerenderAll(); closeQuickPopover(); notify(`已拆分「${displayName}」`);
    };
    pop.querySelector('#stbs-qp-avatar').onchange = (ev) => { const t = ensureOv(); const u = ev.target.value.trim(); if (u) t.avatarUrl = u; else delete t.avatarUrl; saveSettings(); onRerenderAll(); };
    pop.querySelectorAll('.stbs-qp-gbtn').forEach((btn) => {
        btn.onclick = () => { ensureOv().gender = btn.dataset.g; saveSettings(); pop.querySelectorAll('.stbs-qp-gbtn').forEach((b) => b.classList.toggle('active', b === btn)); onRerenderAll(); };
    });
    pop.querySelector('#stbs-qp-custom-style').onclick = () => {
        const anchorRect = pop.getBoundingClientRect();
        const existing = getAllStyles().find((x) => x.id === ov.styleId && x.isCustom) || { name: `${displayName}专属`, badge: '专属' };
        openState.toolOpen = true;
        openState.toolCancel = () => { openState.toolOpen = false; openState.toolCancel = null; injectCustomStylesCss(); onRerenderAll(); };
        openStyleToolWindow(anchorRect, {
            existing,
            notify,
            onPreview: (draft) => {
                injectCustomStylesCss(draft);
                document.querySelectorAll(`.stbs-bubble[data-stbs-norm="${CSS.escape(norm)}"]`).forEach((el) => { el.className = el.className.replace(/stbs-style-[^\s]+/, 'stbs-style-__preview__'); });
            },
            onCancel: () => { openState.toolOpen = false; openState.toolCancel = null; injectCustomStylesCss(); onRerenderAll(); },
            onSaved: (saved) => {
                openState.toolOpen = false; openState.toolCancel = null;
                ensureOv().styleId = saved.id;
                saveSettings(); onRerenderAll(); closeQuickPopover();
                notify(`已为「${displayName}」应用专属样式`, 'success');
            },
        });
    };
    // 套系入口归位：浮层内列表切换，管理跳图库→相簿
    const setsToggle = pop.querySelector('#stbs-qp-sets-toggle');
    const setsPanel = pop.querySelector('#stbs-qp-sets-panel');
    paintSetsCur();
    setsToggle.onclick = () => {
        const open = setsPanel.hidden;
        setsPanel.hidden = !open;
        setsToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (!open) { layout(); return; }
        import('./ui-avatar-sets.js').then(({ renderQuickSetList }) => {
            renderQuickSetList(setsPanel, {
                norm, displayName, kind, notify, onRerenderAll,
                onOpenSetsTab: () => { closeQuickPopover(); openSetsTab?.(displayName); },
            });
        });
        layout();
    };
    pop.querySelector('#stbs-qp-open-all').onclick = () => { closeQuickPopover(); openCharsTab(); };
}
