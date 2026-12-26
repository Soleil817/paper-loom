# 国赛官方测试用例验收记录

- 时间：2026-12-26 10:39:23
- 结果：6/6 通过

| 测试项 | 结果 | 耗时 | 证据摘要 |
|---|---|---|---|
| 版本去重 1706.03762 v1/v7（含扫描版归并） | PASS | 0.04s | 聚类 4 个版本（含扫描 OCR 版=True），差异摘要：作为主版本保留（参考文献数与页数最完整）；结构一致，差异主要来自排版与措辞；参考文献 -4 条；缺失章节：Acknowledgements；新增参考文献：Samy Bengio Ł |
| 版本去重 mutation_guided_tp v1/v7 | PASS | 0.04s | 版本 ['pap_a58741e4c304', 'pap_1500ae4e98cb', 'pap_f41b16a2b06d'] |
| 扫描件 OCR 解析 1706.03762v1_img | PASS | 0.06s | pap_ab600053ce90 第 2 页 16 块 / 4141 字符；片段：computation [29], while also improving model performance in case of th… |
| 500+ 页长篇书籍加载（long_rlbook） | PASS | 0.04s | pap_a7c9f4482896 共 548 页；第 103 页 23 块；章节：第 103 页可读 |
| 引用图谱构建（20+ 节点） | PASS | 0.09s | 11 篇论文生成 232 节点 / 428 边；PageRank 洞察 4 项 |
| CSV → Mermaid / TikZ | PASS | 0.00s | Mermaid `xychart-beta` 127 字符；TikZ `pgfplots` 429 字符 |

> 本记录由 `backend/scripts/verify_official_cases.py` 自动生成，可随技术文档与演示视频一并提交。
