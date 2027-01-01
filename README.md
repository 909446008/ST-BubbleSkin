# ST-BubbleSkin

面向 SillyTavern 与 Luker 的对话气泡扩展。模型按约定输出对白与心声标记，样式、配色、头像和情绪色标由前端渲染，原始聊天记录保持不变。

![示例对话效果](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/example-bubbles.png)
*示例对话效果*

[![日间 · 对话气泡](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/chapter-day-preview.png)](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/chapter-day.png)
*日间 · 左右交替的对话气泡（点图看完整章节）*

## 快速安装

在 SillyTavern / Luker 打开 **扩展（Extensions）→ 安装扩展（Install Extension）**，填入仓库地址并刷新页面：

```text
https://github.com/909446008/ST-BubbleSkin
```

刷新后从侧边悬浮入口、输入框旁的扩展菜单或扩展抽屉里的 **BubbleSkin** 进入。

<details>
<summary>展开手动安装与格式提示词注入</summary>

- **手动安装**：把本仓库放到 `public/scripts/extensions/third-party/ST-BubbleSkin/`，刷新页面。
- **格式提示词**：内置默认提示词开箱即用；在 **规则 → 提示词** 编辑后，点 **注入 ▾** 一键写入：
  - **世界书**：自动写入托管条目（常驻 / `System` / 深度 4），对所有角色生效，重复注入自动更新内容。
  - **作者注释**：写入当前聊天（`System` / 深度 4 / 间隔 1）。
  - **复制到预设**：复制提示词后，手动粘贴到对话预设末尾的 `System` 条目。
  - 支持自定义提示词，可随时点 **恢复默认** 还原为内置版本。
- **合并已有提示词**：在 **规则 → 提示词 → 提示词缝合** 填入主提示词与参考内容，生成兼容版本并查看改动明细。

</details>

## 核心功能

### 格式解析与流式输出

支持多行块、单行标记与叙述中的行内对白，规则可在面板中增删和开关。流式输出时提前成泡，未闭合不闪源码，结束后自动定稿，不改动原始消息文本。

<details>
<summary>展开规则、解析与提示词配置</summary>

![规则 · 格式提示词](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-rules-prompt.png)
*规则 · 格式提示词*

![规则 · 对白规则](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-rules-dlg.png)
*规则 · 对白规则*

![规则 · 心声规则](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-rules-tht.png)
*规则 · 心声规则*

![规则 · 多行与测试](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-rules-block.png)
*规则 · 多行与测试*

- **多行块**：默认启用 `[[BUBBLE|type=…|name=…|mood=…]] … [[END]]`，另附一组默认停用的 `<<BUBBLE|…>> … <<END>>`。开始行与结束行可改成任意正则；块内类型按每条规则的对白类型词 / 心声类型词识别，首词同步到标准格式提示词与默认样例。块被压成一行也能解析，误写的旁白块会剥掉。
- **单行规则**：默认开启 `【对话|姓名|心情|正文】`、`【对话|姓名|正文】` 及心声同款。另备尖括号三段、剧本冒号、直角引号、双引号、星号斜体、括号心理等规则，按需开启。新增规则可用快捷模板（`{name}` `{mood}` `{text}`），或填正则与姓名 / 心情 / 正文三个分组序号，多条可同时生效。
- **行内混排**：叙述中夹的对白可抽成气泡，如「她推开门笑道：『你回来啦。』」；开关在 **外观 → 通用 → 排版与显示**。兼容酒馆把引号转成 `<q>`、把斜体转成 `<em>` / `<i>` 的情况。
- **流式输出**：未闭合的块与写到一半的标记行先占位，内容不丢、不闪源码，流结束后定稿。顶部状态徽章默认对白显示「讲话中……」、心声显示「思索中……」，在 **外观 → 通用** 开关和改文案，点 **试看** 看效果。
- **渲染保护**：代码块、思维链、已渲染气泡等节点跳过；生图插件的图片节点与旁白原文原位保留。
- **无署名规则**：独占行引号、斜体这类没带名字的规则归到本楼层说话人；未知角色按同一条消息里的出场顺序临时分配外观，不落库。
- **恢复标准规则**：误删默认块规则时点 **恢复标准规则**，只补回内置那条，不动自建规则。
- **解析测试**：在 **规则 → 多行与测试** 点 **在预览区编辑测试**，贴入文本即可查看解析结果。

![规则 · 提示词缝合](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-rules-stitch.png)
*规则 · 提示词缝合*

</details>

### 外观、动效与双端交互

内置 14 款气泡样式、12 套日夜双色组、7 款动效与 4 档主题预设，面板皮肤跟随酒馆主题。桌面端是可拖拽缩放的浮窗，手机端是三档吸附的底部抽屉。

<details>
<summary>展开外观配置、排版与交互</summary>

![外观 · 通用](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-visual-base.png)
*外观 · 通用*

![外观 · 动效](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-visual-motion.png)
*外观 · 动效*

![外观 · 样式](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-visual-styles.png)
*外观 · 样式*

![外观 · 配色](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-visual-palettes.png)
*外观 · 配色*

- **样式**：14 款内置样式（圆润气泡、直角卡片、玻璃拟态、双线描边、渐变斜切、邮票齿边、信笺折角、霓虹细框、云锦卷轴、书简诗笺、侧署竖排、骑边铭牌、素线引语、古卷印笺），每张卡带缩略气泡，单款可停用。**新建样式** 可编辑圆角、底面、边框、阴影、左侧强调色条与附加 CSS。样式库支持导入社区精选 8 款与导出自建样式。
- **配色**：12 套内置配色，支持搜索与「全部 / 已启用 / 自定义」筛选；每套可改 6 个槽位（气泡背景、渐变辅色、正文、边框、强调色、头像底色）。配色库提供东方雅色 36、精选社区 16、Catppuccin 14、Open Color 13 与 Coolors，也可粘贴 JSON 地址；导入时检查对比度并列出偏低项。
- **动效**：7 款（匀净呼吸、斜向掠光、边线光晕、轻微浮沉、暗波涌动、薄雾微漾、边缘涟漪）。对白与心声分别开关，可选「全部统一」或「按角色区分」，强度分 轻柔 / 标准 / 明显。角色相位按名字计算，不会整屏同步。
- **排版**：气泡密度、正文字号（跟随酒馆或 11–24px）、最大宽度（40%–100%）、对齐方式（全部居左 / 交替左右 / 按人定边）与 **自己靠右对齐**；旁白样式、心情展示、头像来源均可配置，头像、性别角标、心情色标可单独关闭。
- **主题预设**：全部风格、清光素笺、夜色浮光、古卷印笺四档，卡片直接显示该主题的气泡。点 **重新随机** 给未锁定的角色换一套。
- **实时预览**：右侧画布用当前样例走真实规则解析。可筛 全部 / 对白 / 心声；开启 **酒馆底色** 时沿用聊天区底色与字体。**AI 样例** 从人物库抽 2–5 人按当前规则写一段，**编辑样例** 可直接改文本。
- **面板皮肤**：默认采样聊天卡片底色、字色、边框与字体；切换酒馆日夜主题时按原色相生成对应版本，文字对比度校到 5.5 以上。也可切回内置深浅皮肤。
- **桌面与手机**：桌面浮窗可拖标题栏、双击回中，五向缩放，位置和尺寸会记住，最小 360×440。手机端顶部抓手在半屏（54dvh）与全高（92dvh）间切换，往下拖可落回半屏或关闭；离边留 16px 避开系统侧滑返回。悬浮入口可拖动贴边，静置后半藏。
- **性能**：默认完整渲染最近 4 层，可选 2 / 8 / 16 层或「不限」，也能手填 0–500；更早楼层选轻渲染或不渲染。离屏楼层的动效自动挂起，流式输出按约 90ms 节流重排。

</details>

### 角色、用户映射与资料同步

角色按当前对话分开管理，也可设为全局生效；用户映射单独一页。可接龙血数据库与柚月记忆表格按会话同步外貌与状态，不覆盖手填内容。

<details>
<summary>展开角色方案、用户映射与同步</summary>

![角色 · 角色列表](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-chars-list.png)
*角色 · 角色列表*

![角色 · 角色卡 · 头像页](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-chars-avatar.png)
*角色 · 角色卡 · 头像页*

![角色 · 用户映射](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-chars-users.png)
*角色 · 用户映射*

- **角色列表**：范围可切 当前对话 / 全局人物 / 全部，输入名字直接加（允许重名）。出场未建档的角色先以临时卡列出，动一下即建档。顶部开关为 会话性别、AI 判性别、自动别名、AI 判别名，右侧为 全员随机 与 **重置随机**。
- **方案卡**：支持启停、原地改名、随机重摇整套外观与动效、星标设为全局与删除；配色、样式、动效、性别、站位、别称以摘要芯片展示，点一下直接改。页签为 头像、别称、角色信息。
- **别称与归并**：多个别称可用逗号、顿号或空格分隔，手动添加优先；本地识别叠字昵称及小 / 阿 / 老前缀、敬称后缀、英文名首词。开启 **AI 判别名** 时新称呼每会话只问一次。显示保留原文称呼，外观按标准名走；在正文浮层点 **拆开别名归并** 可取消归并。
- **性别**：顺序为 手动设定 > 角色卡文字线索 > 会话缓存；都没有时异步请求模型补充，不阻塞渲染，失败不提示。未知挂灰心。
- **用户映射**：支持 匹配当前人设、识别「我」、识别「你」，范围可选 全部 / 当前对话 / 全局；当前人设自动占一张卡，称呼页签为「映射称呼」。
- **外部资料同步**：适配龙血玄黄·数据库（shujuku）与柚月记忆表格（ST-Memory-Context）。角色列表和用户映射顶部提供 **同步全部资料**、**自动同步**（仅在表格更新时触发，不轮询）及同步规则设置：数据源、新人物自动建档、目标表格、表名关键词、五组列关键词（姓名 / 性别 / 年龄与身份 / 外貌与衣着 / 性格与状态）。数据按会话 ID 隔离，最多留最近 60 个会话；自动同步不盖手填内容，也不重画头像。
- **角色信息页签**：显示来源表名，**同步此人** 拉一次，下方可手填补充（只对本会话有效）。生图资料按 手填补充 > 表格同步 > 角色卡 > 对话正文 的顺序取用。
- **示例人物**：底部两张「林晚（示例）」「沈砚（示例）」各带 10 张情绪头像，可启停、改名、重置，与真实角色分开。
- **正文快捷浮层**：点气泡头像或名字打开，可看大头像（点开 256 原图）、别名 → 标准名、配色 / 样式 / 本次动效 / 头像链接 / 性别；底部为 生成头像、定制样式、随机、更多。未署名角色不支持固定外观。

</details>

### 心情色标与外置图标

内置 10 组情绪色系、7 款胶囊形态与「物象 / 表情」两套外置图标。自定义词可批量归组，支持从 Iconify 检索、上传透明贴纸或让 AI 分桶。

<details>
<summary>展开情绪色标与自定义映射</summary>

![角色 · 心情色标](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-chars-mood.png)
*角色 · 心情色标*

![角色 · 编辑情绪](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-mood-editor.png)
*角色 · 编辑情绪*

- **展示**：在 **角色 → 心情色标** 切换 图标与文字 / 仅文字 / 仅图标，以及 物象 / 表情 两套图标；AI 分桶可选表情符号或 5 套 Iconify 合集之一。「全局统一形态」让所有情绪用同一形态，或切「按情绪独立」逐个改。
- **形态**：圆润药丸、直角切标、镂空细框、柔光微晕、色条徽章、虚线印章、斜切锐角。
- **自定义映射**：输入一个或多个词（逗、顿、分号、竖线、换行均可），选组后点 **添加**；也可点 AI 分桶，出草稿后逐个改图标和归属再确认。全部映射在「管理映射」弹窗里搜索、按色系筛选、换图、删词。
- **10 组情绪色系**：柔暖爱意、明朗愉悦、清冷平静、沉郁哀伤、烈怒凌厉、警觉紧张、深思幽微、笃定执着、偏执痴迷、惊惧绝望。点 **+ 新建** 填名字、主色和触发词即可添加；「AI 设计」填风格后生成并切到按情绪独立。
- **编辑浮层**：日间 / 夜间切换、实时预览、形态、主色、文字色、组默认图标与细分情绪图标，可单词改图或加词。
- **图标选择器**：常用图标速选、Iconify 五套合集在线中英文检索、手填 emoji / 符号 / 链接、上传透明贴纸（压成 64×64 PNG 存在本地）。
- **未配置词处理**：先整词命中，再按词根从长到短匹配归组；仍无匹配时按词计算固定组，同一词每次结果一致。

</details>

### 头像工坊与生图引擎

单张与批量情绪头像统一居中裁方、压成 256×256 存入浏览器 IndexedDB，任务在全局后台排队执行，关掉面板也继续。支持 Metheus-Qing、原版柏宝绘、智绘姬、OpenAI 兼容与 NovelAI 五类渠道。

<details>
<summary>展开头像工坊、队列与生图渠道</summary>

![AI 助手 · 生图](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-ai-image.png)
*① 生图引擎配置　② 实时预览*

- **头像库**：生成的图压成 256×256（单张约 15–30KB）存进 IndexedDB，配置里只留 `idb://` 索引。点头像看 256 原图、下载、锁定。头像库弹窗可按角色分组筛选，显示张数与体积；**清理未引用 (n)** 不动加锁与在用的图。单角色历史保留上限默认 20 张，填 0 不限，超出后轮换最老的未加锁闲置图。
- **单张生图**：选引擎与存放位置（主头像或某个情绪格），可勾「自动读取角色信息、角色卡与对话描写」并补充资料；提示词留空时开跑由 AI 编写，也可先点「AI 写词」看过再改。
- **批量情绪生图**：填五项外观（性别年龄、发型发色、五官长相、服装装扮、标志特征，可点「AI 填写」从角色资料提取），勾选情绪模板，定画风和引擎。开「自动放入对应情绪」时出图各进各的情绪格，温柔暖意那张同时当主头像。新增自定义情绪色系会同步进模板。
- **工坊预览条**：浮层底下显示本次提交的剩余张数与缩略图；在跑的可取消，失败显示短码，也可点「查看完整队列」。
- **后台队列**：点顶栏队列胶囊打开独立的 **头像队列** 抽屉，记录存当前浏览器 localStorage，留最近 80 条。可筛 全部 / 进行中 / 成功 / 终止·异常；支持 **跳过当前**、**全部终止**、**清理已结束**。每行可展开看引擎、时间、耗时、归位、错误说明与正反向提示词，也可重试或移除。成功条目可点 **重 Roll** 替换本条，原图留在头像库；重试原地替换原失败记录，同一目标同一槽位自动去重。错误短码为 429、504、鉴权、断连、超时、异常。
- **悬浮球进度**：跑图时球内水波升到对应液位，球心显示 `2/6` 这样的数字；结束后右上角亮绿点，有异常是琥珀点，6 秒后淡掉。
- **五类引擎**（在 **AI 助手 → 生图** 配置）：
  - **Metheus-Qing（直连 / 柏宝绘）**：自然语言提示词，默认 4 步，读 SSE 进度，也认裸像素流。
  - **原版柏宝绘**：复用已装的 `ST-BaiBai-Image`；可勾「同步存入柏宝绘图库」。
  - **智绘姬**：走已装的 `st-chatu8` 事件总线，状态栏显示连接情况。
  - **OpenAI 兼容生图**：填接口地址、密钥、模型名、尺寸、步数与 CFG。
  - **第三方 NovelAI**：独立接口与 API Key，自动切成 Tag 格式提示词，支持 ZIP（含 Deflate）、PNG、JSON 响应。
- **引擎配置**：可建多套方案并设默认（至少留一套），填方案名、引擎协议、提示词风格、地址、密钥、模型、宽高、步数、CFG 与固定正反向词，点 **测试生图** 验证；顶部总开关控制「写头像提示词时自动读取角色卡与对话描写」。
- **头像选用顺序**：对应情绪分格 > 主头像 > 酒馆角色卡 / 用户头像 > 名字首字（中文取第一个字，英文取首尾两字母）。

</details>

<details>
<summary>展开教程：Metheus-Qing 本地配置与云端酒馆跨网直连</summary>

**相关项目**
- **frp**：https://github.com/fatedier/frp
- **Metheus-Qing（安卓本地生图服务）**：https://github.com/zhanghaiqing123/Metheus
- **tt-metheus-qing（魔改版柏宝绘）**：https://github.com/909446008/tt-metheus-qing —— 包含不带 `format` 字段的裸 RGB SSE 像素流与直连 JPEG 传输补丁；换回上游原版会复现裸 RGB 图回不来。

**场景 A：酒馆与 Metheus-Qing 在同一设备**
1. 在手机打开 Metheus-Qing 并启动本地生图服务（默认端口 `8081`）。
2. 进入 **AI 助手 → 生图** 选择 **Metheus-Qing（直连 / 柏宝绘）**，接口地址填 `http://127.0.0.1:8081/generate`，密钥留空，点 **测试生图**。

**场景 B：云端酒馆通过 FRP 直连手机 Metheus-Qing**

链路：`浏览器 → 云服务器 Nginx (HTTPS) → frps → 手机 frpc (WSS) → 手机 127.0.0.1:8081`。生图端口只监听回环，不直接暴露到 `0.0.0.0`。

1. **云服务器部署 `frps`**（从 [fatedier/frp](https://github.com/fatedier/frp) 下载对应版本）：

```toml
# frps.toml
bindPort = 7000
transport.tls.force = false
auth.method = "token"
auth.token = "<你的FRP连接密钥>"
vhostHTTPPort = 0
```

2. **云服务器 Nginx 加鉴权代理**（与酒馆同域复用 443 端口）：

**通道一：BubbleSkin 直连**（认 `X-Metheus-Token` 请求头）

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

**通道二：柏宝绘路径 Token 直连**（柏宝绘直连模式不支持自定义请求头，把鉴权 Token 放进 URL 路径，如 `/_metheus/bbi-<自定义生图鉴权Token>/health`）

```nginx
location ^~ /_metheus/bbi-<自定义生图鉴权Token>/ {
    proxy_pass http://127.0.0.1:35121/;
    proxy_http_version 1.1;
    proxy_set_header Host 127.0.0.1:8081;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 600s;
}
```

未带正确 Token 的请求返回 403。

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

4. **在 BubbleSkin 中填写**：进入 **AI 助手 → 生图 → Metheus-Qing（直连 / 柏宝绘）**，接口地址填 `/_metheus/img/generate`，密钥填 `<自定义生图鉴权Token>`（请求自动带上 `X-Metheus-Token`），提示词风格保持 **自然语言**，点 **测试生图**。

</details>

### 头像套系

把一组角色的主头像与情绪头像存成套系，换画风时一键切换。套系只存图片引用，不复制图片本体，支持本卡与全局两种范围，可导入导出分享。

<details>
<summary>展开套系的保存、切换与恢复</summary>

- **入口**：设置面板「头像套系」主标签；角色方案卡片与正文气泡快捷浮层也可就地切换。
- **存为套系**：填名称、选风格标签与范围（本卡 / 全局），保存当前所有已启用角色的主头像与情绪头像。只给单个角色建套时，从角色卡片或气泡浮层点「存为套系」。
- **使用与恢复**：点「使用」把套系应用到当前卡里匹配的角色；卡片标注「N 个角色在用」，同一套可继续给其他角色使用。点「恢复自动」按应用前的快照还原，用户后续手动改过的头像保持不变。
- **编辑器**：点套系封面或名称进入，按角色展开槽位，可「从头像库选择」「重新生成」「补齐槽位」或移除单张。编辑器发起的生图完成后自动写回对应槽位。
- **导入导出**：套系菜单里点「导出」生成含图片的 `.avatarset.json`；点「导入」载入为全局套系。导出时若含外部链接或本地缺失的图片，会提示未打包张数。
- **图片引用保护**：套系与恢复快照引用的头像受保护，「清理未引用」与单角色轮换都不会删除它们。

</details>

### AI 助手与提示词

所有调用模型的入口集中在 AI 助手：模型方案、十项功能各自的模型分配与提示词编辑。样式、配色、格式、提示词缝合、预览样例、心情分桶、情绪设计、头像提示词、性别和别名都走这套配置。

<details>
<summary>展开模型、路由与工具</summary>

![AI 助手 · 模型](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-ai-model.png)
*① 语言模型方案　② 功能模型分配　③ 实时预览*

![AI 助手 · 提示词](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-ai-prompts.png)
*① 功能提示词　② 实时预览*

![AI 助手 · 格式](https://raw.githubusercontent.com/909446008/ST-BubbleSkin/docs/docs/screenshots/panel-ai-format.png)
*① 生成格式　② 实时预览*

- **模型方案**：可加多套，接口类型选「自定义接口（OpenAI 兼容）」或「当前聊天接口」。自定义的填地址与密钥，点 **获取模型** 拉列表，也可手打模型名；**测试连接** 显示毫秒耗时。可设默认、删除（至少留一套）。
- **功能模型分配**：十项各自指定方案——生成样式、生成配色、生成格式规则、提示词缝合、生成预览样例、心情批量分桶、情绪样式设计、头像提示词编写、性别辅助识别、称呼别名识别。留空跟随默认模型。
- **提示词中心**：**AI 助手 → 提示词**。下拉选功能（头像提示词分 自然语言 / Tag 标签），上方显示可用变量；每条可设 system / user、开关、上下移、改内容、删除，也可新增条目或 **恢复默认**。
- **生成样式**：写一句风格描述（如「古风宣纸与朱砂角标」）或随机生成，结果实时挂到预览，可反复「换配色」，满意点 **保存样式**，不满意点 **放弃**。
- **生成配色**：描述色调，一次出 3 套，逐套看气泡实样，勾选后导入。
- **生成格式**：描述输出格式或贴一段旧角色卡样例，一次给出可贴进酒馆的提示词、配套三组规则和自检样例，并按当前规则跑一遍确认命中。然后 **应用并复制** 或只复制提示词。
- **提示词缝合**：把格式协议、主提示词与参考 / 副提示词合成一份，目标格式选 **标准块格式** 或 **当前已启用规则**，输出语言可选 跟随主提示词 / 中文 / 英文。成品可改可复制，下方附摘要、逐条改动明细（保留 / 替换 / 新增 / 精简）与调整思路；缝合指令本身可在提示词中心修改。

</details>

### 语音朗读

气泡可按角色朗读：男女声各一套或按角色名固定分声，心声可单独开关并轻语，语速随心情微调。支持 Edge / OpenAI 接口、自定义免费站与浏览器内置三种引擎，同一时间只读一条。

<details>
<summary>展开语音朗读、音色分配与桥接</summary>

- **入口与气泡按钮**：在 **AI 助手 → 语音** 开关和配置，面板顶栏也有按钮直接切「新楼层自动朗读」。开启后每条气泡元信息栏多一个小喇叭，点一下读这条，再点停止。角色卡的 **语音** 页签可按人设定音色、语速与语调，并同步给 ST-LifeLink。
- **开关**：启用气泡朗读、新楼层自动连播（只跟最新一条非用户楼层走）、朗读心声、随心情微调语速、失败降级浏览器语音。
- **三种引擎**：
  - **Edge / OpenAI 接口**：接口地址默认 `/_edgetts/v1/audio/speech`（「同源代理」），也可点「OpenAI 标准」；密钥可留空。
  - **自定义免费站**：选 GET 或 POST；URL 模板池每行一条、逐条轮询，模板支持 `{{text}}` `{{voice}}` `{{rate}}` `{{pitch}}`，POST 可改 JSON Body 模板。
  - **浏览器内置**：用页面自带的语音合成，Edge 下优先挑微软自然音色。
- **音色分配**：一男一女，或按角色分声池（按名字稳定分配；女声 5 个：晓晓、晓伊、晓涵、晓双、晓墨；男声 4 个：云希、云扬、云健、云夏）。未知性别可选「使用保底音色」或「按名固定分配」。
- **语速与心情**：基础语速 0.7–1.4。开启「随心情微调语速」后，心声降一点语速和音量；暴怒略快略高，开朗略快，哀伤 / 绝望略慢略低。
- **试听与停止**：卡片右上角有 试听女声 / 试听男声 / 停止，显示播放耗时或失败原因。同句音频本地缓存（最多 40 条），播放时后台预取下一句；点停止会掐掉当前播报。导出配置时会清空语音密钥。
- **跨插件桥接**：`window.STBubbleSkinBridge.tts` 对外开放 开关状态 / 音色列表 / 解析音色 / speak / enqueue / stop，供 ST-LifeLink 等扩展调用。

</details>

<details>
<summary>展开数据来源与开源协议</summary>

内置情绪色系、配色与图标能力参考以下开源项目：

| 项目 | 地址 | 许可证 |
| :--- | :--- | :--- |
| The Emotion Dictionary | https://emotioninside.org/data/ | CC BY 4.0 |
| emotion-design-tokens | https://github.com/RajKotwal/emotion-design-tokens | MIT |
| KCoEM | https://zenodo.org/records/21131097 | CC BY 4.0 |
| Catppuccin Palette | https://github.com/catppuccin/palette | MIT |
| Open Color | https://github.com/yeun/open-color | MIT |
| Iconify | https://iconify.design/ | MIT / 各图标集协议 |

本扩展代码采用 MIT License。

</details>
