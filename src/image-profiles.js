/**
 * ST-BubbleSkin · 多生图引擎方案配置管理
 * 预置五类方案：Metheus-Qing、OpenAI 兼容、第三方 NovelAI、原版柏宝绘（桥接）、智绘姬（桥接）
 */

import { getSettings, saveSettings } from './settings.js';

export const DEFAULT_HEAD_NATURAL = '1:1 正方形角色头像，单人头肩特写肖像，人物居中构图，五官精致清晰，光线柔和自然，干净虚化背景，高质量插画。';
export const DEFAULT_NEG_NATURAL = '多人、全身远景、文字水印、畸形手指、脸部崩坏、模糊低质、边框裁切。';

export const DEFAULT_HEAD_TAGS = '1:1 square avatar, solo, portrait, upper body, head and shoulders, centered composition, looking at viewer, detailed face, clean simple background, masterpiece, best quality';
export const DEFAULT_NEG_TAGS = 'lowres, bad anatomy, bad hands, text, error, watermark, username, blurry, worst quality, low quality, multiple views, 2girls, 2boys, cropped head, border, frame';

export function createBuiltinImageProfiles() {
    return [
        {
            id: 'img-metheus',
            name: 'Metheus-Qing（直连/柏宝绘）',
            engine: 'metheus', // metheus | openai | nai
            apiUrl: '/_metheus/img/generate',
            apiKey: '',
            model: 'MOSS',
            width: 512,
            height: 512,
            steps: 4,
            cfg: 5,
            promptStyle: 'natural', // natural | tags
            headPrompt: DEFAULT_HEAD_NATURAL,
            negativePrompt: DEFAULT_NEG_NATURAL,
        },
        {
            id: 'img-openai',
            name: 'OpenAI 兼容生图',
            engine: 'openai',
            apiUrl: '',
            apiKey: '',
            model: 'gpt-image-1',
            width: 1024,
            height: 1024,
            steps: 20,
            cfg: 5,
            promptStyle: 'natural',
            headPrompt: DEFAULT_HEAD_NATURAL,
            negativePrompt: DEFAULT_NEG_NATURAL,
        },
        {
            id: 'img-nai',
            name: '第三方 NovelAI',
            engine: 'nai',
            apiUrl: '',
            apiKey: '',
            model: 'nai-diffusion-4-curated-preview',
            width: 832,
            height: 832,
            steps: 28,
            cfg: 5.5,
            promptStyle: 'tags',
            headPrompt: DEFAULT_HEAD_TAGS,
            negativePrompt: DEFAULT_NEG_TAGS,
        },
        {
            id: 'img-baibai',
            name: '原版柏宝绘',
            engine: 'baibai',
            apiUrl: '',
            apiKey: '',
            model: '',
            width: 832,
            height: 832,
            steps: 28,
            cfg: 5.5,
            promptStyle: 'tags',
            headPrompt: '',
            negativePrompt: '',
            saveToHostGallery: false,
        },
        {
            id: 'img-zhihuiji',
            name: '智绘姬',
            engine: 'zhihuiji',
            apiUrl: '',
            apiKey: '',
            model: '',
            width: 832,
            height: 832,
            steps: 28,
            cfg: 5.5,
            promptStyle: 'tags',
            headPrompt: '',
            negativePrompt: '',
        },
    ];
}

export function ensureImageProfiles() {
    const s = getSettings();
    if (!Array.isArray(s.imageProfiles) || s.imageProfiles.length === 0) {
        s.imageProfiles = createBuiltinImageProfiles();
        s.imageDefaultProfileId = s.imageProfiles[0].id;
    }
    if (!s.metheusSteps4Migrated) {
        s.imageProfiles.forEach((p) => { if (p.engine === 'metheus' && Number(p.steps) === 20) p.steps = 4; });
        s.metheusSteps4Migrated = true;
    }
    if (!s.bridgeImageProfilesMigrated) {
        const builtins = createBuiltinImageProfiles();
        for (const eng of ['baibai', 'zhihuiji']) {
            if (!s.imageProfiles.some((p) => p && p.engine === eng)) {
                const tpl = builtins.find((b) => b.engine === eng);
                if (tpl) s.imageProfiles.push(tpl);
            }
        }
        s.bridgeImageProfilesMigrated = true;
    }
    s.imageProfiles.forEach((p) => {
        if (p && p.name === 'Metheus-Qing（手机/柏宝绘）') p.name = 'Metheus-Qing（直连/柏宝绘）';
    });
    if (!s.imageDefaultProfileId || !s.imageProfiles.some((p) => p.id === s.imageDefaultProfileId)) {
        s.imageDefaultProfileId = s.imageProfiles[0].id;
    }
    return s.imageProfiles;
}

export function getImageProfiles() {
    return ensureImageProfiles();
}

export function getImageProfileById(id) {
    const list = ensureImageProfiles();
    return list.find((p) => p.id === id) || list.find((p) => p.id === getSettings().imageDefaultProfileId) || list[0];
}

export function createImageProfile(engine = 'metheus') {
    const list = ensureImageProfiles();
    const isBridge = engine === 'baibai' || engine === 'zhihuiji';
    const isTags = engine === 'nai' || isBridge;
    const labelMap = { metheus: 'Metheus 方案', openai: 'OpenAI 生图', nai: 'NovelAI 方案', baibai: '原版柏宝绘', zhihuiji: '智绘姬' };
    const item = {
        id: `img-${Date.now().toString(36)}`,
        name: `${labelMap[engine] || '生图方案'} ${list.length + 1}`,
        engine,
        apiUrl: engine === 'metheus' ? '/_metheus/img/generate' : '',
        apiKey: '',
        model: engine === 'nai' ? 'nai-diffusion-4-curated-preview' : (engine === 'openai' ? 'gpt-image-1' : (engine === 'metheus' ? 'MOSS' : '')),
        width: engine === 'metheus' ? 512 : 832,
        height: engine === 'metheus' ? 512 : 832,
        steps: engine === 'nai' ? 28 : (engine === 'metheus' ? 4 : 20),
        cfg: 5.5,
        promptStyle: isTags ? 'tags' : 'natural',
        headPrompt: isBridge ? '' : (isTags ? DEFAULT_HEAD_TAGS : DEFAULT_HEAD_NATURAL),
        negativePrompt: isBridge ? '' : (isTags ? DEFAULT_NEG_TAGS : DEFAULT_NEG_NATURAL),
        ...(engine === 'baibai' ? { saveToHostGallery: false } : {}),
    };
    list.push(item);
    saveSettings();
    return item;
}

export function deleteImageProfile(id) {
    const s = getSettings();
    const list = ensureImageProfiles();
    if (list.length <= 1) throw new Error('至少保留一套生图方案');
    s.imageProfiles = list.filter((p) => p.id !== id);
    if (s.imageDefaultProfileId === id) s.imageDefaultProfileId = s.imageProfiles[0].id;
    saveSettings();
}
