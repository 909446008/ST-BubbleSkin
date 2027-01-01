/**
 * ST-BubbleSkin · 正文头像快调「联系 TA」（仅双装渲染）
 * - 单向依赖 STLifeLinkBridge 具名方法，单装零 DOM、零写入、零自动发送
 * - 好友申请结果经 DOM CustomEvent('stll:event') 接收，与桌面轻脉冲共用事件通道
 */
import { escapeHtml } from './utils.js';
import { getLifeLinkBridge } from './bridge.js';

const REQ_ID = 'stbs-ll-req';
const RESULT_ID = 'stbs-ll-result';
let eventsInstalled = false;
const pendingTargets = new Set();
const STYLE_ID = 'stbs-ll-quick-style';

function ensureStyle() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = `
.stbs-qp-linksec { display:flex; flex-direction:column; gap:6px; padding:8px 0 4px; border-top:1px solid var(--stbs-ui-border, var(--border, #303648)); }
.stbs-qp-linkt { font-size:12px; font-weight:600; color:var(--stbs-ui-title, var(--foreground)); }
.stbs-qp-linkt small { font-weight:400; font-size:10.5px; color:var(--stbs-ui-muted, var(--muted-foreground)); margin-left:4px; }
.stbs-qp-linkbtns { display:flex; gap:6px; }
.stbs-qp-linkbtns .stbs-qp-btn { flex:1; }
.stbs-qp-linkbtns-2 { margin-top:6px; }
.stbs-qp-linkchk { display:flex; align-items:center; gap:6px; font-size:11px; color:var(--stbs-ui-muted, var(--muted-foreground)); cursor:pointer; }
.stbs-qp-linkmsg { font-size:11px; color:var(--stbs-ui-muted, var(--muted-foreground)); min-height:12px; }
.stbs-ll-mask { position:fixed; inset:0; z-index:100125; display:flex; align-items:center; justify-content:center; background:rgba(6,8,15,0.38); backdrop-filter:blur(3px); }
.stbs-ll-card { width:min(380px, calc(100vw - 28px)); border:1px solid var(--stbs-ui-border, var(--border, #303648)); border-radius:14px; background:var(--stbs-ui-card, var(--card, #181c29)); color:var(--stbs-ui-title, var(--foreground)); box-shadow:0 20px 48px rgba(0,0,0,0.4); overflow:hidden; }
.stbs-ll-h { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:12px 14px; border-bottom:1px solid var(--stbs-ui-border, var(--border, #303648)); font-size:13px; font-weight:600; }
.stbs-ll-b { display:flex; flex-direction:column; gap:10px; padding:12px 14px; font-size:12px; }
.stbs-ll-b label { display:flex; flex-direction:column; gap:5px; color:var(--stbs-ui-muted, var(--muted-foreground)); }
.stbs-ll-msg { font-size:11.5px; color:var(--stbs-ui-muted, var(--muted-foreground)); min-height:14px; }
.stbs-ll-quote { padding:8px 10px; border-radius:8px; background:var(--stbs-ui-sub, var(--muted, #121622)); color:var(--stbs-ui-title, var(--foreground)); line-height:1.5; }
.stbs-ll-acts { display:flex; gap:6px; justify-content:flex-end; }
@media (pointer: coarse) { .stbs-ll-card button, .stbs-qp-linkbtns button { min-height:44px; } }
`;
    document.head.appendChild(st);
}

function bubbleQuote(bubble) {
    if (!bubble) return '';
    const el = bubble.querySelector('.fd-talk, .fd-thought, [data-stbs-text]');
    const text = String(el?.textContent || bubble.textContent || '').replace(/\s+/g, ' ').trim();
    return text.slice(0, 200);
}

function contactState(link, displayName, norm) {
    try {
        const c = link?.resolveLinkContact?.(displayName) || link?.resolveLinkContact?.(norm);
        return c || null;
    } catch { return null; }
}

export function buildLinkQuickHtml({ displayName, norm, bubble } = {}) {
    ensureStyle();
    const link = getLifeLinkBridge();
    if (!link) return '';
    const c = contactState(link, displayName, norm);
    const isFriend = !c || c.status === 'friend';
    const apps = [
        { id: 'wechat', label: isFriend ? '微信' : '申请加微信' },
        { id: 'qq', label: isFriend ? 'QQ' : '申请加QQ' },
    ];
    const quote = bubbleQuote(bubble);
    return `
        <div class="stbs-qp-linksec" data-ll-linksec>
            <div class="stbs-qp-linkt">联系 TA <small>双装联动</small></div>
            <div class="stbs-qp-linkbtns">
                ${apps.map((a) => `<button type="button" class="stbs-qp-btn ${a.id === 'wechat' ? 'is-pri' : ''}" data-ll-app="${a.id}">${a.label}</button>`).join('')}
            </div>
            ${quote ? '<label class="stbs-qp-linkchk"><input type="checkbox" data-ll-withline /> 带上这句作为草稿（不自动发送）</label>' : ''}
            ${typeof link.listPlaces === 'function' ? `<div class="stbs-qp-linkbtns stbs-qp-linkbtns-2">
                <button type="button" class="stbs-qp-btn" data-ll-act="send-loc">发位置</button>
                <button type="button" class="stbs-qp-btn" data-ll-act="meetup">约到某地点</button>
            </div>` : ''}
            <div class="stbs-qp-linkmsg" data-ll-msg></div>
        </div>
    `;
}

function dropLayer(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
}

function showRequestDialog({ link, displayName, notify, onDone }) {
    dropLayer(REQ_ID);
    const mask = document.createElement('div');
    mask.id = REQ_ID;
    mask.className = 'stbs-ll-mask';
    mask.innerHTML = `
        <div class="stbs-ll-card" role="dialog" aria-label="好友申请">
            <div class="stbs-ll-h">申请添加「${escapeHtml(displayName)}」<button type="button" class="stbs-qp-close" data-ll-close aria-label="关闭">×</button></div>
            <div class="stbs-ll-b">
                <label>验证消息（选填）<input type="text" class="stbs-input" data-ll-note maxlength="120" placeholder="如：在剧情里认识你" /></label>
                <div class="stbs-ll-msg" data-ll-msg></div>
                <div class="stbs-ll-acts">
                    <button type="button" class="stbs-qp-btn" data-ll-close>取消</button>
                    <button type="button" class="stbs-qp-btn is-pri" data-ll-send>发送申请</button>
                </div>
            </div>
        </div>
    `;
    const close = () => dropLayer(REQ_ID);
    mask.querySelectorAll('[data-ll-close]').forEach((b) => { b.onclick = close; });
    mask.onclick = (e) => { if (e.target === mask) close(); };
    mask.querySelector('[data-ll-send]').onclick = async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        const msg = mask.querySelector('[data-ll-msg]');
        try {
            const r = await link.requestFriend(displayName, { note: mask.querySelector('[data-ll-note]').value });
            if (r?.ok) {
                pendingTargets.add(displayName);
                msg.textContent = '已发送，等待回应';
                notify?.('好友申请已发送，等待回应');
                close();
                onDone?.();
            } else {
                msg.textContent = r?.reason || '申请未发出';
                btn.disabled = false;
            }
        } catch (err) {
            msg.textContent = err?.message || '申请失败';
            btn.disabled = false;
        }
    };
    document.body.appendChild(mask);
}

const MEETUP_ID = 'stbs-ll-meetup';

function showMeetupDialog({ link, displayName, places, notify, onDone }) {
    dropLayer(MEETUP_ID);
    const date = String(link.getWorldTime?.().date || '');
    const mask = document.createElement('div');
    mask.id = MEETUP_ID;
    mask.className = 'stbs-ll-mask';
    mask.innerHTML = `
        <div class="stbs-ll-card" role="dialog" aria-label="约到某地点">
            <div class="stbs-ll-h">约「${escapeHtml(displayName)}」到某地点<button type="button" class="stbs-qp-close" data-ll-close aria-label="关闭">×</button></div>
            <div class="stbs-ll-b">
                <label>地点<select class="stbs-input" data-ll-place>${places.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}</select></label>
                <label>时间（可选）<input type="text" data-ll-time maxlength="10" placeholder="如 19:30" /></label>
                <label>备注（可选）<input type="text" data-ll-note maxlength="80" placeholder="如：下班后见" /></label>
                <div class="stbs-ll-msg" data-ll-msg>写入日历赴约，不自动发消息、不自动叫车</div>
                <div class="stbs-ll-acts">
                    <button type="button" class="stbs-qp-btn" data-ll-close>取消</button>
                    <button type="button" class="stbs-qp-btn is-pri" data-ll-save>写入日历</button>
                </div>
            </div>
        </div>
    `;
    const close = () => dropLayer(MEETUP_ID);
    mask.querySelectorAll('[data-ll-close]').forEach((b) => { b.onclick = close; });
    mask.onclick = (e) => { if (e.target === mask) close(); };
    mask.querySelector('[data-ll-save]').onclick = async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        const msg = mask.querySelector('[data-ll-msg]');
        try {
            const r = await link.planMeetup(displayName, {
                placeId: mask.querySelector('[data-ll-place]').value,
                date,
                time: mask.querySelector('[data-ll-time]').value,
                note: mask.querySelector('[data-ll-note]').value,
            });
            if (!r?.ok) { msg.textContent = r?.reason || '写入失败'; btn.disabled = false; return; }
            notify?.(`已写入日历赴约：「${r.place}」，可在日历一键叫车`);
            close();
            onDone?.();
        } catch (err) {
            msg.textContent = err?.message || '写入失败';
            btn.disabled = false;
        }
    };
    document.body.appendChild(mask);
}

function showResultDialog({ name, accepted, replyNote = '', notify, onChat }) {
    dropLayer(RESULT_ID);
    const mask = document.createElement('div');
    mask.id = RESULT_ID;
    mask.className = 'stbs-ll-mask';
    mask.innerHTML = `
        <div class="stbs-ll-card" role="dialog" aria-label="好友申请结果">
            <div class="stbs-ll-h">${accepted ? `「${escapeHtml(name)}」同意了你的好友申请` : `「${escapeHtml(name)}」拒绝了你的好友申请`}<button type="button" class="stbs-qp-close" data-ll-close aria-label="关闭">×</button></div>
            <div class="stbs-ll-b">
                ${replyNote ? `<div class="stbs-ll-quote">「${escapeHtml(replyNote)}」</div>` : ''}
                <div class="stbs-ll-acts">
                    ${accepted
                        ? '<button type="button" class="stbs-qp-btn" data-ll-close>关闭</button><button type="button" class="stbs-qp-btn is-pri" data-ll-chat>开始聊天</button>'
                        : '<button type="button" class="stbs-qp-btn" data-ll-close>取消</button><button type="button" class="stbs-qp-btn is-pri" data-ll-retry>再次申请</button>'}
                </div>
            </div>
        </div>
    `;
    const close = () => dropLayer(RESULT_ID);
    mask.querySelectorAll('[data-ll-close]').forEach((b) => { b.onclick = close; });
    mask.onclick = (e) => { if (e.target === mask) close(); };
    mask.querySelector('[data-ll-chat]')?.addEventListener('click', () => { close(); onChat?.(); });
    mask.querySelector('[data-ll-retry]')?.addEventListener('click', () => { close(); notify?.('可在头像快调「联系 TA」再次申请'); });
    document.body.appendChild(mask);
}

function installResultEvents() {
    if (eventsInstalled || typeof window === 'undefined') return;
    eventsInstalled = true;
    window.addEventListener('stll:event', (e) => {
        const type = String(e?.detail?.type || '');
        const name = String(e?.detail?.payload?.name || e?.detail?.name || '');
        if (!pendingTargets.has(name)) return;
        if (type === 'friend:accepted' || type === 'friend:rejected') {
            pendingTargets.delete(name);
            showResultDialog({
                name,
                accepted: type === 'friend:accepted',
                replyNote: String(e?.detail?.payload?.replyNote || ''),
            });
        }
    });
}

export function bindLinkQuick(pop, { displayName, norm, bubble, notify, close } = {}) {
    const link = getLifeLinkBridge();
    const sec = pop?.querySelector('[data-ll-linksec]');
    if (!link || !sec) return;
    ensureStyle();
    installResultEvents();
    const msg = sec.querySelector('[data-ll-msg]');
    const withLine = sec.querySelector('[data-ll-withline]');
    const quote = withLine ? bubbleQuote(bubble) : '';

    sec.querySelectorAll('[data-ll-act]').forEach((btn) => {
        btn.onclick = async () => {
            const act = btn.dataset.llAct;
            btn.disabled = true;
            try {
                if (act === 'send-loc') {
                    const r = await link.openShareLocation(displayName);
                    const text = r?.ok ? `已打开地图，选地点后发给「${r.name}」，不自动发送` : (r?.reason || '发位置不可用');
                    if (msg) msg.textContent = text;
                    notify?.(text);
                    if (r?.ok) { try { close?.(); } catch { /* ignore */ } }
                } else if (act === 'meetup') {
                    const places = await link.listPlaces();
                    if (!places?.length) {
                        if (msg) msg.textContent = '地点表为空，请先在地图添加地点';
                        notify?.('地点表为空，请先在地图添加地点');
                    } else {
                        showMeetupDialog({ link, displayName, places, notify, onDone: close });
                    }
                }
            } catch (err) {
                if (msg) msg.textContent = err?.message || '操作失败';
            } finally {
                btn.disabled = false;
            }
        };
    });

    sec.querySelectorAll('[data-ll-app]').forEach((btn) => {
        btn.onclick = () => {
            const app = btn.dataset.llApp;
            const c = contactState(link, displayName, norm);
            const isFriend = !c || c.status === 'friend';
            if (!isFriend) {
                showRequestDialog({
                    link, displayName, notify,
                    onDone: () => { try { close?.(); } catch { /* ignore */ } },
                });
                return;
            }
            const draft = withLine?.checked ? quote : '';
            try {
                const r = link.openChatWith(displayName, { draft, app });
                if (!r?.ok) { if (msg) msg.textContent = r?.reason || '打开会话失败'; return; }
                if (msg) msg.textContent = draft ? '已打开会话并带入草稿，未自动发送' : '已打开会话，未自动发送';
                notify?.(draft ? '已打开会话并带入草稿，未自动发送' : '已打开会话，未自动发送');
                try { close?.(); } catch { /* ignore */ }
            } catch (err) {
                if (msg) msg.textContent = err?.message || '打开会话失败';
            }
        };
    });
}
