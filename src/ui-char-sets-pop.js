/**
 * ST-BubbleSkin · 角色行「套系」就地浮层：存为套系 + 切换套系 + 恢复自动，不离开角色页
 */
import { escapeHtml, normalizeName } from './utils.js';
import { resolveIdbAvatarUrl, isIdbRef } from './avatar-store.js';
import { getMoodBuckets } from './palettes.js';
import { listAvatarSetsFor, getAvatarSetCoverRef, saveAsAvatarSet, applyAvatarSet, getActiveAvatarSetIdFor, detachAvatarSetFor } from './avatar-sets.js';
import { openNameDialog } from './ui-avatar-sets.js';
import { getOverlayRoot } from './overlay-root.js';

let popEl = null;

function closeSetsPopover() {
    if (popEl) { popEl.remove(); popEl = null; }
    document.getElementById('stbs-avset-menu')?.remove();
}

function cover(el, ref) {
    if (!ref) { el.textContent = '套'; return; }
    const apply = (u) => { if (u) { el.style.backgroundImage = `url("${String(u).replace(/"/g, '\\"')}")`; el.textContent = ''; } };
    if (isIdbRef(ref)) { const c = resolveIdbAvatarUrl(ref, apply); if (c) apply(c); }
    else apply(ref);
}

export function openCharSetsPopover(anchor, { norm, displayName, kind = 'character', notify, onRerenderAll, onOpenSetsTab }) {
    if (popEl && popEl.__anchor === anchor) { closeSetsPopover(); return; }
    closeSetsPopover();
    const target = norm || displayName;
    const sets = listAvatarSetsFor(target);
    const active = getActiveAvatarSetIdFor(target);
    const buckets = getMoodBuckets();
    const pop = document.createElement('div');
    pop.id = 'stbs-char-sets-pop';
    pop.className = 'stbs-cs-pop';
    pop.innerHTML = `
        <div class="stbs-cs-head">
            <b>头像套系</b>
            <button type="button" class="stbs-cs-close" aria-label="关闭">×</button>
        </div>
        <div class="stbs-cs-list">
            ${sets.length ? sets.map((s) => {
                const mine = (s.entries || []).filter((e) => normalizeName(e.name) === normalizeName(target)).length;
                return `
                <button type="button" class="stbs-cs-item ${s.id === active ? 'is-active' : ''}" data-sid="${escapeHtml(s.id)}">
                    <span class="stbs-cs-cover"></span>
                    <span class="stbs-cs-info">
                        <span class="stbs-cs-name">${escapeHtml(s.name)}</span>
                        <span class="stbs-cs-meta">${mine} / ${buckets.length + 1} 槽位${(s.tags || []).length ? ' · ' + s.tags.map(escapeHtml).join(' / ') : ''}</span>
                    </span>
                    ${s.id === active ? '<span class="stbs-qs-cur">使用中</span>' : ''}
                </button>`;
            }).join('') : '<div class="stbs-muted" style="padding:8px 4px; font-size:12px;">这个角色还没有套系</div>'}
        </div>
        <div class="stbs-cs-foot">
            ${active ? '<button type="button" class="stbs-qs-act" data-act="detach">恢复自动</button>' : ''}
            <button type="button" class="stbs-qs-act" data-act="save">存为套系</button>
            <button type="button" class="stbs-qs-act" data-act="manage">管理套系</button>
        </div>
    `;
    getOverlayRoot().appendChild(pop);
    pop.__anchor = anchor;
    popEl = pop;
    const r = anchor.getBoundingClientRect();
    const pw = 260;
    const left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw));
    const top = r.bottom + 6 + 300 > window.innerHeight ? Math.max(8, r.top - 306) : r.bottom + 6;
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;

    const refresh = () => { closeSetsPopover(); openCharSetsPopover(anchor, { norm, displayName, kind, notify, onRerenderAll, onOpenSetsTab }); };
    pop.querySelector('.stbs-cs-close').onclick = closeSetsPopover;
    pop.querySelectorAll('.stbs-cs-item').forEach((el) => {
        const s = sets.find((x) => x.id === el.dataset.sid);
        if (s) cover(el.querySelector('.stbs-cs-cover'), getAvatarSetCoverRef(s));
        el.onclick = (ev) => {
            ev.stopPropagation();
            const res = applyAvatarSet(s.id, { onlyName: target, onlyKind: kind });
            onRerenderAll();
            notify(res.applied ? `已切换到「${s.name}」` : '这套里没有这个角色', res.applied ? 'success' : 'warning');
            refresh();
        };
    });
    pop.querySelector('[data-act="save"]').onclick = (ev) => {
        ev.stopPropagation();
        closeSetsPopover();
        openNameDialog({
            anchor,
            title: '存为套系',
            defaultName: `${displayName} · 套系`,
            onSubmit: ({ name, tags, scope }) => {
                try {
                    const set = saveAsAvatarSet({ name, tags, scope, names: [target] });
                    notify(`已保存「${set.name}」`, 'success');
                    onRerenderAll();
                    closeSetsPopover();
                    openCharSetsPopover(anchor, { norm, displayName, kind, notify, onRerenderAll, onOpenSetsTab });
                } catch (err) { notify(err.message, 'error'); return false; }
            },
        });
    };
    const det = pop.querySelector('[data-act="detach"]');
    if (det) det.onclick = (ev) => { ev.stopPropagation(); detachAvatarSetFor(target); onRerenderAll(); notify('已恢复自动外观'); refresh(); };
    pop.querySelector('[data-act="manage"]').onclick = (ev) => { ev.stopPropagation(); closeSetsPopover(); onOpenSetsTab?.(displayName); };

    setTimeout(() => {
        const onDown = (ev) => { if (popEl && !popEl.contains(ev.target) && !anchor.contains(ev.target)) { closeSetsPopover(); document.removeEventListener('pointerdown', onDown, true); } };
        document.addEventListener('pointerdown', onDown, true);
    }, 0);
}
