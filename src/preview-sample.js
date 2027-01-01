/**
 * ST-BubbleSkin · 单源真相预览样例引擎
 * - 默认样例自动按当前启用的规则生成（无需手动套用）
 * - 点击角色/用户时精准替换样例文本中标签位的人名（1人直换，2人以上交替替换，绝不误伤台词正文）
 * - 支持 AI 随机从当前人物库中挑选 2–5 人按当前规则生成多角色试看样例
 */

import { normalizeName, toHalfWidth } from './utils.js';
import { getSettings, getSTContext, DEMO_CHAR_NAME, DEMO_CHAR_2_NAME } from './settings.js';
import { compileActiveRules } from './parser.js';
import { getProfilesList } from './profiles.js';
import { requestAiCompletion } from './ai-client.js';
import { renderTaskMessages } from './ai-prompts.js';

function firstTypeWord(raw, fallback) {
    const first = String(raw || '').split(/[,，、;；|\s]+/).map((x) => x.trim()).filter(Boolean)[0];
    return first || fallback;
}

function pickFormatter(ruleGroups, type) {
    const g = ruleGroups || {};
    const blocks = (g.blockRules || []).filter((r) => r && r.enabled);
    const brk = blocks.find((r) => r.id === 'builtin-block-brackets');
    if (brk) {
        const tw = type === 'thought' ? firstTypeWord(brk.thoughtTypes, '心声') : firstTypeWord(brk.dialogueTypes, '对白');
        return ({ name, mood, text }) => `[[BUBBLE|type=${tw}|name=${name}|mood=${mood}]]\n${text}\n[[END]]`;
    }
    const ang = blocks.find((r) => r.id === 'builtin-block-angle');
    if (ang) {
        const tw = type === 'thought' ? firstTypeWord(ang.thoughtTypes, '心声') : firstTypeWord(ang.dialogueTypes, '对白');
        return ({ name, mood, text }) => `<<BUBBLE|type=${tw}|name=${name}|mood=${mood}>>\n${text}\n<<END>>`;
    }
    const list = (type === 'thought' ? g.thoughtRules : g.dialogueRules) || [];
    const enabled = list.filter((r) => r && r.enabled);
    const k = type === 'thought' ? '心声' : '对话';
    for (const r of enabled) {
        if (r.id === 'builtin-dlg-cjk-4' || r.id === 'builtin-tht-cjk-4') return ({ name, mood, text }) => `【${k}|${name}|${mood}|${text}】`;
        if (r.id === 'builtin-dlg-cjk-3' || r.id === 'builtin-tht-cjk-3') return ({ name, text }) => `【${k}|${name}|${text}】`;
        if (r.id === 'builtin-dlg-angle-pipe' || r.id === 'builtin-tht-angle-pipe') return ({ name, text }) => `<${k}|${name}|${text}>`;
        if (r.id === 'builtin-dlg-colon') return ({ name, text }) => `${name}：「${text}」`;
        if (r.humanTemplate && r.humanTemplate.includes('{text}')) {
            return ({ name, mood, text }) => r.humanTemplate
                .replaceAll('{name}', name).replaceAll('{mood}', mood).replaceAll('{text}', text);
        }
        if (r.id === 'builtin-dlg-quote-cjk') return ({ text }) => `「${text}」`;
        if (r.id === 'builtin-dlg-quote-double') return ({ text }) => `“${text}”`;
        if (r.id === 'builtin-tht-asterisk') return ({ text }) => `*${text}*`;
        if (r.id === 'builtin-tht-paren') return ({ text }) => `（${text}）`;
    }
    return ({ name, mood, text }) => `[[BUBBLE|type=${type === 'thought' ? '心声' : '对白'}|name=${name}|mood=${mood}]]\n${text}\n[[END]]`;
}

/** 取真实角色名；没有真实角色时才回落到内置示例名 */
export function getPreviewCharacterNames() {
    const s = getSettings();
    const demoSet = new Set([normalizeName(DEMO_CHAR_NAME), normalizeName(DEMO_CHAR_2_NAME)]);
    const ctx = getSTContext();
    const clean = (n) => Boolean(n) && n.length <= 24 && !/[@＠]|20\d{2}-\d{2}-\d{2}|托管站|示例/.test(n);
    const fromCards = (ctx?.characters || []).map((c) => String(c?.name || '').trim()).filter(clean);
    const fromInfo = Object.keys(s.chatCharacterInfo || {}).map((n) => String(n || '').trim()).filter(clean);
    const pool = [...new Set(fromCards.length >= 2 ? fromCards : [...fromCards, ...fromInfo])]
        .filter((n) => !demoSet.has(normalizeName(n)));
    const d1 = s.demoProfile?.displayName || DEMO_CHAR_NAME;
    const d2 = s.demoProfile2?.displayName || DEMO_CHAR_2_NAME;
    return [pool[0] || d1, pool[1] || pool[0] || d2];
}

export function buildDynamicDefaultSample(ruleGroups, demo1Name = '', demo2Name = '') {
    const dlg = pickFormatter(ruleGroups, 'dialogue');
    const tht = pickFormatter(ruleGroups, 'thought');
    const [realA, realB] = getPreviewCharacterNames();
    const a = demo1Name || realA;
    const b = demo2Name || realB;
    const lines = [
        '雨下了一整晚，屋檐下还挂着没干的水珠。',
        dlg({ name: a, mood: '温柔', text: '你终于来了，我还以为今晚不会有人来。' }),
        tht({ name: b, mood: '平静', text: '路上堵了会儿，顺手带了点热的。' }),
        dlg({ name: b, mood: '欣喜', text: '正好，刚煮了茶，趁热喝。' }),
        dlg({ name: a, mood: '委屈', text: '那……今晚能多陪我一会儿吗？' }),
        tht({ name: a, mood: '笃定', text: '反正外面雨一时半会儿也停不了。' }),
        dlg({ name: b, mood: '温柔', text: '不走，等你把故事讲完。' }),
    ];
    return lines.join('\n');
}

function extractLineSpeakerSpan(line, compiled) {
    const trimmed = line.trim();
    if (!trimmed) return null;
    for (const b of compiled.blocks) {
        if (b.openRe.test(trimmed) || /^\[\[BUBBLE\|/i.test(trimmed) || /^<<BUBBLE\|/i.test(trimmed)) {
            const m = line.match(/((?:^|[|｜])\s*(?:name|speaker|char|n)\s*[=＝]\s*)([^|｜\]>＞\r\n]+)/i);
            if (m) {
                const start = m.index + m[1].length;
                const val = m[2].trim();
                if (val) return { name: val, start, end: start + m[2].length };
            }
            return null;
        }
    }
    for (const s of compiled.singles) {
        if (!s.nameGroup) continue;
        const m = s.re.exec(trimmed);
        if (!m) continue;
        const val = String(m[s.nameGroup] || '').trim();
        if (!val) continue;
        const idx = line.indexOf(val);
        if (idx >= 0) return { name: val, start: idx, end: idx + val.length };
    }
    return null;
}

export function extractSampleSpeakers(sampleText, ruleGroups) {
    const compiled = compileActiveRules(ruleGroups);
    const seen = new Set();
    const list = [];
    for (const line of String(sampleText || '').split(/\r?\n/)) {
        const sp = extractLineSpeakerSpan(line, compiled);
        if (!sp) continue;
        const nk = normalizeName(toHalfWidth(sp.name));
        if (nk && !seen.has(nk)) { seen.add(nk); list.push(sp.name); }
    }
    return list;
}

/**
 * 精准替换样例文本中标签位人名：
 * - 样例里只有 1 个不同人名 -> 只替换这 1 人
 * - 样例里有 >=2 个不同人名 -> 在前两位之间交替替换
 */
export function replaceActorInSampleText(sampleText, newName, ruleGroups, slotState = { nextIdx: 0 }) {
    const cleanNew = String(newName || '').trim();
    if (!cleanNew) return { text: sampleText, changed: false };
    const speakers = extractSampleSpeakers(sampleText, ruleGroups);
    if (speakers.length === 0) return { text: sampleText, changed: false };
    const newNorm = normalizeName(toHalfWidth(cleanNew));
    if (speakers.some((sp) => normalizeName(toHalfWidth(sp)) === newNorm)) {
        return { text: sampleText, changed: false };
    }

    let targetSpeaker = speakers[0];
    if (speakers.length >= 2) {
        const idx = (slotState.nextIdx || 0) % 2;
        targetSpeaker = speakers[idx];
        slotState.nextIdx = (idx + 1) % 2;
    }
    const targetNorm = normalizeName(toHalfWidth(targetSpeaker));
    const compiled = compileActiveRules(ruleGroups);
    const outLines = String(sampleText || '').split(/\r?\n/).map((line) => {
        const sp = extractLineSpeakerSpan(line, compiled);
        if (!sp || normalizeName(toHalfWidth(sp.name)) !== targetNorm) return line;
        return `${line.slice(0, sp.start)}${cleanNew}${line.slice(sp.end)}`;
    });
    return { text: outLines.join('\n'), changed: true };
}

function summarizeActiveRulesForPrompt(ruleGroups) {
    const g = ruleGroups || {};
    const lines = [];
    (g.blockRules || []).filter((r) => r && r.enabled).forEach((r) => {
        const dW = firstTypeWord(r.dialogueTypes, '对白');
        const tW = firstTypeWord(r.thoughtTypes, '心声');
        if (r.id === 'builtin-block-brackets') {
            lines.push(`- 多行块规则（开始行、正文、[[END]] 必须各自独占一行，旁白禁止套标签）：\n[[BUBBLE|type=${dW}|name=人物完整姓名|mood=心情]]\n台词正文\n[[END]]\n（心声把 type=${dW} 改为 type=${tW}）`);
        } else if (r.id === 'builtin-block-angle') {
            lines.push(`- 多行块规则（开始行、正文、<<END>> 必须各自独占一行，旁白禁止套标签）：\n<<BUBBLE|type=${dW}|name=人物完整姓名|mood=心情>>\n台词正文\n<<END>>\n（心声把 type=${dW} 改为 type=${tW}）`);
        } else {
            lines.push(`- 块规则（对白=${dW}，心声=${tW}）：${r.desc || r.name}`);
        }
    });
    (g.dialogueRules || []).filter((r) => r && r.enabled).forEach((r) => lines.push(`- 对白规则：${r.desc || r.humanTemplate || r.name}`));
    (g.thoughtRules || []).filter((r) => r && r.enabled).forEach((r) => lines.push(`- 心声规则：${r.desc || r.humanTemplate || r.name}`));
    return lines.join('\n') || '- [[BUBBLE|type=对白|name=人物完整姓名|mood=心情]]\n正文\n[[END]]';
}

export async function generateAiPreviewSample(ruleGroups) {
    const s = getSettings();
    const pool = [];
    const seen = new Set();
    const pushName = (nm) => {
        const c = String(nm || '').trim();
        const k = normalizeName(c);
        if (c && k && !seen.has(k)) { seen.add(k); pool.push(c); }
    };
    getProfilesList('character').filter((p) => p.enabled !== false).forEach((p) => pushName(p.name));
    getProfilesList('user').filter((p) => p.enabled !== false).forEach((p) => pushName(p.name));
    const persona = String(getSTContext()?.name1 || '').trim();
    if (persona) pushName(persona);
    if (s.demoProfile?.enabled !== false) pushName(s.demoProfile?.displayName || DEMO_CHAR_NAME);
    if (s.demoProfile2?.enabled !== false) pushName(s.demoProfile2?.displayName || DEMO_CHAR_2_NAME);
    if (pool.length < 2) { pushName(DEMO_CHAR_NAME); pushName(DEMO_CHAR_2_NAME); }

    // 洗牌后随机挑 2–5 人
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const maxN = Math.min(5, pool.length);
    const minN = Math.min(2, maxN);
    const pickCount = minN + Math.floor(Math.random() * (maxN - minN + 1));
    const picked = pool.slice(0, pickCount);

    const out = await requestAiCompletion({
        task: 'previewSample',
        messages: renderTaskMessages('previewSample', {
            rules: summarizeActiveRulesForPrompt(ruleGroups),
            characters: picked.join('、'),
        }),
        temperature: 0.85,
        timeoutMs: 45000,
    });
    const text = String(out || '').replace(/^```[\w-]*\r?\n?|\r?\n?```$/g, '').trim();
    if (!text) throw new Error('模型未返回有效样例内容');
    return { text, characters: picked };
}
