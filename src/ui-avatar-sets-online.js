/**
 * ST-BubbleSkin · 在线套系列表（复用样式库/配色库的远程目录机制，索引放在仓库 presets/avatar-sets/index.json）
 */

import { escapeHtml } from './utils.js';
import { importAvatarSetBundle } from './avatar-sets.js';

export const ONLINE_SET_INDEX = {
    url: 'https://cdn.jsdelivr.net/gh/909446008/ST-BubbleSkin@main/presets/avatar-sets/index.json',
    mirrors: [
        'https://fastly.jsdelivr.net/gh/909446008/ST-BubbleSkin@main/presets/avatar-sets/index.json',
        'https://raw.githubusercontent.com/909446008/ST-BubbleSkin/main/presets/avatar-sets/index.json',
    ],
};

async function fetchIndex() {
    const urls = [ONLINE_SET_INDEX.url, ...ONLINE_SET_INDEX.mirrors];
    let lastErr = null;
    for (const u of urls) {
        try {
            const ctl = new AbortController();
            const t = setTimeout(() => ctl.abort(), 12000);
            const res = await fetch(u, { cache: 'no-cache', signal: ctl.signal });
            clearTimeout(t);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            if (Array.isArray(data?.sets)) return data.sets;
        } catch (err) { lastErr = err; }
    }
    throw lastErr || new Error('获取失败');
}

async function fetchSetFile(file) {
    const base = ONLINE_SET_INDEX.url.replace(/index\.json$/, '');
    const urls = [base + file, ...ONLINE_SET_INDEX.mirrors.map((m) => m.replace(/index\.json$/, '') + file)];
    for (const u of urls) {
        try {
            const ctl = new AbortController();
            const t = setTimeout(() => ctl.abort(), 20000);
            const res = await fetch(u, { cache: 'no-cache', signal: ctl.signal });
            clearTimeout(t);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return await res.json();
        } catch { /* next mirror */ }
    }
    throw new Error('下载失败');
}

export function renderOnlineSets(slot, { notify, onImported }) {
    slot.innerHTML = `
        <div class="stbs-avset-online">
            <div class="stbs-row" style="justify-content:space-between;">
                <b>在线套系</b>
                <div style="display:flex; gap:6px;">
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ao-refresh">刷新</button>
                    <button type="button" class="stbs-btn stbs-btn-sm" id="stbs-ao-close">收起</button>
                </div>
            </div>
            <div class="stbs-muted" id="stbs-ao-status">正在获取…</div>
            <div class="stbs-avset-grid" id="stbs-ao-grid" style="display:none;"></div>
        </div>
    `;
    const status = slot.querySelector('#stbs-ao-status');
    const grid = slot.querySelector('#stbs-ao-grid');
    slot.querySelector('#stbs-ao-close').onclick = () => { slot.innerHTML = ''; };
    const load = async () => {
        status.textContent = '正在获取…';
        grid.style.display = 'none';
        try {
            const list = await fetchIndex();
            status.textContent = list.length ? `共 ${list.length} 套` : '暂无在线套系';
            grid.innerHTML = '';
            for (const item of list) {
                const el = document.createElement('div');
                el.className = 'stbs-avset-item';
                el.innerHTML = `
                    <div class="stbs-avset-cover" style="background-image:url('${escapeHtml(item.cover || '')}');">${item.cover ? '' : '套'}</div>
                    <div class="stbs-avset-info">
                        <div class="stbs-avset-name">${escapeHtml(item.name || '未命名')}</div>
                        <div class="stbs-avset-meta">${escapeHtml(item.author || '')}${item.tags?.length ? ' · ' + item.tags.map(escapeHtml).join(' / ') : ''}</div>
                    </div>
                    <button type="button" class="stbs-btn stbs-btn-sm stbs-btn-primary stbs-ao-add">添加</button>
                `;
                el.querySelector('.stbs-ao-add').onclick = async (e) => {
                    const btn = e.currentTarget;
                    btn.disabled = true; btn.textContent = '添加中…';
                    try {
                        const bundle = await fetchSetFile(item.file);
                        const set = await importAvatarSetBundle(bundle, { scope: 'global' });
                        notify(`已添加「${set.name}」`, 'success');
                        onImported?.();
                    } catch (err) {
                        notify(`添加失败：${err.message}`, 'error');
                    } finally { btn.disabled = false; btn.textContent = '添加'; }
                };
                grid.appendChild(el);
            }
            grid.style.display = 'grid';
        } catch (err) {
            status.textContent = `获取失败：${err.message}`;
        }
    };
    slot.querySelector('#stbs-ao-refresh').onclick = load;
    load();
}
