# PaperLoom 作品介绍文档

> 第九届传智杯全国总决赛 · AI 大模型创新应用挑战赛（Web / AI for Science 方向）
> 参赛选手：孙梓涵（天津商务职业学院 · 软件技术）　｜　指导教师：陶慧芳　｜　参赛编号：2123763（C 组）

- **作品名称**：PaperLoom · 科研文献证据引擎（科研文献智能体）
- **在线演示**：https://paper-loom-production.up.railway.app （免登录；免费实例空闲会休眠，首次打开等数秒唤醒）
- **代码仓库（Gitee）**：https://gitee.com/S-817/paper-loom
- **代码镜像（GitHub）**：https://github.com/Soleil817/paper-loom

---

## 一、项目详情及使用方式

### 1.1 项目是什么

PaperLoom 是面向 AI for Science（AI4S）的科研文献证据引擎，一套前后端解耦的全栈 Web 应用（Next.js 15 + FastAPI）。上传 PDF 后，系统自动完成多模态版面解析、语义分块、混合检索、Agent 任务规划与工具调用，输出**每条结论都能点回原文页码与版面坐标（bbox）**的可溯源回答；检索不到证据时明确拒答。围绕科研工作流，还提供引用图谱、版本语义去重、Future Work 聚类、双语对照联动阅读、结构化综述、学术写作与 CSV→TikZ / Mermaid 绘图源码生成。

### 1.2 使用方式（在线演示，约 5 分钟体验路径）

1. 打开在线演示地址，首页顶部显示模型与索引状态：`LIVE · deepseek-chat · emb hash`，统计为 **7 篇 / 599 页 / 156 条参考文献**；
2. 点击《Attention Is All You Need》进入三栏阅读工作台：左栏八大面板（大纲 / 图谱 / 引文 / 笔记 / 术语 / 去重 / 展望 / 写作），中栏 PDF 页面 + bbox 高亮层，右栏 Copilot；
3. 在中栏点击正文、公式、表格或图，弹出 **1200 DPI 原文浮窗**（点哪截哪、公式大括号完整、图表整块带图注、可拖拽缩放）；
4. 右栏 Copilot 选择 `AGENT` 模式提问，例如「这篇论文在 WMT 2014 英德任务上的 BLEU 是多少？」→ 可见任务规划轨迹、工具调用步骤、SSE 流式回答、`[S#]` 引用与 Guardrails 引用覆盖率；点击引用可跳回原文并高亮定位；
5. 再问一个超纲问题（如「这篇论文的工业落地客户是谁？」）→ 系统明确拒答，不编造；
6. 返回首页：多选论文 → 构建全屏引用图谱（76 节点 / 183 边）；打开「CSV → TikZ / Mermaid 科研绘图转换」弹窗；或查看去重（2 组版本聚类）、展望（Future Work 聚类）等面板。

> 本地运行：`git clone https://gitee.com/S-817/paper-loom.git`，后端 `pip install -r requirements.txt` 后 `uvicorn app.main:app --port 8000`，前端 `npm install && npm run dev`（详见 README 第 4 节）；也支持 `docker compose up --build` 一键部署。未配置 `LLM_API_KEY` 时自动进入离线抽取模式，全链路仍可演示。

### 1.3 预置测试数据（官方用例）

| 用例 | 覆盖能力 |
|---|---|
| `1706.03762v1.pdf` / `v7.pdf` / `v1_img.pdf` | 15 页双栏论文、公式、表格与引用锚点；v1/v7 语义去重与差异摘要；扫描件 OCR（第 2 页 16 块 / 4141 字符） |
| `mutation_guided_tp_v1.pdf` / `v7.pdf` / `v1_img.pdf` | 短篇双栏论文、扫描版、v1/v7 版本对比（3 版本归并） |
| `long_rlbook.pdf` | 548 页长篇书籍：按需分页加载，1,139 个语义块参与检索 |

---

## 二、项目亮点

1. **证据级溯源（不是文档级引用）**：每条论断带 `[S#]`，点击回跳原文页码并高亮 bbox；原文浮窗 1200 DPI 裁剪，公式 bbox 左右外扩 18 pt 保证大括号完整，矢量图聚类整块裁剪并合并图注，拆散子图自动接回。
2. **证据充分性自检 + 定向补充检索**：回答前检查证据是否覆盖问题要点，不足时先定向补检索再作答；**补检不降低拒答门限**，无证据明确拒答。
3. **三重抗幻觉 Guardrails**：Prompt 硬约束 + 后置引用校验（剔除未知引用、计算引用覆盖率）+ 逐句证据核验（支持 / 待核 / 无据 / 冲突，可回跳原文）。
4. **规划驱动的 Function Calling Agent**：任务规划（LLM + 规则降级）→ 8 个工具（混合检索、标题树、读页、引用图谱、Future Work、版本对比、表格转图、段落翻译）→ SSE 事件流（`plan → step → sources → token → final`）全程可视化。
5. **科研知识挖掘**：局域引用图谱三指标（带权 PageRank / 介数中心性 / 共被引）+ 节点角色 + 图谱洞察；标题归一化 + 摘要向量相似度的版本语义去重与差异摘要；Future Work 抽取聚类去重。
6. **确定性科研绘图**：CSV / TSV → Mermaid `xychart-beta` / TikZ `pgfplots` 源码，文本表 → 流程图 / LaTeX 表格，全程不依赖大模型。
7. **默认可用、按需升级的工程取舍**：自带离线哈希向量 + numpy 混合检索 + 自研 PageRank，零外部向量库 / 零 Agent 框架重依赖；无密钥离线抽取模式，有密钥走 DeepSeek `deepseek-chat`；Docker 单容器一键部署并已上线 Railway。

---

## 三、AI 测试技术落地使用情况概述

本项目把「AI 输出不可信」作为工程前提，建立了「自动化测试 + 官方用例验收 + Agent 在线评测 + 线上部署验收」四层可复现的评测体系：

| 测试 / 评测层 | 工具与脚本 | 结果 |
|---|---|---|
| 后端单元与接口测试 | `pytest tests -v`（解析 / 检索 / Guardrails / 图谱 / 可视化 / 翻译 / API / SSE 共 8 个文件） | **54 / 54 通过** |
| 离线端到端冒烟 | `backend/scripts/smoke.py`（不联网、不耗额度） | 通过 |
| 官方测试用例验收 | `backend/scripts/verify_official_cases.py`（对线上 7 篇实例复跑，自动生成 `eval/official_cases.md`） | **6 / 6 通过**：v1/v7 + 扫描版版本去重、扫描件 OCR、548 页长书、76 节点 / 183 边图谱、CSV → Mermaid/TikZ |
| Agent 在线评测（live） | `backend/scripts/evaluate.py`，10 条用例：数值、预算比例、对比、方法细节、多要点、表格转 TikZ、版本差异、Future Work、图谱、超纲拒答 | **10 / 10 通过**；平均引用覆盖率 **0.87**；工具调用成功率 **100%**；无证据拒答准确率 **100%**；平均端到端 **6.1 s**（`deepseek-chat`） |
| 前端与构建门禁 | `npx tsc --noEmit`、`npm run build` | 零类型错误、构建成功 |
| 线上部署验收 | Railway 公网实例：`/api/health`、`/api/papers`、`/api/graph`、`/api/dedup`、`/api/future-work`、`/api/visualize/csv`、SSE 问答、浏览器实测 | 全部 200；`llm_mode: live`；7 篇 / 599 页 / 156 条参考文献 / 1,302 语音块；问答引用覆盖率 1.0 |

**AI 测试落地的关键做法**：① 所有评测脚本自动检测是否配置 `LLM_API_KEY`，离线 / 在线双模式同一套用例；② 逐条记录引用覆盖率、工具成功 / 报错次数、耗时与拒答判定（`eval/agent_eval_live.md` / `.json`）；③ 超纲问题专门设用例验证「拒答」而非「硬答」；④ 鲁棒性边界覆盖扫描件、500+ 页长文档、重复导入幂等、无密钥降级、非法输入提示。

---

## 四、项目中涉及的关键技术

- **前端**：Next.js 15（App Router，standalone 输出）、React、TypeScript、Tailwind CSS、ECharts（力导向引用图谱）、Mermaid、KaTeX；三栏可折叠阅读工作台、bbox 高亮层、1200 DPI 原文浮窗（拖拽 / 缩放 / 5× 放大 / 切整页）。
- **后端**：FastAPI 异步接口、SSE 流式输出、Pydantic Settings 环境变量配置、httpx；9 个路由模块（papers / chat / insights / export / online / writing / review / notes / terminology）。
- **文档解析**：PyMuPDF 版面分析（双栏阅读顺序还原、标题树 heading_path、公式检测与误判过滤、表格结构化、图注 / 参考文献抽取、矢量图区域聚类 `find_drawing_regions`）+ Tesseract OCR（扫描件文本层，缺语言包显式告警）+ 语义分块（700 字符 / 120 重叠，带页码与 bbox 锚点）。
- **检索与 RAG**：Dense 向量（`BAAI/bge-m3` API 或 512 维离线哈希向量，`auto` 自动降级）+ BM25（中英混合分词：词 + 汉字二元组）→ RRF 融合（k=60）→ 轻量重排；证据支撑度门限 0.5 判定拒答。
- **Agent 与大模型**：DeepSeek `deepseek-chat`（OpenAI 兼容协议，温度 0.2）；自研 Agent Runtime（LLM 任务规划 + 规则规划降级、8 个 Function Calling 工具及 JSON Schema、证据充分性自检 `_evidence_self_check` 与定向补充检索、SSE 事件流 `plan / step / sources / token / final`）。
- **抗幻觉 Guardrails**：提示词硬约束（仅依据 `[S#]` 作答、无证据拒答）+ 后置引用校验（剔除未知引用、计算引用覆盖率、告警）+ 逐句核验 `/api/verify`（论断拆分 → 证据匹配 → 支持 / 待核 / 无据 / 冲突）。
- **领域算法**：带权 PageRank（numpy 幂迭代）、介数中心性、共被引、节点角色识别与图谱洞察；版本语义去重（标题归一化 + 摘要向量相似度 + 结构差异摘要）；Future Work 抽取聚类；CSV → Mermaid / TikZ / LaTeX 表格确定性转换；段落级双语翻译与落盘缓存；结构化综述（检索证据 → 归纳大纲 → 逐节撰写带 `[S#]`）。
- **工程与部署**：Docker 多阶段构建单容器（Node 20 构建前端 standalone + Python 3.12 运行后端 8000 与前端 3000，Next.js `rewrites` 同源代理 `/api`）；Railway 公网部署；敏感配置全部环境变量注入，仓库仅保留 `.env.example`。

---

## 五、项目相关图片

![图 1 科研文献工作台（首页）](https://gitee.com/S-817/paper-loom/raw/master/deliverables/intro/fig1_workspace.png)

*图 1　科研文献工作台：文献入库、arXiv 在线检索、论文卡片与官方测试用例预置。*

![图 2 三栏阅读工作台](https://gitee.com/S-817/paper-loom/raw/master/deliverables/intro/fig2_reader.png)

*图 2　三栏阅读工作台：左栏八大科研面板、中栏 PDF 页面 + bbox 高亮层、右栏 Copilot。*

![图 3 原文浮窗与精准裁剪](https://gitee.com/S-817/paper-loom/raw/master/deliverables/intro/fig2_reader.png)

*图 3　原文浮窗：1200 DPI 点哪截哪、公式大括号完整裁剪、图表整块裁剪并合并图注。*

![图 4 规划驱动的 Function Calling Agent](https://gitee.com/S-817/paper-loom/raw/master/deliverables/intro/fig3_agent.png)

*图 4　Copilot Agent：任务规划 → 8 个 Function Calling 工具 → SSE 流式引用回答。*

![图 5 证据充分性自检与定向补充检索](https://gitee.com/S-817/paper-loom/raw/master/deliverables/intro/fig4_selfcheck.png)

*图 5　证据充分性自检：先补检、再回答，拒答门限不降低。*

![图 6 引用图谱与基石文献挖掘](https://gitee.com/S-817/paper-loom/raw/master/deliverables/intro/fig5_graph.png)

*图 6　全屏子集引用图谱：带权 PageRank / 介数中心性 / 共被引与图谱洞察。*

![图 7 Guardrails 抗幻觉：引用校验、逐句核验与无证据拒答](https://gitee.com/S-817/paper-loom/raw/master/deliverables/intro/fig6_guardrails.png)

*图 7　Guardrails：引用覆盖率、幻觉引用剔除、逐句核验与无证据拒答。*

![图 8 CSV → TikZ / Mermaid 科研绘图转换](https://gitee.com/S-817/paper-loom/raw/master/deliverables/intro/fig7_csv.png)

*图 8　CSV / TSV 确定性转 Mermaid xychart-beta / TikZ pgfplots / LaTeX 表格。*

---

## 六、之前是否发表过或获奖

本作品为本次大赛首次提交，**此前未发表、未获奖**，也未参加其他赛事。

## 七、是否在其他项目基础上优化

**否。** PaperLoom 为从零独立设计、独立开发的原创作品；仅在功能实现中使用了公开开源组件（Next.js、FastAPI、PyMuPDF、Tesseract、ECharts、Mermaid、KaTeX 等）与赛题提供的公开测试论文 PDF，不包含对任何既有项目的二次封装或改造。

---

## 附：提交材料索引

| 材料 | 位置 |
|---|---|
| 作品演示文稿（22 页） | 提交包 `01_作品演示文稿_PaperLoom.pdf / .pptx` |
| 技术文档（22 页，≤30 页） | 提交包 `02_技术文档_PaperLoom.pdf` |
| 演示视频（6 分 52 秒，1080p，H.264 + AAC） | B 站等公开视频平台链接（见提交表单） |
| 官方用例验收记录 / Agent 评测报告 | 提交包 `04_官方用例验收记录.md`、`05_Agent评测报告_live.md` |
| 完整源码与 README | Gitee 仓库 https://gitee.com/S-817/paper-loom ｜ 网盘完整作品文件 |
