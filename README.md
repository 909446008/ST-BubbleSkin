# ST-BubbleSkin

面向 SillyTavern 与 Luker 的对话气泡扩展。模型只需输出轻量的对白与心声标记，样式、配色、动效、头像、性别角标与情绪色标均由前端按规则自动渲染，不修改原始聊天记录。

---

## 界面展示

![桌面端对话气泡效果](docs/screenshots/desktop-chat.png)

<details>
<summary>展开更多双端界面展示（桌面端控制面板 · 角色与头像队列 · 手机端双视图）</summary>

<br />

**桌面端 · 外观设置与实时预览**

![桌面端外观设置与实时预览](docs/screenshots/desktop-panel-visual.png)

**桌面端 · 角色管理与资料同步**

![桌面端角色管理与资料同步](docs/screenshots/desktop-panel-chars.png)

**桌面端 · 后台头像生图队列**

![桌面端后台头像生图队列](docs/screenshots/desktop-panel-queue.png)

**手机端 · 正文气泡与底部抽屉设置**

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/mobile-chat.png" width="280" alt="手机端正文气泡" /><br /><sub>正文气泡与防误触水波悬浮入口</sub></td>
    <td align="center"><img src="docs/screenshots/mobile-panel.png" width="280" alt="手机端底部抽屉" /><br /><sub>三档吸附底部抽屉设置面板</sub></td>
  </tr>
</table>

</details>

---

## 安装与快速启用

在 SillyTavern / Luker 打开 **扩展（Extensions）→ 安装扩展（Install Extension）**，填入仓库地址安装并刷新页面：

```text
https://github.com/909446008/ST-BubbleSkin
```

刷新后，通过屏幕侧边悬浮入口或输入框旁的扩展菜单即可打开 **BubbleSkin**。

<details>
<summary>查看手动安装与格式提示词注入步骤</summary>

<sub>

1. **手动安装**：将本仓库放置到 `public/scripts/extensions/third-party/ST-BubbleSkin/` 目录后刷新页面。
2. **注入格式提示词**：进入 **规则 → 提示词** 复制默认格式提示词，任选以下位置填入：
   - **世界书（推荐）**：新建条目粘贴提示词，策略设为 **常驻（蓝灯 / Constant）**，插入位置选 **`@D`（指定深度）**，角色设为 **`System`**，深度填 **`0` 或 `1`**。
   - **对话预设**：添加至预设末尾的 `System` 条目。
   - **作者注释**：角色设为 `System`，深度填 `1`。
3. **已有提示词合并**：如需保留现有预设或世界书的格式约束，可切换至 **规则 → 提示词 → 提示词缝合**，分别填入主提示词与参考内容，由语言模型生成无冲突的成品及中英对照改动明细。

</sub>

</details>

---

## 核心功能

### 一、多格式解析与流式体验

支持多行块标记、单行方括号/尖括号、引号与斜体心声、行内混排提取及自定义正则；流式输出时提前成泡并展示动态状态提示，结束自动定稿。

<details>
<summary>展开详细说明与规则配置方法</summary>

<sub>

- **多行块规则**：默认内置 `[[BUBBLE|type=...|name=...|mood=...]] ... [[END]]` 与可选 `<<BUBBLE|...>> ... <<END>>`，支持自定义开始/结束正则，并可直接在规则内编辑 **对白类型词** 与 **心声类型词**（首词自动联动标准提示词与默认预览样例）；同时兼容模型将块压成单行输出及自动剥离误写的旁白块。
- **对白 / 心声单行规则**：默认启用 `【对话|姓名|心情|正文】`、`【对话|姓名|正文】` 及其心声对应规则；内置引号、星号斜体、剧本冒号等可选兼容规则，也支持用 `{name}`、`{mood}`、`{text}` 快捷模板或正则表达式自由增删。
- **一键恢复标准规则**：若误删默认块规则，点击 **恢复标准规则** 仅补回核心块规则，不影响已创建的自定义规则。
- **流式动态提示**：流式输出未闭合气泡时，顶部元信息栏显示带呼吸点的状态徽章（默认对白 `讲话中……`、心声 `思索中……`），可在 **外观 → 通用 → 排版与显示** 中开关、自定义文案并点击 **试看**。

</sub>

</details>

### 二、外观、动效与双端交互

内置 14 款气泡样式、12 套双模默认配色、4 款心声头像风格与 7 款呼吸/光效动效；面板皮肤支持跟随当前酒馆主题并在日/夜模式自动同色系衍生，右侧提供真实规则驱动的实时预览。

<details>
<summary>展开外观配置、布局与性能控制方法</summary>

<sub>

- **皮肤与日夜切换**：右上角提供独立的 **自动** 开关与 **浅色 / 深色** 切换按钮；面板皮肤默认 **跟随酒馆**（深浅反转时保留宿主色相基因并执行对比度校正），也可切换为 **内置皮肤**。
- **样式与配色库**：支持直接选用 4 款实景主题预设、可视化新建自定义样式、从 Catppuccin / Open Color / 东方雅色 / Coolors 在线导入色组，或导出/导入全量配置 JSON。
- **排版与对齐**：支持 3 档气泡密度、正文字号（跟随酒馆或 11–24px 自定义）、气泡最大宽度（40%–100%）、3 种对齐模式（全部居左 / 交替左右 / 按人定边）以及独立的 **自己靠右对齐** 开关。
- **单源实时预览**：预览画布直接按当前启用规则与角色配置渲染，支持 **编辑样例**（可直接粘贴正文试渲）、**AI 样例**（随机抽取 2–5 位角色按当前规则生成试看短剧）与 **恢复默认样例**。
- **长对话性能保护**：默认精渲最近 4 层，更早楼层可设为轻渲染或不渲染，离屏气泡动效自动挂起。
- **双端交互适配**：桌面端为可拖拽、四边缩放的非阻断浮窗；手机端为三档吸附底部抽屉，悬浮入口自动留出侧边安全边距以避开系统侧滑返回热区。

</sub>

</details>

### 三、角色管理、用户映射与外部资料同步

按当前对话自动隔离角色并支持星标全局生效，独立提供 **用户映射** 页签管理自设外观与称呼；原生对接龙血数据库与柚月记忆表格，按会话隔离同步角色外貌与状态。

<details>
<summary>展开角色方案、用户映射与记忆表格同步说明</summary>

<sub>

- **独立方案池**：角色与用户均支持单卡 **启用 / 停用**、**原地改名**、**随机重摇** 与 **允许同名多方案**（同时启用多套同名方案时，正文与预览均按条随机切换皮肤）。点击气泡头像或姓名也可在正文内直接微调外观。
- **用户映射与人称识别**：在 **角色 → 用户映射** 中可为当前人设或不同剧本自设配置专属样式与多分隔符称呼；支持独立开关 **匹配当前人设**、**识别「我」** 与 **识别「你」**（关闭自动开关后，手动写入映射称呼中的词仍正常生效）。
- **外部记忆同步**：在角色列表或用户映射顶部可点击 **同步全部资料** 或开启 **自动同步**（仅在表格更新时触发，无后台轮询）；支持勾选具体表名与自定义 5 组字段列关键词。
  - 已适配：[龙血玄黄·数据库（shujuku）](https://github.com/AlbusKen/shujuku) 与 [柚月记忆表格（ST-Memory-Context）](https://github.com/gaigai315/ST-Memory-Context)。
  - 同步结果按会话 ID 严格隔离，切换对话自动切换、退回首页自动清空视图；卡片展开后的 **角色信息** 页签支持独立手填补充（自动同步不覆盖手填），生图时按 **手填补充 > 表格同步 > 角色卡 > 对话正文** 顺序读取。
- **示例人物**：底部内置「林晚（示例）」与「沈砚（示例）」双示例档案（各配 10 种情绪头像），与真实正文角色完全隔离，支持启停、改名与一键重置。

</sub>

</details>

### 四、情绪色标与外置图标

内置 10 组情绪色系、7 款胶囊形态与「物象 / 表情」两套外置图标；支持自定义映射词管理弹窗、Iconify 在线检索、透明贴纸上传及 AI 批量分桶配图。

<details>
<summary>展开情绪色标与自定义映射操作方法</summary>

<sub>

- **展示与形态**：在 **角色 → 心情色标** 可切换 **文字与图标 / 仅文字 / 仅图标** 与 **物象 / 表情** 预设，并支持全局统一胶囊形态或按情绪独立配置颜色与形状。
- **自定义映射**：输入单个或多个心情词（逗号/顿号分隔）即可手动归桶，或点击 **AI 分桶** 自动分类并匹配图标；全部已添加映射收纳在 **管理映射** 弹窗中，支持按词搜索、按色系筛选、单独改图与删词。
- **自定义色系与图标**：支持新建自定义情绪色系或由 AI 批量设计；点击情绪图标可打开选图器，支持关键词中英文检索 Iconify 图标库或上传本地透明贴纸。

</sub>

</details>

### 五、头像生图工坊、后台队列与多引擎接入

提供 **单张生图** 与 **批量情绪生图** 轻量工坊，支持 5 类生图渠道；任务提交后进入全局后台串行队列，关闭面板继续对话期间自动静默生成并热更新正文气泡。

<details>
<summary>展开后台队列、生图渠道与悬浮进度说明</summary>

<sub>

- **后台队列与真中断**：在 **角色 → 头像队列**（或面板顶栏动态进度胶囊）查看全部任务；支持 **跳过当前**、**全部终止**（直接中断网络请求）、单条 **重试** 与点击眼睛查看渠道、耗时与完整正/反向提示词。队列日志仅存当前浏览器 `localStorage`，图片压缩存浏览器 IndexedDB，不写入服务器配置。
- **悬浮进度反馈**：生图运行中，悬浮球内部呈现动态水波液位上涨进度并在球心显示当前进度（如 `2/6`）；全部结束后右上角亮起温和绿点（有异常为琥珀点），点击或 6 秒后自动淡出。
- **头像库管理**：所有上传或生成的头像均可在本地头像库复用、锁定防清理或下载到本地；支持按主头像与 10 种情绪差分头像分别管理。
- **内置 5 类生图渠道**（进入 **AI 助手 → 生图** 配置）：
  - **Metheus-Qing（直连 / 柏宝绘）**：适配自然语言提示词（如 MOSS），默认 4 步出图，原生解析 SSE 进度与裸像素流。
  - **OpenAI 兼容接口**：填写 `/v1/images/generations` 对应地址、密钥与模型。
  - **第三方 NovelAI**：独立配置接口与 API Key，自动切换 Danbooru Tag 风格提示词并解析 ZIP / PNG / JSON 响应。
  - **原版柏宝绘 / 智绘姬桥接**：分别复用已安装的 `ST-BaiBai-Image` 公共接口与 `st-chatu8` 事件总线，默认不覆盖原插件正反向提示词。

</sub>

</details>

<details>
<summary>展开教程：Metheus-Qing 本地配置与云端酒馆 FRP 直连手机生图</summary>

<sub>

**相关项目**
- **frp（内网穿透服务端 / 客户端）**：https://github.com/fatedier/frp
- **Metheus-Qing（安卓本地生图服务）**：https://github.com/zhanghaiqing123/Metheus
- **魔改版 tt 柏宝绘（搭配 Metheus-Qing 使用的酒馆生图脚本）**：https://github.com/909446008/tt-metheus-qing

**场景 A：酒馆与 Metheus-Qing 在同一设备**
1. 在手机打开 Metheus-Qing 并启动本地生图服务（默认端口 `8081`）。
2. 进入 **AI 助手 → 生图** 选择 **Metheus-Qing（直连 / 柏宝绘）**，接口地址填 `http://127.0.0.1:8081/generate`，密钥留空，点击 **测试生图**。

**场景 B：云端酒馆通过 FRP 直连手机 Metheus-Qing**

架构链路：`浏览器 → 云服务器 Nginx (HTTPS) → frps → 手机 frpc (WSS) → 手机 127.0.0.1:8081`。

1. **云服务器部署 `frps`**（从 [fatedier/frp](https://github.com/fatedier/frp) 下载对应版本，监听回环端口，勿将生图端口直接暴露至 `0.0.0.0`）：

```toml
# frps.toml
bindPort = 7000
transport.tls.force = false
auth.method = "token"
auth.token = "<你的FRP连接密钥>"
vhostHTTPPort = 0
```

2. **云服务器 Nginx 增加鉴权代理路径**（与酒馆同域复用 443 端口）：

```nginx
location ^~ /_metheus/img/ {
    if ($request_method = OPTIONS) {
        add_header Access-Control-Allow-Origin "$http_origin" always;
        add_header Access-Control-Allow-Methods "GET, POST, OPTIONS" always;
        add_header Access-Control-Allow-Headers "Content-Type, Accept, X-Metheus-Token" always;
        return 204;
    }
    if ($http_x_metheus_token != "<自定义生图鉴权Token>") {
        return 403;
    }
    proxy_pass http://127.0.0.1:35121/;
    proxy_http_version 1.1;
    proxy_set_header Host 127.0.0.1:8081;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 600s;
}
```

3. **手机端配置 `frpc`**：

```toml
serverAddr = "<你的云端酒馆域名>"
serverPort = 443
transport.protocol = "wss"
auth.method = "token"
auth.token = "<与服务器一致的FRP连接密钥>"

[[proxies]]
name = "metheus-img-8081"
type = "tcp"
localIP = "127.0.0.1"
localPort = 8081
remotePort = 35121

[[proxies]]
name = "metheus-lora-8082"
type = "tcp"
localIP = "127.0.0.1"
localPort = 8082
remotePort = 35122
```

4. **在 BubbleSkin 中填写**：进入 **AI 助手 → 生图 → Metheus-Qing（直连 / 柏宝绘）**，接口地址填 `/_metheus/img/generate`，密钥填 `<自定义生图鉴权Token>`（请求将自动附带 `X-Metheus-Token`），提示词风格保持 **自然语言**，点击 **测试生图** 验证连通。

</sub>

</details>

### 六、AI 助手与提示词管理

支持配置多套语言模型并按功能独立路由；覆盖样式生成、配色生成、格式定制、提示词缝合、预览样例、心情分桶、情绪设计、外观提取、别称推荐与性别识别，所有功能的 `system` / `user` 提示词均可透明编辑与恢复默认。

<details>
<summary>展开模型配置与功能路由说明</summary>

<sub>

- **模型方案**：进入 **AI 助手 → 模型** 可添加多套 OpenAI 兼容接口或复用当前聊天接口，支持 **获取模型** 与 **测试连接**。
- **按功能路由**：可为不同辅助功能指定不同模型（例如轻量快速模型负责性别/别名/分桶，主力模型负责提示词缝合与样式设计），留空则跟随默认模型。
- **提示词中心**：进入 **AI 助手 → 提示词** 选择任意功能（头像提示词细分自然语言与 Tag 两套），支持增删改条目、单独开关与一键恢复默认。

</sub>

</details>

---

## 数据来源与开源协议

内置情绪色系、配色与图标能力参考以下开源项目：

| 项目 | 地址 | 许可证 |
| :--- | :--- | :--- |
| The Emotion Dictionary | https://emotioninside.org/data/ | CC BY 4.0 |
| emotion-design-tokens | https://github.com/RajKotwal/emotion-design-tokens | MIT |
| KCoEM | https://zenodo.org/records/21131097 | CC BY 4.0 |
| Catppuccin Palette | https://github.com/catppuccin/palette | MIT |
| Open Color | https://github.com/yeun/open-color | MIT |
| Iconify | https://iconify.design/ | MIT / 各图标集协议 |

本扩展代码采用 **MIT License**。
