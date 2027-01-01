/**
 * ST-BubbleSkin · 桌面组件只读派生（P4b，D26）
 * - 纯函数、零写回：只把设置 / 解析结果 / 队列 / 草稿 / 方案状态变成组件用的数据
 * - 角色数据源与角色 App 同源（collectWidgetCharItems），格式规则按当前样例 / 预览判定命中
 * - 不 import settings / storage / profiles / queue 等任何写接口（由 scripts/check-widget-readonly.mjs 守门）
 */

export const WIDGET_CHAR_LIMIT = 10;
export const WIDGET_OFF_FOLD = 5;
export const WIDGET_RULE_LIMIT = 8;
export const WIDGET_ANOMALY_LIMIT = 6;

export const FORMAT_GROUPS = Object.freeze([
    Object.freeze({ key: 'blockRules', tab: 'block', label: '多行块' }),
    Object.freeze({ key: 'dialogueRules', tab: 'dialogueRules', label: '单行对白' }),
    Object.freeze({ key: 'thoughtRules', tab: 'thoughtRules', label: '单行心声' }),
]);

/**
 * 从 settings.ruleGroups 提取解析规则列表（含启用状态）。
 */
export function extractFormatRules(ruleGroups) {
    const rg = ruleGroups && typeof ruleGroups === 'object' ? ruleGroups : {};
    const out = [];
    for (const g of FORMAT_GROUPS) {
        const list = Array.isArray(rg[g.key]) ? rg[g.key] : [];
        list.forEach((r, idx) => {
            if (!r || typeof r !== 'object') return;
            out.push({
                id: String(r.id || `${g.key}:${idx}`),
                group: g.key,
                tab: g.tab,
                groupLabel: g.label,
                name: String(r.name || r.id || '未命名规则'),
                enabled: r.enabled === true,
            });
        });
    }
    return out;
}

/**
 * 格式规则三态：hit（样例命中）/ configured（已配置未命中）/ off（已关闭）。
 * 解析命中只按当前样例或当前预览（parsed 来自 testParseText），不声称运行中。
 */
export function collectFormatRows({ rules = [], parsed = [], sampleAvailable = true } = {}) {
    const hitNames = new Set();
    for (const it of Array.isArray(parsed) ? parsed : []) {
        if (it && it.ruleName) hitNames.add(String(it.ruleName));
    }
    const rows = rules.map((r) => {
        const hit = r.enabled && sampleAvailable && hitNames.has(r.name);
        const state = !r.enabled ? 'off' : (hit ? 'hit' : 'configured');
        return {
            ...r,
            hit,
            state,
            stateLabel: state === 'hit' ? '样例命中' : (state === 'off' ? '已关闭' : '已配置未命中'),
        };
    });
    const enabled = rows.filter((r) => r.enabled).length;
    return { rows, total: rows.length, enabled, disabled: rows.length - enabled, hit: rows.filter((r) => r.hit).length };
}

/**
 * 角色列表行（数据源与角色 App 的 collectCharItems 同源）。
 * bubbleCounts：{ [key or name]: number }
 */
export function collectCharRows(items = [], bubbleCounts = {}) {
    const counts = bubbleCounts && typeof bubbleCounts === 'object' ? bubbleCounts : {};
    return (Array.isArray(items) ? items : []).map((it) => {
        const key = String(it.key || '');
        const name = String(it.name || '');
        const n = Number(counts[key] ?? counts[name] ?? 0);
        return {
            key,
            name,
            enabled: it.profile ? it.profile.enabled !== false : true,
            isDemo: Boolean(it.isDemo),
            isVirtual: Boolean(it.isVirtual),
            bubbleCount: Number.isFinite(n) && n > 0 ? Math.round(n) : 0,
        };
    });
}

/**
 * 功能状态清单（组件仅只读展示，不可在组件里拨开关）。
 */
export function collectFeatures(settings = {}) {
    const s = settings && typeof settings === 'object' ? settings : {};
    const m = s.motion && typeof s.motion === 'object' ? s.motion : {};
    const g = s.gender && typeof s.gender === 'object' ? s.gender : {};
    const features = [
        { id: 'enabled', label: '气泡渲染', on: s.enabled !== false },
        { id: 'dialogueMotion', label: '对白动效', on: m.dialogueEnabled !== false },
        { id: 'thoughtMotion', label: '心声动效', on: m.thoughtEnabled !== false },
        { id: 'showAvatar', label: '头像显示', on: s.showAvatar !== false },
        { id: 'showGenderBadge', label: '性别徽章', on: s.showGenderBadge !== false },
        { id: 'showMoodBadge', label: '心情徽章', on: s.showMoodBadge !== false },
        { id: 'streamingStatus', label: '流式状态提示', on: s.streamingStatusEnabled !== false },
        { id: 'inlineExtract', label: '行内提取', on: s.inlineExtract !== false },
        { id: 'aliasAutoMatch', label: '别名自动归并', on: s.aliasAutoMatch !== false },
        { id: 'aiInfer', label: 'AI 辅助推断', on: Boolean(s.aliasAiInfer || g.aiInferEnabled) },
    ];
    const on = features.filter((f) => f.on).length;
    return { features, on, off: features.length - on };
}

/**
 * 状态摘要：一行计数 + 功能状态分组。
 */
export function buildStatusSummary({ charCount = 0, formatRows = [], settings = {} } = {}) {
    const rows = Array.isArray(formatRows) ? formatRows : [];
    const feat = collectFeatures(settings);
    return {
        charCount: Math.max(0, Number(charCount) || 0),
        formatCount: rows.length,
        formatEnabled: rows.filter((r) => r.enabled).length,
        features: feat.features,
        onCount: feat.on,
        offCount: feat.off,
        line: `${Math.max(0, Number(charCount) || 0)} 角色 · ${rows.length} 格式 · ${feat.on} 启用 / ${feat.off} 关闭`,
    };
}

/**
 * 需关注异常卡：常态零噪音，只在真有问题时返回条目。每条一句 + 直达。
 */
export function collectAnomalies({ formatRows = [], drafts = null, ai = null, image = null, queue = null, cloud = null } = {}) {
    const out = [];
    const rows = Array.isArray(formatRows) ? formatRows : [];
    if (rows.filter((r) => r.enabled).length === 0) {
        out.push({
            id: 'rules-off',
            text: rows.length === 0 ? '没有可用的解析规则，气泡不会渲染' : '解析规则全部关闭，气泡不会渲染',
            action: { appId: 'rules', focus: { kind: 'rule', tab: 'block' } },
        });
    }
    const d = drafts && typeof drafts === 'object' ? drafts : {};
    if (d.style) out.push({ id: 'draft-style', text: '有未应用的样式草稿，预览与保存值不同', action: { appId: 'styles' } });
    if (d.palettes) out.push({ id: 'draft-palette', text: '有未应用的配色草稿，预览与保存值不同', action: { appId: 'palettes' } });
    if (d.format) out.push({ id: 'draft-format', text: '有未应用的格式草稿，预览与保存值不同', action: { appId: 'rules', focus: { kind: 'rule', tab: 'prompt' } } });
    if (ai && ai.needed && !ai.configured) {
        out.push({ id: 'ai-unconfigured', text: 'AI 模型方案未配置', action: { appId: 'models' } });
    }
    if (image && image.needed && !image.configured) {
        out.push({ id: 'image-unconfigured', text: '生图方案未配置', action: { appId: 'image' } });
    }
    const failed = Math.max(0, Number(queue && queue.failedCount) || 0);
    if (failed > 0) {
        out.push({ id: 'queue-failed', text: `头像队列有 ${failed} 个失败任务`, action: { appId: 'gallery' } });
    }
    const pending = Math.max(0, Number(cloud && cloud.pending) || 0);
    if (pending > 0) {
        out.push({ id: 'cloud-pending', text: `云端镜像有 ${pending} 项待处理`, action: { appId: 'settings' } });
    }
    return out.slice(0, WIDGET_ANOMALY_LIMIT);
}

/**
 * 当前生效组合（放右预览栏顶一行，不做卡）。
 */
export function buildCombination({ style = null, palette = null, motion = null, mood = null, dots = [] } = {}) {
    const chips = [
        { kind: 'style', label: '样式', value: String(style?.name || '未选'), appId: 'styles' },
        { kind: 'palette', label: '配色', value: String(palette?.name || '未选'), appId: 'palettes' },
        { kind: 'motion', label: '动效', value: String(motion?.name || '未选'), appId: 'visual' },
        { kind: 'mood', label: mood?.sample ? '样例心情' : '心情', value: String(mood?.name || '默认'), appId: 'mood' },
    ];
    return { chips, dots: (Array.isArray(dots) ? dots : []).filter(Boolean).slice(0, 4) };
}

/**
 * 判定 AI / 生图方案是否「对应功能开着却未配置」（输入已在调用方按只读接口取好）。
 */
export function judgeUnconfigured({ aiProfiles = [], imageProfiles = [], settings = {} } = {}) {
    const s = settings && typeof settings === 'object' ? settings : {};
    const aiList = Array.isArray(aiProfiles) ? aiProfiles : [];
    const imgList = Array.isArray(imageProfiles) ? imageProfiles : [];
    const g = s.gender && typeof s.gender === 'object' ? s.gender : {};
    const routes = s.aiRoutes && typeof s.aiRoutes === 'object' ? s.aiRoutes : {};
    const aiNeeded = Boolean(s.aliasAiInfer || g.aiInferEnabled || Object.values(routes).some(Boolean));
    const aiConfigured = aiList.some((p) => p && String(p.apiUrl || '').trim() !== '');
    const imageNeeded = s.imageAutoReadContext === true || Boolean(s.imageDefaultProfileId);
    const imageConfigured = imgList.some((p) => p && String(p.apiUrl || '').trim() !== '');
    return {
        ai: { needed: aiNeeded, configured: aiConfigured },
        image: { needed: imageNeeded, configured: imageConfigured },
    };
}
