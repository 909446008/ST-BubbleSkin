/**
 * ST-BubbleSkin · 头像引用操作（P3：图库 / 角色头像格 / 右键菜单 / 拖图入槽 共用）
 * - 只做引用关系查询（collectRefUsage）与「把某张图写进某角色某槽」的既有写回
 * - 数据仍落在 settings 的既有结构（avatarUrl / moodAvatars / avatarSets）
 */

import {
    getSettings, saveSettings, DEMO_CHAR_NAME, DEMO_CHAR_2_NAME,
    createDemoCharacterOverride, createDemoCharacter2Override,
} from './settings.js';
import { getProfilesList } from './profiles.js';
import { getMoodBuckets } from './palettes.js';

export function slotLabel(slotId) {
    if (slotId === '__main__') return '主头像';
    const b = getMoodBuckets().find((x) => x.id === slotId);
    return b ? b.name : slotId;
}

/** 头像引用当前被哪些位置使用（角色 / 用户 / 套系 / 心情图标） */
export function collectRefUsage(ref) {
    const s = getSettings();
    const out = [];
    const push = (who, slot) => out.push({ who, slot });
    const scan = (label, ov) => {
        if (!ov || typeof ov !== 'object') return;
        if (ov.avatarUrl === ref) push(label, '主头像');
        for (const [slotId, u] of Object.entries(ov.moodAvatars || {})) {
            if (u === ref) push(label, slotLabel(slotId));
        }
    };
    scan(`${s.demoProfile?.displayName || DEMO_CHAR_NAME}（演示）`, s.demoProfile);
    scan(`${s.demoProfile2?.displayName || DEMO_CHAR_2_NAME}（演示）`, s.demoProfile2);
    for (const p of getProfilesList('character')) {
        if (p && p.enabled !== false) scan(p.name, p);
    }
    for (const p of getProfilesList('user')) {
        if (p && p.enabled !== false) scan(p.name, p);
    }
    for (const [k, ov] of Object.entries(s.characterOverrides || {})) {
        if (!k || k === '__stbs_demo__' || k === '__stbs_demo2__') continue;
        scan(`${ov?.displayName || k}（旧覆盖）`, ov);
    }
    const buckets = getMoodBuckets();
    for (const [id, u] of Object.entries(s.moodBucketIcons || {})) {
        if (u === ref) push('心情色标图标', buckets.find((b) => b.id === id)?.name || id);
    }
    for (const [w, u] of Object.entries(s.moodWordIcons || {})) {
        if (u === ref) push('心情词图标', w);
    }
    for (const set of (s.avatarSets || [])) {
        for (const e of (set.entries || [])) {
            if (e && e.ref === ref) push(`套系「${set.name}」`, `${e.name} · ${slotLabel(e.slotId)}`);
        }
    }
    for (const [nm, snap] of Object.entries(s.avatarSetMeta?.restoreByName || {})) {
        for (const [slotId, slot] of Object.entries(snap?.slots || {})) {
            if (slot && (slot.original === ref || slot.ref === ref)) push(`套系恢复快照 · ${nm}`, slotLabel(slotId));
        }
    }
    return out;
}

/** 把某个头像引用写入指定角色/用户的主头像或心情槽（target: demo1 / demo2 / character:<id> / user:<id>） */
export function applyRefToSlot(ref, target, slotId) {
    const s = getSettings();
    let t = null;
    if (target === 'demo1') {
        if (!s.demoProfile) s.demoProfile = createDemoCharacterOverride();
        t = s.demoProfile;
    } else if (target === 'demo2') {
        if (!s.demoProfile2) s.demoProfile2 = createDemoCharacter2Override();
        t = s.demoProfile2;
    } else {
        const kind = target.startsWith('user:') ? 'user' : 'character';
        const id = target.slice(target.indexOf(':') + 1);
        t = getProfilesList(kind).find((p) => p && p.id === id) || null;
        if (!t) return null;
    }
    if (slotId === '__main__') {
        t.avatarUrl = ref;
    } else {
        if (!t.moodAvatars || typeof t.moodAvatars !== 'object') t.moodAvatars = {};
        t.moodAvatars[slotId] = ref;
    }
    saveSettings();
    const label = target === 'demo1'
        ? (s.demoProfile?.displayName || DEMO_CHAR_NAME)
        : (target === 'demo2' ? (s.demoProfile2?.displayName || DEMO_CHAR_2_NAME) : (t.name || ''));
    return { label, slot: slotLabel(slotId) };
}

/** 可设为主头像 / 心情槽的目标清单（演示角色 + 角色 + 用户映射） */
export function listAvatarTargets() {
    const s = getSettings();
    const out = [];
    out.push({ value: 'demo1', label: `${s.demoProfile?.displayName || DEMO_CHAR_NAME}（演示）` });
    out.push({ value: 'demo2', label: `${s.demoProfile2?.displayName || DEMO_CHAR_2_NAME}（演示）` });
    for (const p of getProfilesList('character')) {
        if (p && p.enabled !== false) out.push({ value: `character:${p.id}`, label: p.name || '角色' });
    }
    for (const p of getProfilesList('user')) {
        if (p && p.enabled !== false) out.push({ value: `user:${p.id}`, label: p.name || '用户' });
    }
    return out;
}
