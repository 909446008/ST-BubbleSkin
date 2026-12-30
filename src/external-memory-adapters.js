/**
 * ST-BubbleSkin · 外部表格数据源适配器（龙血玄黄·数据库 shujuku + 柚月记忆表格 ST-Memory-Context）
 * - 直接读取两个扩展在内存暴露的结构化表格，无需正则硬啃正文代码
 * - 智能关键词打分识别人物表与 5 类核心字段列，并完全支持用户自定义表名与列关键词覆盖
 */

import { hashString } from './utils.js';

function getTopWin() {
    try { return window.top || window; } catch { return globalThis; }
}

export function detectExternalMemorySources() {
    const win = getTopWin();
    const shujukuApi = win?.AutoCardUpdaterAPI || globalThis.AutoCardUpdaterAPI || null;
    const gaigaiObj = win?.Gaigai || globalThis.Gaigai || null;
    return {
        shujuku: Boolean(shujukuApi && typeof shujukuApi.exportTableAsJson === 'function'),
        gaigai: Boolean(gaigaiObj?.m && Array.isArray(gaigaiObj.m.s)),
        shujukuApi,
        gaigaiObj,
    };
}

function normalizeShujukuTables(raw) {
    if (!raw || typeof raw !== 'object') return [];
    const list = [];
    for (const [k, val] of Object.entries(raw)) {
        if (!val || typeof val !== 'object' || k === 'mate') continue;
        const name = String(val.name || val.tableName || val.title || k).trim();
        let headers = [];
        let rows = [];
        if (Array.isArray(val.content) && val.content.length > 0) {
            headers = Array.isArray(val.content[0]) ? val.content[0].map((x) => String(x ?? '').trim()) : [];
            rows = val.content.slice(1).filter(Array.isArray);
        } else if (Array.isArray(val.headers) && Array.isArray(val.rows)) {
            headers = val.headers.map((x) => String(x ?? '').trim());
            rows = val.rows.filter(Array.isArray);
        } else if (Array.isArray(val.c) && Array.isArray(val.r)) {
            headers = val.c.map((x) => String(x ?? '').trim());
            rows = val.r.filter(Array.isArray);
        }
        if (headers.length > 0) list.push({ id: k, name, headers, rows, source: 'shujuku' });
    }
    return list;
}

function normalizeGaigaiTables(sheets) {
    if (!Array.isArray(sheets)) return [];
    return sheets
        .filter((s) => s && Array.isArray(s.c) && s.c.length > 0)
        .map((s, idx) => ({
            id: `gaigai_${idx}`,
            name: String(s.n || `表格 ${idx + 1}`).trim(),
            headers: s.c.map((x) => String(x ?? '').trim()),
            rows: Array.isArray(s.r) ? s.r.filter(Array.isArray) : [],
            source: 'gaigai',
        }));
}

export function readExternalTables(sourcePref = 'auto', rawShujukuOverride = null) {
    const det = detectExternalMemorySources();
    const useShujuku = sourcePref === 'shujuku' || (sourcePref === 'auto' && det.shujuku);
    const useGaigai = sourcePref === 'gaigai' || (sourcePref === 'auto' && !det.shujuku && det.gaigai);
    if (useShujuku && (rawShujukuOverride || det.shujuku)) {
        try {
            const raw = rawShujukuOverride || det.shujukuApi.exportTableAsJson();
            return { source: 'shujuku', sourceLabel: '龙血数据库', tables: normalizeShujukuTables(raw) };
        } catch { /* fallback */ }
    }
    if (useGaigai && det.gaigai) {
        try {
            return { source: 'gaigai', sourceLabel: '柚月记忆表格', tables: normalizeGaigaiTables(det.gaigaiObj.m.s) };
        } catch { /* ignore */ }
    }
    return { source: 'none', sourceLabel: '未检测到数据源', tables: [] };
}

export function computeTablesFingerprint(tables) {
    const parts = (tables || []).map((t) => {
        const lastRow = t.rows.length > 0 ? t.rows[t.rows.length - 1].join('|') : '';
        return `${t.name}:${t.headers.join(',')}:${t.rows.length}:${lastRow}`;
    });
    return String(hashString(parts.join('\n')));
}

function splitKeywords(str) {
    return String(str || '').split(/[,，、;；|\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
}

function cleanColName(col) {
    return String(col || '').replace(/^[#＃\s*]+/, '').trim().toLowerCase();
}

function matchColByKeywords(col, kwList) {
    const c = cleanColName(col);
    if (!c) return false;
    return kwList.some((k) => c === k || c.includes(k));
}

export function parseGenderHint(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return '';
    if (/^(女|女性|少女|姑娘|female|woman|girl|f)\b|女/.test(s) && !/男/.test(s)) return 'female';
    if (/^(男|男性|少年|男子|male|man|boy|m)\b|男/.test(s) && !/女/.test(s)) return 'male';
    return '';
}

/**
 * 按配置规则（自动关键词或手动勾选表名）从规范化表格提取每个角色的合并档案
 */
export function extractCharactersFromTables(tables, syncCfg = {}) {
    const selected = Array.isArray(syncCfg.selectedTables) ? syncCfg.selectedTables.filter(Boolean) : [];
    const tblKws = splitKeywords(syncCfg.tableKeywords || '人物,角色,档案,主角,NPC,状态');
    const fr = syncCfg.fieldRules || {};
    const kwName = splitKeywords(fr.name || '姓名,角色名,名字,名称,角色,人物,name');
    const kwGender = splitKeywords(fr.gender || '性别,gender,sex');
    const kwId = splitKeywords(fr.identity || '年龄,身份,职业,定位,阵营,头衔,关系,age,role');
    const kwApp = splitKeywords(fr.appearance || '外貌,长相,发型,发色,瞳色,衣着,服装,穿着,穿搭,外观,特征,服饰,装扮,appearance,outfit');
    const kwNote = splitKeywords(fr.note || '性格,备注,设定,背景,简介,状态,当前位置,情绪,好感,personality,status,note');

    const pickedTables = selected.length > 0
        ? tables.filter((t) => selected.includes(t.name))
        : tables.filter((t) => {
            const tn = t.name.toLowerCase();
            return tblKws.some((k) => tn.includes(k)) && t.headers.some((h) => matchColByKeywords(h, kwName));
        });

    const merged = new Map();
    for (const tbl of pickedTables) {
        const nameIdx = tbl.headers.findIndex((h) => matchColByKeywords(h, kwName));
        if (nameIdx < 0) continue;
        for (const row of tbl.rows) {
            const rawName = String(row[nameIdx] ?? '').trim();
            if (!rawName || rawName === '-' || rawName === '无' || rawName.length > 36) continue;
            const key = rawName.toLowerCase();
            if (!merged.has(key)) {
                merged.set(key, { name: rawName, gender: '', identity: [], appearance: [], note: [], tables: new Set() });
            }
            const rec = merged.get(key);
            rec.tables.add(tbl.name);
            tbl.headers.forEach((h, idx) => {
                if (idx === nameIdx) return;
                const val = String(row[idx] ?? '').trim();
                if (!val || val === '-' || val === '无' || val === '未知' || val === '暂无') return;
                const colLabel = String(h || '').replace(/^[#＃]+/, '').trim();
                const entry = `${colLabel}：${val}`;
                if (matchColByKeywords(h, kwGender)) {
                    const g = parseGenderHint(val);
                    if (g && !rec.gender) rec.gender = g;
                } else if (matchColByKeywords(h, kwApp)) {
                    if (!rec.appearance.includes(entry)) rec.appearance.push(entry);
                } else if (matchColByKeywords(h, kwId)) {
                    if (!rec.identity.includes(entry)) rec.identity.push(entry);
                } else if (matchColByKeywords(h, kwNote)) {
                    if (!rec.note.includes(entry)) rec.note.push(entry);
                }
            });
        }
    }

    return Array.from(merged.values()).map((r) => {
        const sections = [];
        if (r.identity.length) sections.push(`【身份】${r.identity.join('；')}`);
        if (r.appearance.length) sections.push(`【外貌与衣着】${r.appearance.join('；')}`);
        if (r.note.length) sections.push(`【性格与状态】${r.note.join('；')}`);
        return {
            name: r.name,
            gender: r.gender,
            syncedFields: {
                gender: r.gender,
                identity: r.identity.join('；'),
                appearance: r.appearance.join('；'),
                note: r.note.join('；'),
            },
            syncedText: sections.join('\n'),
            syncedTables: Array.from(r.tables),
        };
    });
}
