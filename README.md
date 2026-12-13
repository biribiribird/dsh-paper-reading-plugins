<div align="center">

<img src="icon.svg" width="96" alt="Paper Reader" />

# Paper Reader · 论文精读

**为 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) 打造的中英逐句对照论文阅读插件**

左边是流畅的中文译文,右边是原版 PDF,点一句话,原文位置立刻高亮。

[中文](README.md) · [English](README.en.md)

![license](https://img.shields.io/badge/license-MIT-blue)
![platform](https://img.shields.io/badge/platform-DSH%20Web-orange)
![lang](https://img.shields.io/badge/translation-EN%20→%20中文-brightgreen)

<!-- 主视觉:请替换为真实截图或 GIF,见下方「素材拍摄指南」 -->
<img src="docs/images/hero.gif" width="880" alt="Paper Reader 演示" />

</div>

---

## ✨ 特性一览

| | 功能 | 说明 |
|---|---|---|
| 🔗 | **逐句对齐** | 每个中文句子都对应一个英文句子,并映射到 PDF 上的具体区域 |
| 📄 | **双栏沉浸阅读** | 左半屏中文长文,右半屏原版 PDF 页面,铺满整个半屏 |
| 🖱️ | **点击定位** | 点击或选中中文句子,PDF 自动跳转并高亮原文位置 |
| ⌨️ | **打字机模式** | 被选中的句子会滚动到阅读栏的垂直中心 |
| ⚡ | **流式翻译** | 先发布首块草稿即可开始阅读,后续分波翻译,完成后无缝替换,无需刷新 |
| 🧮 | **富文本与公式** | 译文支持 Markdown 和 LaTeX(`$行内$`、`$$独立$$`),由 KaTeX 渲染 |
| 🖼️ | **图表保持原样** | 图、表、公式、伪代码不翻译,只给出提示和页码索引 |
| 💬 | **划词提问** | 选中译文后右键,把中英文、相邻图表和 PDF 裁剪图一起发给 DSH 提问 |
| 🔍 | **PDF 工具** | 翻页、缩放、手形平移、适应页面 |
| 🔒 | **数据本地化** | 文库存放在本地,不进入会话记录,没有额外的翻译服务 |

## 🖼️ 效果展示

> 下面的图片需要你自己截取,位置和命名见[素材拍摄指南](#-素材拍摄指南)。

### 1. 论文文库

<img src="docs/images/library.png" width="860" alt="论文文库" />

### 2. 双栏对照阅读

<img src="docs/images/reader.png" width="860" alt="双栏阅读器" />

### 3. 点击中文句子,定位 PDF 原文

<img src="docs/images/click-locate.gif" width="860" alt="点击定位" />

### 4. 流式翻译:草稿逐步补全

<img src="docs/images/streaming.gif" width="860" alt="流式翻译" />

### 5. 划词提问

<img src="docs/images/ask-card.png" width="860" alt="划词提问" />

## 🚀 快速开始

### 前置条件

- 已安装并可运行的 **DSH**(版本 `>=0.2.0`,Web 版)
- 系统安装 **Poppler**(提供 `pdftotext` 和 `pdftoppm`)

```bash
# Debian / Ubuntu
sudo apt install poppler-utils
# macOS
brew install poppler
```

### 安装

```bash
git clone https://github.com/<你的用户名>/paper-reading-plugins.git
```

然后在 DSH 中把本目录作为 bundle 启用。`cordis.patch.yml` 会把插件注册为 `@local/dsh-paper-reader`:

```yaml
- insert:
    - id: paper-reader
      name: '@local/dsh-paper-reader'
```

启用后**重启一次 DSH Web**,让 Host 加载插件代码和内置 skill。首次激活时会自动写入示例论文《Attention Is All You Need》节选。

### 阅读一篇新论文

1. 在左侧边栏点开 **Paper Reader / 论文阅读**。
2. 在顶部 **添加论文** 区域选择 PDF,或把 PDF 直接拖到页面上。
3. DSH 会创建一个独立的导入会话,自动完成提取、翻译、对齐和发布。
4. 首块译文以**草稿**形式发布,点击即可开始阅读。其余部分在后台继续翻译,你可以去做别的事。

也可以手动处理:把 PDF 放进 [`uploads/`](uploads/README.md),然后对 DSH 说:

```text
用 paper-reader 读这篇论文:uploads/your-paper.pdf
```

## 🧠 工作原理

```mermaid
flowchart LR
    A[上传 PDF] --> B[Poppler 提取文本和几何信息]
    B --> C[生成英文骨架 skeleton]
    C --> D[切成 60-100 条的 chunk]
    D --> E[并行翻译 DSH / 子代理]
    E --> F[合并并校验 paper-reader/v1]
    F --> G[paper_reader_publish 发布]
    G --> H[句子到 PDF 区域映射]
    H --> I[阅读器展示]
    D -. 首块优先 .-> J[发布草稿]
    J --> I
    E -. 每一波 .-> J
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant P as 面板 client.js
    participant H as Host index.js
    participant S as paper-reader skill
    U->>P: 上传 PDF
    P->>H: 创建导入会话
    H->>S: 触发 skill
    S->>H: 发布草稿 draft
    P-->>H: 轮询文库
    S->>H: 分波发布进度
    S->>H: 发布完整版
    H-->>P: 完整版替换草稿
```

### 项目结构

```text
.
├── index.js              # Host 入口:HTTP 路由、发布工具、skill 注册
├── client.js             # Web 面板:文库、阅读器、PDF 查看器、提问卡片
├── lib/
│   ├── http.js           # 同源只读 API、Range 流式响应、PDF 上传
│   ├── library.js        # 文库存储、发布流水线、元数据 sidecar
│   ├── paper-schema.js   # paper-reader/v1 校验边界
│   └── pdf-layout.js     # Poppler 文本几何、页面渲染、句子到区域映射
├── skills/paper-reader/  # 内置 skill(提取、分块翻译、合并脚本)
├── locale/               # 中英文界面文案
├── seed/                 # 首次启用写入的示例论文
├── uploads/              # 手动上传目录(内容被 .gitignore 忽略)
├── docs/                 # 文档与图片素材
├── cordis.patch.yml      # DSH 插件注册补丁
└── package.json
```

## 📐 翻译规则

| 内容 | 处理方式 |
|---|---|
| 标题、副标题、章节标题、摘要、正文和附录 | 逐句中英对照 |
| 图、表、独立公式、伪代码 | 保留原样,不翻译 |
| 参考文献、致谢、页眉页码、附录目录 | 默认省略 |

校验边界会拒绝以下论文:任何正文句子没有恰好一条中文译文,或图表带有译文字段。无法定位到 PDF 的句子仍保留译文,但无法高亮,需要修正其英文原文后重新发布。

## 🔒 数据与隐私

- 文库位于 `$DSH_HOME/paper-reader/`(默认 `~/.dsh/paper-reader/`),不写入会话日志。
- 面板通过同源只读路由 `/paper-reader/api/` 取数。它**不是**带鉴权的多用户 API,请让 Web Host 只监听回环地址,或按保护 DSH 的方式保护它。
- 本插件不上传论文,也不调用独立的翻译服务。翻译由 DSH 按 skill 完成,属于普通的模型调用,受你所配置模型服务商的数据政策约束。
- 从文库目录删除文件,论文就会从面板中消失;卸载插件不会删除文库。

## ⚠️ 限制

- 依赖 Poppler。扫描版 PDF 需要先做 OCR 或视觉识别。
- PDF 以页面图片加可点击区域的形式显示,图片本身不是可选中的文本层,中文译文可以正常选中。
- PDF 版本上限 **100 页 / 80 MiB**。
- 目前只支持 英文 → 中文。
- 只能在 Web 版 DSH 中使用,需要 `/paper-reader` 路由。

## 🎨 设计说明

阅读页的版式参考了长文阅读站点的编辑式排版:衬线标题、宽松页边距、目录栏和克制的分隔线。没有复制任何第三方图稿、字体、CSS 或资源。面板采用自己的暖纸色画布(浅色为奶油色,深色为暖炭色)加陶土色点缀。图标是本项目原创 SVG,示例中的 Transformer 图是演示用的原创示意图,不是论文原图。

中文正文使用系统 CJK 无衬线字体栈(Noto Sans SC / 思源黑体 / 苹方 / 微软雅黑),行高 1.8,首行缩进两字,完全离线、加载很快。

## 📸 素材拍摄指南

README 引用的图片放在 [`docs/images/`](docs/images/),请按下表命名:

| 文件 | 内容 | 建议 |
|---|---|---|
| `hero.gif` | 完整演示:上传、阅读、点击定位 | 10–15 秒,宽度 1280 |
| `library.png` | 论文文库页 | 展示多张论文卡片和进度 |
| `reader.png` | 双栏阅读器 | 左中文、右 PDF,选中一句 |
| `click-locate.gif` | 点击中文句子后 PDF 高亮 | 5–8 秒 |
| `streaming.gif` | 草稿逐步补全 | 可加速录制 |
| `ask-card.png` | 划词右键提问卡片 | 含问题和回答 |

录屏工具推荐 [ScreenToGif](https://www.screentogif.com/)(Windows)、[Peek](https://github.com/phw/peek)(Linux)、[Kap](https://getkap.co/)(macOS)。用 `gifsicle -O3 --lossy=80` 压缩,单个 GIF 尽量控制在 5 MB 以内。

## 🤝 贡献

欢迎提交 Issue 和 PR。仓库只维护代码层面的内容,运行时数据(`.dsh-paper-reader/`、`uploads/` 下的 PDF)已被忽略,请勿提交论文文件。

## 📄 许可证

[MIT](LICENSE)
