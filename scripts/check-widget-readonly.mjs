#!/usr/bin/env node
/**
 * ST-BubbleSkin · 桌面组件只读门禁（P4b，D26）
 * 扫描 src/widget-*.js 与 src/ui-desktop-widgets.js：
 * 1. widget-*.js 只允许纯派生 import（当前仅允许互相引用的 widget-data.js），不得引入 settings / storage / workspace / queue / profiles 等
 * 2. ui-desktop-widgets.js 的具名导入不得包含写回函数（saveSettings / 写回 / 队列写接口 / 草稿写接口等）
 * 3. 组件三文件正文不得出现业务写回调用；唯一允许的持久化是 updateWorkspace({ widgets: ... })（仅布局态）
 * 4. 不得出现 localStorage.setItem / 原生持久化
 *
 * 用法：node scripts/check-widget-readonly.mjs [插件根目录]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(process.argv[2] || join(scriptDir, '..'));
const SRC = join(ROOT, 'src');

const WRITE_NAME = /^(save|write|set|clear|delete|remove|enqueue|retry|cancel|abort|reset|skip|apply|import|update|toggle|create|rename|mark|adjust|flush)/i;
const FORBIDDEN_CALLS = [
    'saveSettings', 'saveWorkspace', 'flushWorkspace', 'resetLayout',
    'setDraft', 'clearDraft',
    'enqueueAvatarTasks', 'retryAvatarTask', 'cancelAvatarTask', 'skipCurrentAvatarTask',
    'abortAllAvatarTasks', 'removeAvatarTask', 'clearCompletedAvatarTasks', 'clearAllAvatarTasks',
    'saveChatState', 'importSettingsBundle', 'exportSettingsBundle',
    'createIdentityProfile', 'renameIdentityProfile', 'deleteIdentityProfile', 'upsertProfile',
];
const ALLOW_IMPORT_BY_MODULE = {
    // ui-desktop-widgets 允许读设置 / 读列表 / 读队列快照 / 读方案 / 读草稿 / 解析样例 + 仅布局态写入 workspace.widgets
    'ui-desktop-widgets.js': {
        './workspace-store.js': ['getWorkspace', 'updateWorkspace'],
        './settings.js': ['getSettings', 'DEMO_CHAR_NAME', 'DEMO_CHAR_2_NAME'],
        './ai-client.js': ['getAiProfiles'],
        './image-profiles.js': ['getImageProfiles'],
        './avatar-queue.js': ['getAvatarQueueSnapshot'],
        './draft-registry.js': ['getDraft', 'LEGACY_DRAFT_KEYS'],
        './palettes.js': ['resolveCharacterVisual'],
        './motion.js': ['resolveBubbleMotion', 'MOTION_PRESETS'],
        './preview-sample.js': ['buildDynamicDefaultSample'],
        './parser.js': ['testParseText'],
        './ui-wb-chars-view.js': ['collectWidgetCharItems'],
        './form-factor.js': ['observeContainer'],
        './widget-registry.js': ['WIDGET_REGISTRY', 'getWidgetDef'],
        './widget-data.js': ['extractFormatRules', 'collectFormatRows', 'collectCharRows', 'buildStatusSummary', 'collectAnomalies', 'buildCombination', 'judgeUnconfigured'],
    },
};
const WIDGET_PURE_IMPORTS = new Set(['./widget-data.js']);

function listWidgetFiles() {
    const out = [];
    for (const name of readdirSync(SRC)) {
        if (!name.endsWith('.js')) continue;
        if (name === 'ui-desktop-widgets.js' || /^widget-.*\.js$/.test(name)) out.push(name);
    }
    return out.sort();
}

function parseImports(src) {
    const out = [];
    const re = /import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/g;
    let m;
    while ((m = re.exec(src))) {
        const clause = m[1].trim();
        const from = m[2];
        const names = [];
        if (clause.includes('{')) {
            const brace = clause.slice(clause.indexOf('{') + 1, clause.lastIndexOf('}'));
            for (const piece of brace.split(',')) {
                const t = piece.trim();
                if (!t) continue;
                const mm = t.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
                if (mm) names.push(mm[1]);
            }
        }
        if (!clause.startsWith('{')) {
            const def = clause.replace(/\{[\s\S]*\}/, '').replace(/,/g, '').trim();
            if (def && /^[A-Za-z_$][\w$]*$/.test(def)) names.push('default:' + def);
        }
        out.push({ from, names });
    }
    return out;
}

function stripComments(src) {
    return src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

const errors = [];
const files = listWidgetFiles();
if (files.length === 0) errors.push('未找到任何组件只读文件（widget-*.js / ui-desktop-widgets.js）');

for (const file of files) {
    const src = readFileSync(join(SRC, file), 'utf8');
    const code = stripComments(src);
    const imports = parseImports(src);
    const isPure = /^widget-.*\.js$/.test(file);
    const allowMap = ALLOW_IMPORT_BY_MODULE[file];

    for (const imp of imports) {
        if (isPure) {
            if (!WIDGET_PURE_IMPORTS.has(imp.from)) {
                errors.push(`${file}: 纯派生组件文件不得引入 ${imp.from}`);
            }
            continue;
        }
        if (!allowMap || !allowMap[imp.from]) {
            errors.push(`${file}: 组件层不得引入 ${imp.from}`);
            continue;
        }
        const allowed = new Set(allowMap[imp.from]);
        for (const name of imp.names) {
            const raw = name.replace(/^default:/, '');
            if (!allowed.has(raw)) errors.push(`${file}: 引入了未授权的导入 ${raw}（来自 ${imp.from}）`);
            if (WRITE_NAME.test(raw) && !(file === 'ui-desktop-widgets.js' && imp.from === './workspace-store.js' && raw === 'updateWorkspace')) {
                errors.push(`${file}: 出现写回 / 写接口导入 ${raw}`);
            }
        }
    }

    for (const call of FORBIDDEN_CALLS) {
        const re = new RegExp(`(^|[^.\\w$])${call}\\s*\\(`, 'm');
        if (re.test(code)) errors.push(`${file}: 出现禁止的写回调用 ${call}(`);
    }
    if (/localStorage|sessionStorage|indexedDB/i.test(code)) errors.push(`${file}: 组件只读层不得直接访问本地持久化`);
    if (file === 'ui-desktop-widgets.js') {
        for (const call of ['saveSettings', 'updateWorkspace', 'setDraft', 'clearDraft', 'enqueueAvatarTasks', 'retryAvatarTask']) {
            if (call === 'updateWorkspace') continue;
            const re = new RegExp(`\\b${call}\\s*\\(`);
            if (re.test(code)) errors.push(`${file}: 出现禁止的写回调用 ${call}(`);
        }
        // 唯一允许的 workspace 写入必须是布局态 widgets 字段
        const uw = code.match(/updateWorkspace\s*\(([^)]*)\)/g) || [];
        for (const m of uw) {
            if (!/^updateWorkspace\s*\(\s*\{\s*widgets\s*:/.test(m)) {
                errors.push(`${file}: updateWorkspace 只能写布局态 widgets（发现 ${m.slice(0, 60)}）`);
            }
        }
        if (/\bemit\s*\(/.test(code) && /config:changed/.test(code)) {
            errors.push(`${file}: 组件层不得代发业务配置变更事件`);
        }
    }
}

if (errors.length) {
    console.error(`WIDGET_READONLY_FAIL (${errors.length})`);
    for (const e of errors) console.error(' - ' + e);
    process.exit(1);
}
const total = files.reduce((n, f) => n + statSync(join(SRC, f)).size, 0);
console.log(`WIDGET_READONLY_OK 文件 ${files.length} 个 / ${total} 字节：${files.join(', ')}`);
