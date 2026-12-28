# PaperLoom · 科研文献证据引擎

> 面向 AI4S 的科研文献智能体：把「读论文」变成「可溯源、可验证、可复用」的证据抽取与知识组织过程。

- 代码仓库（Gitee）：https://gitee.com/S-817/paper-loom
- 代码镜像（GitHub）：https://github.com/Soleil817/paper-loom
- 在线演示地址：https://paper-loom-production.up.railway.app （无需登录；免费实例空闲会休眠，首次打开可能需等待数秒唤醒）
- 演示材料：`deliverables/`（作品演示文稿 PPTX/PDF、技术文档 PDF、演示视频、演示视频文稿）

PaperLoom 是一个前后端解耦的全栈 Web 应用（FastAPI + Next.js）。上传 PDF 后，系统完成
多模态解析 → 混合检索 → Agent 规划 → 带原文锚点的问答，并提供引用图谱、版本去重、
Future Work 提炼、中英对照联动阅读与表格转 Mermaid/TikZ 等科研工作流能力。

**每一条结论都能点回原文页码与版面坐标（bbox），检索不到证据时系统明确拒答。**

---

## 1. 它解决什么问题

科研人员在真实场景中面临的痛点是：文献版本多、结论散落在双栏排版与图表中、
通用大模型的回答无法核对出处。PaperLoom 的设计目标是把「不可验证的生成」变成
「可验证的证据组织」：

| 科研痛点 | PaperLoom 的解法 |
|---|---|
| 回答看起来对，但不知道出自哪一页哪一段 | Source Tracing：chunk → 页码 → bbox，点击来源卡片直接高亮原文 |
| 模型编造引用、编造数字 | 双重防线：Prompt 硬约束 + 后置引用校验（无法溯源的 `[S#]` 自动剔除） |
| 整段回答可信，但个别句子可能跑偏 | 逐句证据核验：把回答拆成论断，逐条标注「支持 / 待核 / 无据 / 冲突」并可一键跳回原文 |
| 同一篇论文 arXiv v1/v7 混在一起 | 标题归一化 + 摘要向量相似度的语义去重，输出结构差异摘要 |
| 20 篇论文读不完，不知道先读哪篇 | 引用图谱 + PageRank/共被引，自动标记「基石文献」「边缘交叉」 |
| 各篇论文的 Future Work 重复且散乱 | 抽取 + 向量聚类去重，按研究主题聚合成可执行方向 |
| 双栏 PDF、公式、表格、扫描件难处理 | PyMuPDF 版面分析 + 表格结构化 + 扫描件识别告警 + 图表转 TikZ/Mermaid |
| 中文提问、英文原文的术语断层 | 中英混合分词（词 + 汉字二元组）+ 混合检索（Dense + BM25 + RRF） |

---

## 2. 系统架构

```mermaid
flowchart LR
    subgraph FE[前端 Next.js 14 · App Router · TypeScript]
        A1[工作台/上传] --> A2[三栏阅读器]
        A2 --> A3[标题树定位]
        A2 --> A4[PDF 页面 + bbox 溯源高亮]
        A2 --> A5[Copilot 流式对话]
        A2 --> A6[双语对照联动滚动]
        A2 --> A7[引用图谱 ECharts]
    end

    subgraph BE[后端 FastAPI · Python]
        B1[解析层 parser<br/>双栏/标题树/公式/表格/扫描件]
        B2[分块层 chunker<br/>heading_path + bbox 锚点]
        B3[检索层 library<br/>Dense + BM25 → RRF → 重排]
        B4[Agent 层<br/>Task Planning → 工具执行 → 流式回答]
        B5[洞察层 graph/visualize<br/>PageRank · 去重 · Future Work · TikZ]
        B6[防护层 guardrails<br/>引用校验 · 覆盖率 · 拒答]
        B1 --> B2 --> B3 --> B4
        B5 --> B4
        B4 --> B6
    end

    A5 -- SSE 事件流 --> B4
    A4 -- 页面 PNG / blocks --> B1
    A7 -- JSON --> B5
```

**一次问答的完整链路**：`plan`（规划步骤）→ `step`（工具执行状态）→ `sources`（溯源片段）
→ `token`（Token 级流式正文）→ `final`（Guardrails 校验结果 + 产物）。前端据此把
Agent 的思考过程可视化，而不是只给一个黑盒答案。

### Agent 工具（Function Calling 注册表）

| 工具 | 作用 |
|---|---|
| `search_literature` | 混合检索，返回带页码/bbox 的原文片段 |
| `paper_outline` | 读取标题树，建立章节级定位 |
| `read_page` | 读取指定页原文 |
| `citation_graph` | 构建引用图谱，计算 PageRank / 共被引 |
| `future_work` | 抽取并聚类 Future Work / 局限性 |
| `compare_versions` | 同源版本识别与差异摘要 |
| `table_to_diagram` | 表格转 Mermaid / TikZ |
| `translate_range` | 段落级中英对照翻译 |

---

## 3. 目录结构

```text
paperloom/
├─ backend/
│  ├─ app/
│  │  ├─ main.py                # FastAPI 入口、CORS、健康检查
│  │  ├─ config.py              # 全部配置（环境变量注入，无硬编码密钥）
│  │  ├─ schemas.py             # 前后端共享数据模型
│  │  ├─ api/                   # papers / chat(SSE) / insights / export
│  │  ├─ core/
│  │  │  ├─ parser.py           # 双栏、标题树、公式、表格、扫描件、引用锚点
│  │  │  ├─ chunker.py          # 语义分块 + heading_path + bbox
│  │  │  ├─ embeddings.py       # API 向量 / 离线哈希向量自动降级
│  │  │  ├─ library.py          # 论文库 + 混合检索 + RRF + 重排
│  │  │  ├─ rag.py              # 抗幻觉问答（live / 离线抽取双模式）
│  │  │  ├─ graph.py            # PageRank 图谱、版本去重、Future Work
│  │  │  ├─ visualize.py        # 表格 → Mermaid / TikZ
│  │  │  ├─ translate.py        # 段落级双语对齐 + 缓存
│  │  │  ├─ guardrails.py       # 引用校验与覆盖率
│  │  │  └─ agent/              # planner / tools / runtime
│  │  └─ utils/text.py          # 中英混合分词、BM25、句子切分
│  ├─ scripts/
│  │  ├─ make_sample_pdfs.py    # 生成赛题风格测试用例（双栏/表格/扫描件/版本）
│  │  └─ smoke.py               # 离线冒烟：解析→检索→Agent→图谱→图表
│  ├─ tests/                    # pytest：解析/检索/Guardrails/图谱/可视化/API 共 54 例
│  ├─ requirements.txt
│  ├─ Dockerfile
│  └─ .env.example
├─ frontend/                    # Next.js 14 + TypeScript + Tailwind + ECharts
├─ pdf/                         # 测试用例目录（可放官方 pdf/ 用例）
├─ docker-compose.yml
└─ README.md
```

---

## 4. 快速开始

### 4.1 本地运行（Windows / macOS / Linux）

**后端**

```bash
cd backend
python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env          # 填入 LLM_API_KEY（可留空，进入离线模式）
python scripts/make_sample_pdfs.py   # 可选：生成测试用例 PDF
uvicorn app.main:app --reload --port 8000
```

打开 http://localhost:8000/docs 查看接口文档。

**前端**

```bash
cd frontend
npm install
cp .env.example .env.local     # NEXT_PUBLIC_API_BASE=http://localhost:8000
npm run dev                    # http://localhost:3000
```

### 4.2 Docker（一键部署，环境可复现）

```bash
cp backend/.env.example backend/.env   # 填 LLM_API_KEY
docker compose up --build
# 前端 http://localhost:3000 ；后端 http://localhost:8000/docs
```

### 4.3 首次使用

1. 打开首页，点击「导入 pdf/ 目录测试用例」（或直接上传 PDF）；
2. 进入阅读器：左侧大纲定位、中间 PDF 页面、右侧 Copilot；
3. 提问示例：
   - `哪篇论文在 Defects4J 上报告了 mutation score？给出页码。`
   - `对比这两篇论文的数据集、指标与结论，列成表格。`
   - `这篇论文的工业落地客户是谁？`（预期：明确拒答，不编造）
   - `把论文里的表格转成 TikZ。`
   - `这两篇是不是同一篇论文的不同版本？差异在哪？`
   - `提炼这几篇论文的 Future Work 并去重。`

---

## 5. 环境变量

| 变量 | 说明 | 默认 |
|---|---|---|
| `LLM_BASE_URL` | OpenAI 兼容接口地址（DeepSeek/Qwen/OpenAI/vLLM） | `https://api.deepseek.com/v1` |
| `LLM_API_KEY` | 大模型密钥；**留空则进入离线抽取模式**，全链路仍可运行 | 空 |
| `LLM_MODEL` | 模型名 | `deepseek-chat` |
| `EMBEDDING_MODE` | `auto` / `api` / `hash`；`auto` 无密钥时自动降级为离线哈希向量 | `auto` |
| `EMBEDDING_MODEL` | 向量模型（如 `BAAI/bge-m3`） | `BAAI/bge-m3` |
| `TOP_K_FINAL` / `RRF_K` | 最终召回条数 / RRF 融合常数 | `8` / `60` |
| `DATA_DIR` / `PDF_DIR` | 论文库与测试用例目录 | `data` / `../pdf` |
| `CORS_ORIGINS` | 允许的前端来源，逗号分隔 | `http://localhost:3000` |

**零密钥可运行**：未配置 `LLM_API_KEY` 时，系统使用「检索原文抽取式回答」，
仍然保留完整的引用标注、溯源跳转与图谱能力，便于在评审环境无网络/无额度时演示。

---

## 6. 测试与自检

```bash
cd backend
python -m pytest tests -v          # 54 个用例：解析/检索/Guardrails/图谱/可视化/API/SSE
python scripts/smoke.py            # 端到端离线冒烟（不联网、不花额度）
python scripts/evaluate.py         # Agent 评测：10 条用例，输出 eval/agent_eval_<mode>.md
python scripts/verify_official_cases.py  # 国赛官方测试用例验收，输出 eval/official_cases.md
```

`evaluate.py` 自动检测是否配置 `LLM_API_KEY`：离线模式验证全链路可用性与拒答行为，
配置密钥后在同一组用例上复跑真实模型。最近一次 live 复跑结果（2026-12-26，`deepseek-chat`）：
**10/10 通过、平均引用覆盖率 0.87、工具调用成功率 100%、无证据拒答准确率 100%、平均耗时 6.1s**。
`verify_official_cases.py` 覆盖官方用例：版本去重（v1/v7 + 扫描版归并）、扫描件 OCR 解析、
500+ 页长篇书籍加载、20+ 节点引用图谱、CSV → Mermaid/TikZ，当前 6/6 通过。

覆盖点：双栏阅读顺序还原、标题树层级与顺序、公式不被误判为标题、参考文献切分、
表格抽取与归属章节、扫描件识别告警、chunk 溯源锚点、BM25/混合检索排序、
未知引用剔除、引用覆盖率、PageRank 归一、v1/v7 语义去重、Future Work 提炼、
表格/CSV 直接转 Mermaid/TikZ、证据充分性自检与定向补充检索、SSE 事件顺序与最终载荷。

### 测试用例（pdf/ 目录）

官方预置用例已入库并可通过首页「导入 pdf/ 目录测试用例」批量重新入库：

| 文件 | 覆盖能力 |
|---|---|
| `1706.03762v1.pdf` / `1706.03762v7.pdf` | 15 页双栏论文、公式、表格与引用锚点；v1/v7 语义去重与差异摘要 |
| `1706.03762v1_img.pdf` | 纯图像扫描版 → OCR 解析（第 2 页 16 个文本块、4141 字符） |
| `long_rlbook.pdf` | 548 页长篇书籍 → 分页加载与检索（第 103 页 23 个文本块） |
| `mutation_guided_tp_v1/v7/v1_img.pdf` | 短篇双栏论文、扫描版与 v1/v7 版本对比测试 |

`python scripts/make_sample_pdfs.py` 也可生成赛题风格样例 PDF 用于离线自测。

---

## 7. 关键设计取舍

1. **为什么不用现成向量库？** 评审环境要求「一键可跑」。离线哈希向量 + numpy 余弦 +
   BM25 的混合检索零外部依赖，同时保留 `EMBEDDING_MODE=api` 切换 BGE-M3 的能力，
   属于「默认可用、按需升级」，而不是「先装 Milvus 再演示」。
2. **为什么 PageRank 自己实现？** `networkx.pagerank` 依赖 scipy；用 30 行 numpy 幂迭代
   实现带权 PageRank，保证镜像体积与部署可复现。
3. **为什么页面渲染用后端出图？** 服务端 PyMuPDF 渲染 150dpi PNG 并叠加 bbox 高亮层，
   跨设备一致、无字体缺失问题；前端不承担 PDF 解析负担，长文档翻页也不掉帧。
4. **为什么有「离线抽取模式」？** 抗幻觉的最佳形态是「不生成、只组织证据」。
   没有密钥时系统直接回放原文并保留 `[S#]`，这比一个大模型自由发挥更安全。

---

## 8. 与赛题要求对照

| 赛题要求 | 实现位置 |
|---|---|
| Agent / 工作流编排 | `core/agent/planner.py`（LLM 规划 + 规则降级）、`runtime.py`（事件流） |
| 抗幻觉 RAG 与源头溯源 | `core/library.py`（RRF 重排）、`guardrails.py`（引用校验）、`Source.bbox` |
| 多模态与细粒度解析 | `core/parser.py`（双栏/标题树/公式/表格/图注/参考文献/扫描件） |
| Function Calling 与工具集成 | `core/agent/tools.py`（8 个工具 + JSON Schema） |
| Prompt 与 Guardrails | `core/prompts.py`、`core/guardrails.py` |
| 引用图谱算法创新 | `core/graph.py`（PageRank、共被引、角色识别） |
| 语义去重与版本差异 | `core/graph.py::deduplicate` |
| 中英双向联动阅读 | `core/translate.py` + 前端双栏滚动联动 |
| 表格/图表转 TikZ/Mermaid | `core/visualize.py` + `POST /api/visualize/csv` + 首页「科研绘图转换」弹窗（支持 CSV/TSV 上传、预览、复制、下载） |
| 证据充分性自检与重规划 | `core/agent/runtime.py::_evidence_self_check`（显式覆盖不足时定向补充检索，不降低拒答门限，步骤流可见） |
| 矢量图整块裁剪 | 后端 `parser.py::find_drawing_regions` + 前端 `PdfViewer.tsx::detectAutoFigures`（图注合并、子图聚类） |

---

## 9. 已知限制

- 扫描件依赖系统 OCR（PyMuPDF + Tesseract）；未安装时系统明确告警而非静默给出空答案；
- 引用图谱基于论文 References 列表构建（局域网），不做跨库全量引文网络；
- 离线哈希向量的语义能力弱于 BGE-M3，建议演示时配置 `EMBEDDING_MODE=api`；
- PDF 页面以图像方式渲染，暂未提供文本层选区复制。

---

## 10. 团队信息

| 角色 | 姓名 | 单位 / 专业 | 职责 |
|---|---|---|---|
| 参赛选手 / 全栈开发 | 孙梓涵 | 天津商务职业学院 · 软件技术 | 架构设计、版面解析与混合检索、Agent 编排、前端工作台、评测与演示 |
| 指导教师 | 陶慧芳 | 天津商务职业学院 | 选题指导、方案评审与作品打磨 |

- 参赛编号：2123763
- 参赛组别：C 组

> 在线演示：https://paper-loom-production.up.railway.app （评审期间可直接访问，无需登录与账号）
