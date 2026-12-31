/**
 * ST-BubbleSkin · 情绪图标选择器（离线速选 + Iconify 在线中英文检索 + 透明贴纸上传）
 */

import { escapeHtml, shouldIgnoreEscClose } from './utils.js';
import { saveStickerBlob } from './avatar-store.js';
import { getOverlayRoot } from './overlay-root.js';
import {
    ICONIFY_COLLECTIONS,
    QUICK_OFFLINE_ICONS,
    searchIconifyIcons,
    createMoodIconElement,
} from './mood-icons.js';

let openIcp = null;

export function openMoodIconPicker({ currentIcon = '', title = '选择图标', onPick, onReset, notify, anchor = null } = {}) {
    if (typeof document === 'undefined') return;
    if (anchor && openIcp && openIcp.anchor === anchor) { try { openIcp.close(); } catch { /* ignore */ } return; }
    if (openIcp) { try { openIcp.close(); } catch { /* ignore */ } }
    if (!anchor) document.getElementById('stbs-icp-mask')?.remove();

    const usePop = Boolean(anchor && anchor.getBoundingClientRect);
    const mask = document.createElement('div');
    mask.className = usePop ? 'stbs-icp-pop' : 'stbs-av-lightbox-mask';
    if (!usePop) mask.id = 'stbs-icp-mask';
    const card = document.createElement('div');
    card.className = usePop ? 'stbs-avlib-card stbs-icp-card' : 'stbs-avlib-card';
    card.innerHTML = `
        <div class="stbs-row">
            <strong style="font-size:14px;">${escapeHtml(title)}</strong>
            <div style="display:flex; gap:6px;">
                ${onReset ? '<button type="button" class="stbs-btn stbs-btn-sm" id="stbs-icp-reset">恢复默认</button>' : ''}
                <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-icp-close">关闭</button>
            </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px;">
            <span class="stbs-muted">常用图标</span>
            <div class="stbs-icp-grid" id="stbs-icp-offline" style="max-height:112px;"></div>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px; border-top:1px solid var(--stbs-ui-border-soft); padding-top:8px;">
            <div class="stbs-row" style="gap:6px;">
                <select class="stbs-select" id="stbs-icp-col" style="width:auto; min-width:118px;">
                    ${ICONIFY_COLLECTIONS.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}
                </select>
                <input class="stbs-input" id="stbs-icp-q" placeholder="搜索图标（支持中/英文，如：火焰、花、heart）" style="flex:1; min-width:140px;" />
                <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-icp-search">搜索</button>
            </div>
            <div id="stbs-icp-status" class="stbs-muted">输入关键词从开源图标库点选</div>
            <div class="stbs-icp-grid" id="stbs-icp-online"></div>
        </div>
        <div class="stbs-row" style="border-top:1px solid var(--stbs-ui-border-soft); padding-top:8px; gap:6px;">
            <input class="stbs-input" id="stbs-icp-manual" placeholder="或输入 Emoji / 符号 / 图片链接" value="${escapeHtml(currentIcon)}" style="flex:1; min-width:140px;" />
            <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary" id="stbs-icp-apply">确定</button>
            <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-icp-upload">上传贴纸</button>
        </div>
    `;
    mask.appendChild(card);
    getOverlayRoot().appendChild(mask);
    const place = () => {
        if (!usePop) return;
        const r = anchor.getBoundingClientRect();
        const w = Math.min(440, window.innerWidth - 16);
        mask.style.width = `${w}px`;
        const pr = mask.getBoundingClientRect();
        const left = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - w - 8));
        let top = r.bottom + 6;
        if (top + pr.height > window.innerHeight - 8) top = Math.max(8, r.top - pr.height - 6);
        mask.style.left = `${Math.round(left)}px`;
        mask.style.top = `${Math.round(top)}px`;
    };
    if (usePop) { mask.style.visibility = 'hidden'; place(); mask.style.visibility = 'visible'; }

    let onDown = null;
    const close = () => {
        mask.remove();
        document.removeEventListener('keydown', onEsc);
        if (onDown) document.removeEventListener('pointerdown', onDown, true);
        if (openIcp && openIcp.el === mask) openIcp = null;
    };
    const onEsc = (e) => { if (!shouldIgnoreEscClose(e)) close(); };
    onDown = (e) => {
        if (mask.contains(e.target)) return;
        if (anchor && (anchor === e.target || anchor.contains?.(e.target))) return;
        close();
    };
    openIcp = { anchor, el: mask, close };
    document.addEventListener('keydown', onEsc);
    if (usePop) setTimeout(() => { document.addEventListener('pointerdown', onDown, true); }, 0);
    else mask.onclick = (e) => { if (e.target === mask) close(); };
    card.querySelector('#stbs-icp-close').onclick = close;

    const choose = (val) => {
        if (typeof onPick === 'function') onPick(val);
        close();
    };

    const resetBtn = card.querySelector('#stbs-icp-reset');
    if (resetBtn) {
        resetBtn.onclick = () => { if (typeof onReset === 'function') onReset(); close(); };
    }

    const offGrid = card.querySelector('#stbs-icp-offline');
    QUICK_OFFLINE_ICONS.forEach((sym) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'stbs-icp-cell';
        b.style.fontSize = '16px';
        b.textContent = sym;
        b.onclick = () => choose(sym);
        offGrid.appendChild(b);
    });

    const colSel = card.querySelector('#stbs-icp-col');
    const qInp = card.querySelector('#stbs-icp-q');
    const stEl = card.querySelector('#stbs-icp-status');
    const onGrid = card.querySelector('#stbs-icp-online');

    const runSearch = async () => {
        const q = qInp.value.trim();
        if (!q) return;
        stEl.textContent = '检索中…';
        onGrid.innerHTML = '';
        try {
            const list = await searchIconifyIcons(q, colSel.value, 36);
            if (!list.length) {
                stEl.textContent = '未找到匹配图标，换个词试试';
                return;
            }
            stEl.textContent = `找到 ${list.length} 个图标，点击直接使用`;
            list.forEach((it) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'stbs-icp-cell';
                b.title = `${it.prefix}:${it.name}`;
                b.appendChild(createMoodIconElement(it.ref, b.title));
                b.onclick = () => choose(it.ref);
                onGrid.appendChild(b);
            });
        } catch (err) {
            stEl.textContent = `检索失败：${err.message}`;
        }
    };
    card.querySelector('#stbs-icp-search').onclick = runSearch;
    qInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); } };
    colSel.onchange = () => { if (qInp.value.trim()) runSearch(); };

    card.querySelector('#stbs-icp-apply').onclick = () => {
        const v = card.querySelector('#stbs-icp-manual').value.trim();
        if (!v) return;
        choose(v);
    };

    card.querySelector('#stbs-icp-upload').onclick = () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = 'image/png,image/webp,image/svg+xml,image/gif,image/*';
        inp.onchange = async () => {
            const f = inp.files?.[0];
            if (!f) return;
            try {
                const ref = await saveStickerBlob(`mico_${Date.now().toString(36)}`, f);
                choose(ref);
            } catch (err) {
                if (notify) notify(`上传失败：${err.message}`, 'error');
            }
        };
        inp.click();
    };
}
