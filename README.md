# ST-BubbleSkin

面向 SillyTavern 与 Luker 的对话与内心独白气泡扩展。模型仅输出语义标记，外观样式、配色、动效、头像、性别标识与情绪色标均由扩展在前端完成渲染，不修改原始消息文本。

## 功能概览

- **多格式解析**：内置多行块标记（`[[BUBBLE|...]] ... [[END]]`）、单行对白/心声标记、引号与星号斜体规则、行内混排提取及流式提前成泡；支持快捷模板、正则表达式与自定义多行块规则。
- **外观与动效**：内置 14 款气泡样式、12 套双模默认配色（支持东方雅色 / Catppuccin / Open Color / Coolors 在线导入）、7 款动效与 3 档排版密度；支持可视化新建样式、点选实时预览与旁白轻样式。
- **角色与头像**：按当前对话自动隔离角色并支持星标收藏为全局人物；展开后按 **外观 / 头像 / 别称** 分栏管理，支持本地上传、URL、本地头像库复用与 AI 生成主头像及 10 情绪差分多头像（压缩存至 IndexedDB，支持锁定保护与下载保存）；支持在角色名下直接绑定别称及自动/AI 别名归并。
- **情绪色标与外置图标**：内置 10 组情绪色系、7 款胶囊形态与「物象 / 表情」两套胶囊外置图标（支持图标与文字 / 仅文字 / 仅图标三档切换）；内置 Iconify 开源图标库中英文检索与透明贴纸上传，支持 AI 批量分桶配图及 AI 设计情绪胶囊。
- **性能与交互**：默认完整渲染最近 4 层，更早楼层可选轻渲染或不渲染，离屏动效自动挂起；桌面端为可拖拽缩放的非阻断浮窗，移动端为三档吸附底部抽屉，悬浮入口支持贴边半藏与顶栏一键显隐。
- **AI 助手**：支持多套语言模型方案与按功能独立路由；全部 AI 功能提示词均可在面板内按 `system` / `user` 条目自由编辑或恢复默认。

## 安装

### 通过 GitHub 安装（推荐）

1. 在 SillyTavern / Luker 打开 **扩展（Extensions）→ 安装扩展（Install Extension）**。
2. 填入仓库地址并安装：
   ```
   https://github.com/909446008/ST-BubbleSkin
   ```
3. 刷新页面后，可通过右侧悬浮入口或输入框旁扩展菜单打开 `BubbleSkin`。

### 手动安装

将本仓库复制到 `public/scripts/extensions/third-party/ST-BubbleSkin/` 目录并刷新页面。

## 快速上手

1. **格式提示词**：进入 **规则 → 提示词** 复制默认格式提示词，任选以下一种方式注入（优先推荐世界书常驻条目）：
   - **世界书（推荐）**：新建条目粘贴提示词，策略设为 **常驻（蓝灯 / Constant）**，插入位置选 **`@D`（指定深度）**，角色设为 **`System`**，**深度填 `0` 或 `1`**（深度从最新消息往上倒数，数字越小越贴近回复末尾、模型服从度越高）。
   - **对话预设**：添加为预设末尾的 `System` 条目。
   - **作者注释**：角色设为 `System`，深度填 `1`。
2. **语言模型**：进入 **AI 助手 → 模型** 新增接口方案，点击 **获取模型** 与 **测试连接**，可按功能分别指定模型。
3. **正文快捷操作**：直接点击聊天中任意气泡的头像或姓名，可在不打开设置面板的情况下切换外观、定制专属样式、拆开别名或一键生成头像。

## 头像生图配置

进入 **AI 助手 → 生图**，可配置并切换多套生图方案：

- **Metheus-Qing（本地 / 手机穿透）**：原生支持 SSE 进度与自然语言提示词（适配 MOSS 等模型）。
- **OpenAI 兼容接口**：填写 `/v1/images/generations` 对应地址、密钥与模型。
- **第三方 NovelAI**：独立填写接口地址与 API Key，自动适配 Tag 标签提示词，支持直接解析 ZIP / PNG / JSON 响应。

每套方案均内置适合正方形头像构图的固定正向头部词与固定反向提示词，支持自由修改或恢复默认。

<details>
<summary>展开教程：Metheus-Qing 本地配置与云端酒馆 FRP 直连手机生图</summary>

### 相关项目

- **frp（内网穿透服务端 / 客户端）**：https://github.com/fatedier/frp
- **Metheus-Qing（安卓本地生图服务）**：https://github.com/zhanghaiqing123/Metheus
- **魔改版 tt 柏宝绘（搭配 Metheus-Qing 使用的酒馆生图脚本）**：https://github.com/909446008/tt-metheus-qing

### 场景 A：酒馆与 Metheus-Qing 在同一设备

1. 在手机打开 Metheus-Qing 并启动本地生图服务（默认端口 `8081`）。
2. 在 **AI 助手 → 生图** 中选择 **Metheus-Qing** 方案，将接口地址设为 `http://127.0.0.1:8081/generate`，鉴权密钥留空，点击 **测试生图**。

### 场景 B：云端部署的酒馆通过 FRP 直连手机 Metheus-Qing

架构链路：`浏览器 → 云服务器 Nginx (HTTPS) → frps → 手机 frpc (WSS) → 手机 127.0.0.1:8081`。

#### 1. 云服务器部署 `frps`

从 [fatedier/frp](https://github.com/fatedier/frp) 下载对应架构的 `frps`（或在云服务器以 Docker 启动，监听本机端口，禁止将生图映射端口暴露到公网 `0.0.0.0`）：

```toml
# frps.toml
bindPort = 7000
transport.tls.force = false
auth.method = "token"
auth.token = "<你的FRP连接密钥>"

# 使用 WebSocket 通道供 Nginx 反代复用 443 端口
vhostHTTPPort = 0
```

若通过 Nginx 443 转发 WSS，可在站点配置中增加路径（例如 `/~frp`）反代至 `frps` 的 WebSocket 端口，同时暴露受鉴权保护的生图代理路径：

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

#### 2. 手机端配置 `frpc`

在手机端运行 FRP 客户端，将本地 `8081`（生图）与可选 `8082`（LoRA 管理）映射至云服务器回环端口：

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

#### 3. 在 BubbleSkin 中填写

1. 打开 **AI 助手 → 生图 → Metheus-Qing**。
2. 接口地址填写：`/_metheus/img/generate`（同域部署时无需填域名，自动走 HTTPS 无跨域）。
3. 密钥栏填写上述 Nginx 配置中的 `<自定义生图鉴权Token>`（请求将自动附带 `X-Metheus-Token` 头）。
4. 保持提示词风格为 **自然语言**，点击 **测试生图** 验证连通。

</details>

## 数据来源与开源协议

内置情绪色系与配色数据参考以下开源项目：

| 项目 | 地址 | 许可证 |
| :--- | :--- | :--- |
| The Emotion Dictionary | https://emotioninside.org/data/ | CC BY 4.0 |
| emotion-design-tokens | https://github.com/RajKotwal/emotion-design-tokens | MIT |
| KCoEM | https://zenodo.org/records/21131097 | CC BY 4.0 |
| Catppuccin Palette | https://github.com/catppuccin/palette | MIT |
| Open Color | https://github.com/yeun/open-color | MIT |

本扩展代码采用 MIT License。
