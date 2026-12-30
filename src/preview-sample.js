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

export function buildDynamicDefaultSample(ruleGroups, demo1Name = DEMO_CHAR_NAME, demo2Name = DEMO_CHAR_2_NAME) {
    const dlg = pickFormatter(ruleGroups, 'dialogue');
    const tht = pickFormatter(ruleGroups, 'thought');
    const a = demo1Name || DEMO_CHAR_NAME;
    const b = demo2Name || DEMO_CHAR_2_NAME;
    const lines = [
        'BubbleSkin 功能与配置导览：以下示例完整呈现对白、心声、十组情绪色标、正文格式与外观配置效果。',
        dlg({ name: a, mood: '温柔', text: '每位角色均可独立绑定气泡形态、专属配色、出场动效与头像；未单独配置的新出场人物，系统会按姓名哈希分配稳定色组，长篇对话中身份层次清晰。' }),
        tht({ name: b, mood: '平静', text: '对白与心声采用独立渲染规则。心声默认以斜体排版、柔焦边框与差异化头像呈现，可在「外观 · 动效」中为两者分别设定动态效果。' }),
        dlg({ name: b, mood: '欣喜', text: '面板支持自动适配酒馆主题与自定义背景底色，区分日间浅色与夜间深色；通过顶栏图标可在「跟随酒馆」与「内置皮肤」之间快速切换。' }),
        tht({ name: a, mood: '思索', text: '情绪色标内置柔暖、愉悦、平静、沉郁、烈怒、警觉、深思、笃定、偏执与惊惧十组主题，支持自定义关键词映射、替换情绪图标或上传专属图片。' }),
        dlg({ name: a, mood: '笃定', text: '「角色」页签自动汇总当前会话与历史出场人物。若同一角色在正文中出现昵称或简称，可在「称呼别名」中归并，使别名沿用同一套配色与头像。' }),
        dlg({ name: b, mood: '警觉', text: '在角色卡片中关闭单个角色的气泡开关后，该角色台词将恢复为纯文本；阅读正文时点击人物头像或姓名，也可直接呼出快捷微调抽屉。' }),
        tht({ name: a, mood: '委屈', text: '在「外观 · 通用」中开启「用户消息靠右」并调节气泡密度、字号与最大宽度，可获得更贴近即时通讯的布局；多行正文内的 **加粗重点** 与 *斜体强调* 均保持原生兼容。' }),
        '以下段落介绍解析规则、模型路由、情绪头像生成、语音朗读及使用注意事项。',
        dlg({ name: b, mood: '生气', text: '「规则」页签将匹配规则分为通用块、对白组与心声组，支持同时启用多套规则以兼容历史记录。切换预设后如未触发气泡，请优先检查对应格式的规则开关。' }),
        tht({ name: b, mood: '偏执', text: '「格式工坊」可将气泡输出协议与现有主预设、世界书提示词智能缝合，也支持粘贴角色卡示例自动生成匹配的正则规则。' }),
        dlg({ name: a, mood: '温柔', text: '「AI 助手」支持配置多套 OpenAI 兼容模型方案，并按任务独立路由——生成样式、配色、情绪分桶、编写头像提示词与辅助识别性别和别名均可指定不同模型。' }),
        dlg({ name: b, mood: '笃定', text: '头像生成支持多引擎切换与十套情绪批量队列，后台串行出图，支持失败单条重试去重与成功条目重 Roll；所有图片均存入浏览器本地 IndexedDB，离线亦可即时加载。' }),
        tht({ name: a, mood: '欣喜', text: '重 Roll 生成新头像时，原有图片会自动保留在「本地头像库」并按角色归组，支持随时换回、锁定保护珍藏头像，以及自定义单角色历史数量上限。' }),
        dlg({ name: a, mood: '平静', text: '内置浏览器语音、Edge-TTS 与 OpenAI 兼容三套朗读引擎。顶栏提供正文自动朗读快捷开关，角色卡「语音」页签支持按人物单独配置音色、语速与语调。' }),
        tht({ name: b, mood: '惊恐', text: '注意事项：超长对话建议在「外观 · 通用」中设置精渲楼层上限以保持流畅；渲染引擎会严格保留第三方状态栏与内嵌面板结构，不会影响变量脚本运行。' }),
        dlg({ name: b, mood: '失落', text: '配置支持一键导入与导出，便于跨设备迁移。导入记忆表格或同步角色外貌信息时数据按会话严格隔离，切换不同对话不会互相串写。' }),
        dlg({ name: a, mood: '温柔', text: '同时启用 ST-LifeLink 时，当前会话的角色档案、情绪头像、气泡皮肤、模型池与按人语音配置将自动双向同步，无需重复填写。' }),
        '「启用直角引号规则后，未添加标签的常规引号对白也会自动渲染为气泡。」',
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
