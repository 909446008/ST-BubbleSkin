/**
 * ST-BubbleSkin · 图片反识别纯业务层（外貌衣着 + 画风）
 * - 压缩图片、构造多模态请求、解析结构化结果；不直接写任何设置
 * - 仅 custom_openai 方案支持 image_url 多模态；st_quiet 静默调用不支持图片
 */

import { parseJsonLoose } from './utils.js';
import { requestAiCompletion, getAiProfiles } from './ai-client.js';
import { renderTaskMessages } from './ai-prompts.js';
import { APPEARANCE_FIELDS } from './mood-portrait.js';

export const VISION_STYLE_FIELD = 'avatarStyle';
export const VISION_MAX_SIDE = 768;

/** 仅列支持图片输入的自定义 OpenAI 兼容方案 */
export function listVisionAiProfiles() {
    return getAiProfiles()
        .filter((p) => p.provider === 'custom_openai')
        .map((p) => ({ id: p.id, name: p.name, model: p.model || '' }));
}

/** 将选择 / 拖入 / 粘贴的图片压到合适尺寸，避免 base64 过大 */
export function compressImageToDataUrl(file, maxSide = VISION_MAX_SIDE) {
    return new Promise((resolve, reject) => {
        if (!file || typeof file !== 'object' || !String(file.type || '').startsWith('image/')) {
            reject(new Error('请选择图片文件'));
            return;
        }
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const side = Math.max(1, Number(maxSide) || VISION_MAX_SIDE);
                const scale = Math.min(1, side / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
                const w = Math.max(1, Math.round((img.naturalWidth || side) * scale));
                const h = Math.max(1, Math.round((img.naturalHeight || side) * scale));
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                canvas.getContext('2d').drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL('image/jpeg', 0.82));
            } catch (err) {
                reject(err);
            } finally {
                URL.revokeObjectURL(url);
            }
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败，请换一张图片')); };
        img.src = url;
    });
}

/**
 * 识别图片中人物的外貌衣着与画风。
 * @returns {Promise<{appearance: object, style: string, warnings: string[]}>}
 */
export async function recognizePortraitFromImage({ dataUrl = '', displayName = '', genderText = '', profileId = '' }) {
    if (!String(dataUrl || '').startsWith('data:image/')) throw new Error('请先选择或粘贴一张图片');
    const profiles = listVisionAiProfiles();
    const picked = profiles.find((p) => p.id === profileId) || profiles[0];
    if (!picked) throw new Error('识图需要支持图片输入的自定义模型方案，请先在模型 App 配置');

    const messages = renderTaskMessages('visionExtract', {
        name: displayName || '角色',
        gender: genderText || '未知',
    });
    if (!messages.length) throw new Error('识图提示词为空，请在提示词 App 恢复默认');

    const last = messages[messages.length - 1];
    last.content = [
        { type: 'text', text: String(last.content || '') },
        { type: 'image_url', image_url: { url: dataUrl } },
    ];

    const raw = await requestAiCompletion({
        task: 'avatarPrompt',
        messages,
        temperature: 0.2,
        timeoutMs: 120000,
        profileId: picked.id,
    });
    const obj = parseJsonLoose(raw);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('模型未返回有效识别结果，请重新识别');

    const appearance = {};
    for (const f of APPEARANCE_FIELDS) {
        const v = obj.appearance?.[f.key];
        if (typeof v === 'string' && v.trim()) appearance[f.key] = v.trim().slice(0, 400);
    }
    const style = String(obj.style || obj.artStyle || '').trim().slice(0, 600);
    const warnings = Array.isArray(obj.warnings)
        ? obj.warnings.map((w) => String(w || '').trim()).filter(Boolean).slice(0, 3)
        : [];
    if (Object.keys(appearance).length === 0 && !style) {
        throw new Error('未识别到可用外貌或画风，请换一张更清晰的图片');
    }
    return { appearance, style, warnings };
}
