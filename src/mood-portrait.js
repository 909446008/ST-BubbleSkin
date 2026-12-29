/**
 * ST-BubbleSkin · 情绪差分头像模板与批量生图（外观 + 画风 + 情绪模板组合，可一键批量并自动归位）
 */

import { deepClone } from './utils.js';
import { getSettings, saveSettings } from './settings.js';
import { getMoodBuckets } from './palettes.js';
import { generateAvatarImage, extractCharacterContext } from './image-gen.js';
import { requestAiCompletion } from './ai-client.js';
import { renderTaskMessages } from './ai-prompts.js';
import { saveAvatarBlob } from './avatar-store.js';

export const DEFAULT_PORTRAIT_STYLE = '1:1正方形单人近景头肩头像，精致日系二次元插画风格，干净清晰线条，面部居中特写，高质感赛璐璐上色，无文字无水印';
export const DEFAULT_PORTRAIT_NEGATIVE = '文字，水印，签名，边框，模糊，低质量，多人，截断头部，畸形手指，畸形五官';

export const APPEARANCE_FIELDS = [
    { key: 'identity', label: '性别年龄', placeholder: '如：22岁东亚年轻女性' },
    { key: 'hair', label: '发型发色', placeholder: '如：齐肩深茶褐色微卷发' },
    { key: 'face', label: '五官长相', placeholder: '如：琥珀金色大眼眸，清秀鹅蛋脸' },
    { key: 'outfit', label: '服装装扮', placeholder: '如：深海蓝立领风衣配米白衬衫' },
    { key: 'extra', label: '标志特征', placeholder: '如：右侧耳畔别一枚金色银杏发夹' },
];

export const DEFAULT_MOOD_TEMPLATES = [
    { id: 'warm-affection', name: '温柔暖意', text: '柔和温暖的眉眼弯笑，脸颊泛着淡淡暖粉红晕，微微歪头托腮温柔注视镜头，温暖柔和的奶油杏色柔光与飘落樱花花瓣光斑' },
    { id: 'bright-joy', name: '明朗愉悦', text: '开怀灿烂大笑，眉眼笑成弯月牙，张嘴露出洁白牙齿，双颊红扑扑洋溢活力，一手轻举比出欢快姿势，明亮金黄色阳光耀斑与闪亮星芒' },
    { id: 'calm-serene', name: '清冷平静', text: '冷静淡然的高冷神情，双眸半垂目光清冷理性，嘴角完全平直毫无笑意，下巴微抬疏离克制，清冷淡青蓝薄雾微光背景' },
    { id: 'melancholy-grief', name: '沉郁哀伤', text: '八字眉深蹙眼尾低垂，眼眶通红盈满晶莹泪花，一滴泪珠顺着脸颊滑落，嘴唇委屈轻抿微微颤抖，忧郁深蓝雨滴冷光背景' },
    { id: 'anger-fierce', name: '烈怒凌厉', text: '双眉倒竖怒目圆睁，眼眸燃烧锋利怒火，咬紧牙关怒斥张嘴，脸颊因愤怒微红，炽烈暗红戏剧逆光与火星氛围' },
    { id: 'alert-tense', name: '警觉紧张', text: '瞳孔骤然收紧警觉斜睨侧方，单眉紧压眉头紧锁，一手食指轻抵唇边做出噤声警戒手势，神情高度紧绷戒备，冷暖撞色琥珀阴影光影' },
    { id: 'mystic-musing', name: '深思幽微', text: '目光微斜若有所思，嘴角勾起狡黠神秘的半边坏笑，一手食指轻点下巴托腮沉吟，眼神深邃难测，梦幻深紫暮色星尘氛围' },
    { id: 'firm-resolve', name: '笃定执着', text: '英气凛然的坚定凝视，剑眉微扬目光灼灼直视前方，嘴角自信上扬带着决绝笃定，微风拂起发丝，清澈翡翠绿晨曦逆光' },
    { id: 'obsessive-desire', name: '偏执痴迷', text: '病娇痴迷的炽热凝视，眼眸大睁失去高光瞳孔泛暗，双颊潮红，嘴角勾起扭曲执拗的危险甜笑，双手轻捧脸颊微微前倾，暗黑绯红玫紫压迫阴影' },
    { id: 'dread-despair', name: '惊惧绝望', text: '极度惊恐的失神表情，瞳孔剧烈收缩成针尖，额头满是冷汗脸色惨白，双眉高挑惊恐大张嘴倒吸冷气，双手微举护在胸前颤抖，阴森灰蓝寒雾暗影' },
];

export function getPortraitConfig() {
    const s = getSettings();
    if (!s.moodPortrait || typeof s.moodPortrait !== 'object') s.moodPortrait = {};
    const mp = s.moodPortrait;
    if (typeof mp.style !== 'string') mp.style = DEFAULT_PORTRAIT_STYLE;
    if (typeof mp.negative !== 'string') mp.negative = DEFAULT_PORTRAIT_NEGATIVE;
    if (typeof mp.autoPlace !== 'boolean') mp.autoPlace = true;
    if (!Array.isArray(mp.templates) || mp.templates.length === 0) {
        mp.templates = DEFAULT_MOOD_TEMPLATES.map((t) => ({ ...t, enabled: true }));
    }
    // 动态同步所有情绪色系（含用户未来新增的自定义情绪桶），确保可扩展
    const buckets = getMoodBuckets();
    if (buckets.length > 0) {
        const byId = new Map(mp.templates.map((t) => [t.id, t]));
        const defById = new Map(DEFAULT_MOOD_TEMPLATES.map((t) => [t.id, t]));
        const synced = buckets.map((b) => {
            const exist = byId.get(b.id);
            if (exist) { exist.name = b.name; return exist; }
            const def = defById.get(b.id);
            return {
                id: b.id,
                name: b.name,
                text: def ? def.text : `极具「${b.name}」情绪表现力的面部神态与对应氛围光影`,
                enabled: true,
            };
        });
        mp.templates = synced;
    }
    return mp;
}

export function resetPortraitTemplates() {
    const mp = getPortraitConfig();
    mp.templates = DEFAULT_MOOD_TEMPLATES.map((t) => ({ ...t, enabled: true }));
    mp.style = DEFAULT_PORTRAIT_STYLE;
    mp.negative = DEFAULT_PORTRAIT_NEGATIVE;
    saveSettings();
}

export function buildAppearanceText(appearance = {}) {
    return APPEARANCE_FIELDS.map((f) => String(appearance[f.key] || '').trim()).filter(Boolean).join('，');
}

export function buildMoodPortraitPrompt({ appearance = {}, moodText = '', style = '' }) {
    const mp = getPortraitConfig();
    return [style || mp.style, buildAppearanceText(appearance), moodText]
        .map((x) => String(x || '').trim().replace(/[，,。\s]+$/, ''))
        .filter(Boolean)
        .join('，');
}

/**
 * AI 从角色卡与正文描写中提取外观字段
 */
export async function fillAppearanceWithAI(norm, displayName, genderText = '') {
    const ctxText = extractCharacterContext(norm, displayName);
    const raw = await requestAiCompletion({
        task: 'avatarPrompt',
        messages: renderTaskMessages('appearance', { name: displayName, gender: genderText || '未知', context: ctxText.slice(0, 2000) }),
        temperature: 0.3,
        maxTokens: 360,
        timeoutMs: 30000,
    });
    const m = String(raw || '').match(/\{[\s\S]*\}/);
    if (!m) throw new Error('模型未返回有效外观 JSON');
    const obj = JSON.parse(m[0]);
    const out = {};
    APPEARANCE_FIELDS.forEach((f) => { if (obj[f.key]) out[f.key] = String(obj[f.key]).trim(); });
    return out;
}

/**
 * 批量顺序生成情绪差分头像，autoPlace 时自动写入角色对应情绪格（温柔暖意同时作为主头像）
 */
export async function batchGenerateMoodPortraits({ norm, profileId, appearance, moodIds, autoPlace, onItem, shouldStop }) {
    const mp = getPortraitConfig();
    const list = mp.templates.filter((t) => moodIds.includes(t.id));
    const results = [];
    for (let i = 0; i < list.length; i++) {
        if (typeof shouldStop === 'function' && shouldStop()) break;
        const tpl = list[i];
        const report = (state, extra = {}) => onItem?.({ index: i, total: list.length, tpl, state, ...extra });
        report('running');
        try {
            const prompt = buildMoodPortraitPrompt({ appearance, moodText: tpl.text });
            const blob = await generateAvatarImage({
                profileId,
                prompt,
                negativePrompt: mp.negative,
                skipHead: true,
                onProgress: (msg) => report('running', { msg }),
            });
            const ref = await saveAvatarBlob(`mood_${norm}_${tpl.id}_${Date.now().toString(36)}`, blob);
            if (autoPlace) {
                const s = getSettings();
                const ov = norm === '__stbs_demo__'
                    ? (s.demoProfile || (s.demoProfile = {}))
                    : (s.characterOverrides[norm] || (s.characterOverrides[norm] = {}));
                if (!ov.moodAvatars) ov.moodAvatars = {};
                ov.moodAvatars[tpl.id] = ref;
                if (tpl.id === 'warm-affection' || !ov.avatarUrl) ov.avatarUrl = ref;
                ov.appearance = deepClone(appearance);
                saveSettings();
            }
            results.push({ id: tpl.id, ref });
            report('done', { ref });
        } catch (err) {
            report('error', { msg: err.message });
        }
    }
    return results;
}
