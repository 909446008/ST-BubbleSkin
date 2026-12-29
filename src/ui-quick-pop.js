/**
 * ST-BubbleSkin · 正文气泡角色快捷浮层（从 ui.js 独立拆出）
 */

import { escapeHtml } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getAllPalettes, getAllStyles } from './palettes.js';
import { getAllMotions } from './motion.js';
import { resolveGender } from './gender.js';
import { injectCustomStylesCss } from './styles.js';
import { renderVisualStyleEditor } from './style-editor.js';
import { buildAvatarPromptWithAI, generateAvatarImage } from './image-gen.js';
import { saveAvatarBlob, deleteAvatarBlob, isIdbRef, idbRefToKey, collectUsedAvatarRefs, resolveIdbAvatarUrl } from './avatar-store.js';
import { openAvatarLightbox } from './ui-avatar-lightbox.js';

let quickPop = null;
let quickBackdrop = null;
let bound = false;

export function closeQuickPopover() {
    if (quickPop) { quickPop.remove(); quickPop = null; }
    if (quickBackdrop) { quickBackdrop.remove(); quickBackdrop = null; }
}

export function bindQuickPopoverTrigger(deps) {
    if (bound) return;
    bound = true;
    document.addEventListener('click', (e) => {
        if (quickPop && !quickPop.contains(e.target) && !e.target.closest?.('.stbs-avatar, .stbs-name')) {
            closeQuickPopover();
        }
        const trigger = e.target.closest?.('.stbs-avatar, .stbs-name');
        if (!trigger) return;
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

function openQuickPopover(bubble, rect, displayName, norm, { getEffectiveThemeMode, notify, onRerenderAll, openCharsTab }) {
    closeQuickPopover();
    const s = getSettings();
    const ov = s.characterOverrides[norm] || {};
    const palettes = getAllPalettes();
    const styles = getAllStyles();
    const motions = getAllMotions();
    const bblType = bubble.dataset.stbsType || 'dialogue';
    const curMotion = bblType === 'thought' ? ov.thoughtMotion : ov.dialogueMotion;
    const curGender = ov.gender || resolveGender(displayName, false).gender;
    const rawNorm = bubble.dataset.stbsRawNorm || norm;
    const isAliased = rawNorm && rawNorm !== norm;
    const moodBkt = bubble.dataset.stbsMoodBucket || '';
    const activeAvRef = (moodBkt && ov.moodAvatars?.[moodBkt]) || ov.avatarUrl || bubble.querySelector('.stbs-avatar-img')?.getAttribute('src') || '';

    const pop = document.createElement('div');
    pop.id = 'stbs-quick-pop';
    if (getEffectiveThemeMode() === 'light') pop.classList.add('stbs-ui-light');
    pop.innerHTML = `
        <div class="stbs-qp-head">
            <div style="display:flex; align-items:center; gap:7px; min-width:0;">
                ${activeAvRef ? '<span class="stbs-qp-av" id="stbs-qp-av-zoom" title="点击查看 256×256 原图"></span>' : ''}
                <span class="stbs-qp-title">${escapeHtml(displayName)}${isAliased ? ` <small style="opacity:.65;">→ ${escapeHtml(norm)}</small>` : ''}</span>
            </div>
            <button type="button" class="stbs-qp-close" aria-label="关闭">×</button>
        </div>
        ${isAliased ? '<div class="stbs-qp-row"><button type="button" class="stbs-btn stbs-btn-sm" id="stbs-qp-unalias">拆开别名归并</button></div>' : ''}
        <div class="stbs-qp-row"><label>配色</label><select id="stbs-qp-palette"><option value="">自动</option>${palettes.map((p) => `<option value="${escapeHtml(p.id)}" ${ov.paletteId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}${p.enabled ? '' : '（已停用）'}</option>`).join('')}</select></div>
        <div class="stbs-qp-row"><label>样式</label><select id="stbs-qp-style"><option value="">自动</option>${styles.map((st) => `<option value="${escapeHtml(st.id)}" ${ov.styleId === st.id ? 'selected' : ''}>${escapeHtml(st.name)}</option>`).join('')}</select></div>
        <div class="stbs-qp-row"><label>${bblType === 'thought' ? '心声动效' : '对白动效'}</label><select id="stbs-qp-motion"><option value="">跟随全局</option><option value="none" ${curMotion === 'none' ? 'selected' : ''}>关闭</option>${motions.map((mt) => `<option value="${escapeHtml(mt.id)}" ${curMotion === mt.id ? 'selected' : ''}>${escapeHtml(mt.name)}</option>`).join('')}</select></div>
        <div class="stbs-qp-row"><label>头像图片链接（留空自动）</label><input class="stbs-input" id="stbs-qp-avatar" placeholder="https://..." value="${escapeHtml(ov.avatarUrl || '')}" /></div>
        <div class="stbs-qp-row"><label>性别</label><div class="stbs-qp-gender-group">${[['female', '女'], ['male', '男'], ['unknown', '未知']].map(([g, lb]) => `<button type="button" class="stbs-qp-gbtn ${curGender === g ? 'active' : ''}" data-g="${g}">${lb}</button>`).join('')}</div></div>
        <div id="stbs-qp-custom-slot"></div>
        <div id="stbs-qp-gen-status" class="stbs-muted" style="margin-bottom:4px;"></div>
        <div class="stbs-qp-actions"><button type="button" class="stbs-btn-primary" id="stbs-qp-gen-av">生成头像</button><button type="button" id="stbs-qp-custom-style">定制样式</button><button type="button" id="stbs-qp-reroll">随机</button><button type="button" id="stbs-qp-open-all">更多</button></div>
    `;
    if (window.innerWidth <= 640) {
        quickBackdrop = document.createElement('div');
        quickBackdrop.id = 'stbs-quick-backdrop';
        quickBackdrop.onclick = closeQuickPopover;
        document.body.appendChild(quickBackdrop);
    }
    document.body.appendChild(pop);
    quickPop = pop;
    if (window.innerWidth > 640) {
        const pr = pop.getBoundingClientRect();
        const left = Math.max(10, Math.min(rect.left, window.innerWidth - pr.width - 10));
        const top = rect.bottom + 8 + pr.height > window.innerHeight - 10 ? Math.max(10, rect.top - pr.height - 8) : rect.bottom + 8;
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;
    }

    const ensureOv = () => { const c = getSettings(); if (!c.characterOverrides[norm]) c.characterOverrides[norm] = {}; return c.characterOverrides[norm]; };
    pop.querySelector('.stbs-qp-close').onclick = closeQuickPopover;
    const avZoom = pop.querySelector('#stbs-qp-av-zoom');
    if (avZoom && activeAvRef) {
        const applyAv = (u) => { if (u) avZoom.style.backgroundImage = `url("${u.replace(/"/g, '\\"')}")`; };
        if (isIdbRef(activeAvRef)) { const c = resolveIdbAvatarUrl(activeAvRef, applyAv); if (c) applyAv(c); } else applyAv(activeAvRef);
        avZoom.onclick = () => openAvatarLightbox({ ref: activeAvRef, title: displayName, notify });
    }
    const unaliasBtn = pop.querySelector('#stbs-qp-unalias');
    if (unaliasBtn) unaliasBtn.onclick = () => {
        const cur = getSettings();
        if (cur.aliases) delete cur.aliases[rawNorm];
        if (!Array.isArray(cur.aliasBlocklist)) cur.aliasBlocklist = [];
        if (!cur.aliasBlocklist.includes(rawNorm)) cur.aliasBlocklist.push(rawNorm);
        saveSettings(); onRerenderAll(); closeQuickPopover(); notify(`已拆分「${displayName}」`);
    };
    pop.querySelector('#stbs-qp-avatar').onchange = (ev) => { const t = ensureOv(); const u = ev.target.value.trim(); if (u) t.avatarUrl = u; else delete t.avatarUrl; saveSettings(); onRerenderAll(); };
    pop.querySelector('#stbs-qp-gen-av').onclick = async (e) => {
        const btn = e.currentTarget; const stEl = pop.querySelector('#stbs-qp-gen-status');
        btn.disabled = true; stEl.textContent = 'AI 编写头像提示词…';
        try {
            const promptText = await buildAvatarPromptWithAI({ norm, displayName, moodName: bubble.dataset.stbsMood || '平静自然' });
            const blob = await generateAvatarImage({ prompt: promptText, onProgress: (m) => { stEl.textContent = m; } });
            const ref = await saveAvatarBlob(`main_${norm}_${Date.now().toString(36)}`, blob);
            const target = ensureOv(); const oldMain = target.avatarUrl; const oldMood = moodBkt ? target.moodAvatars?.[moodBkt] : '';
            target.avatarUrl = ref;
            if (moodBkt) { if (!target.moodAvatars) target.moodAvatars = {}; target.moodAvatars[moodBkt] = ref; }
            saveSettings();
            const used = collectUsedAvatarRefs(getSettings()); const locked = new Set(getSettings().lockedAvatarKeys || []);
            for (const o of [oldMain, oldMood]) { if (isIdbRef(o) && !used.has(o) && !locked.has(idbRefToKey(o))) await deleteAvatarBlob(o); }
            onRerenderAll(); stEl.textContent = '头像已更新'; notify(`已生成「${displayName}」头像`, 'success');
        } catch (err) { stEl.textContent = `失败：${err.message}`; notify(err.message, 'error'); } finally { btn.disabled = false; }
    };
    pop.querySelector('#stbs-qp-custom-style').onclick = () => {
        const slot = pop.querySelector('#stbs-qp-custom-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; injectCustomStylesCss(); return; }
        pop.style.width = '340px';
        renderVisualStyleEditor(slot, {
            existing: styles.find((x) => x.id === ov.styleId && x.isCustom) || { name: `${displayName}专属`, badge: '专属' }, notify,
            onPreview: (draft) => { injectCustomStylesCss(draft); document.querySelectorAll(`.stbs-bubble[data-stbs-norm="${CSS.escape(norm)}"]`).forEach((el) => { el.className = el.className.replace(/stbs-style-[^\s]+/, 'stbs-style-__preview__'); }); },
            onCancel: () => { injectCustomStylesCss(); onRerenderAll(); },
            onSaved: (saved) => { ensureOv().styleId = saved.id; saveSettings(); onRerenderAll(); closeQuickPopover(); notify(`已为「${displayName}」应用专属样式`, 'success'); },
        });
    };
    pop.querySelector('#stbs-qp-palette').onchange = (ev) => { const t = ensureOv(); if (ev.target.value) t.paletteId = ev.target.value; else delete t.paletteId; saveSettings(); onRerenderAll(); };
    pop.querySelector('#stbs-qp-style').onchange = (ev) => { const t = ensureOv(); if (ev.target.value) t.styleId = ev.target.value; else delete t.styleId; saveSettings(); onRerenderAll(); };
    pop.querySelector('#stbs-qp-motion').onchange = (ev) => { const t = ensureOv(); const k = bblType === 'thought' ? 'thoughtMotion' : 'dialogueMotion'; if (ev.target.value) t[k] = ev.target.value; else delete t[k]; saveSettings(); onRerenderAll(); };
    pop.querySelectorAll('.stbs-qp-gbtn').forEach((btn) => { btn.onclick = () => { ensureOv().gender = btn.dataset.g; saveSettings(); pop.querySelectorAll('.stbs-qp-gbtn').forEach((b) => b.classList.toggle('active', b === btn)); onRerenderAll(); }; });
    pop.querySelector('#stbs-qp-reroll').onclick = () => { const t = ensureOv(); delete t.paletteId; delete t.styleId; delete t.dialogueMotion; delete t.thoughtMotion; t.rerollSalt = (Number(t.rerollSalt) || 0) + 1; saveSettings(); ['#stbs-qp-palette', '#stbs-qp-style', '#stbs-qp-motion'].forEach((id) => { pop.querySelector(id).value = ''; }); onRerenderAll(); notify(`已更新「${displayName}」的外观`); };
    pop.querySelector('#stbs-qp-open-all').onclick = () => { closeQuickPopover(); openCharsTab(); };
}
