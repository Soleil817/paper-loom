"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  API_BASE,
  deletePaper,
  dedupPapers,
  describeError,
  importLocal,
  listPapers,
  type PaperMeta,
} from "@/lib/api";
import AppHeader from "./AppHeader";
import PaperCard, { type DedupBadge } from "./PaperCard";
import UploadDropzone from "./UploadDropzone";
import OnlineSearchCard from "./OnlineSearchCard";
import CsvVisualizeModal from "./CsvVisualizeModal";
import { Chip, EmptyState, ErrorNotice, SectionLabel, StatusDot } from "./ui";

/** 工作台：左侧入库，右侧资料库目录。 */
export default function WorkspaceView() {
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [healthToken, setHealthToken] = useState(0);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [dedupMap, setDedupMap] = useState<Map<string, DedupBadge>>(new Map());
  const [csvOpen, setCsvOpen] = useState(false);
  const router = useRouter();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listPapers();
      setPapers(data);
      setError(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const exitSelect = useCallback(() => {
    setSelectMode(false);
    setSelected([]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const pages = papers.reduce((sum, item) => sum + item.page_count, 0);
    const chunks = papers.reduce((sum, item) => sum + item.chunk_count, 0);
    const refs = papers.reduce((sum, item) => sum + item.reference_count, 0);
    const scanned = papers.filter((item) => item.scanned).length;
    return { pages, chunks, refs, scanned };
  }, [papers]);

  // 全库去重：为同组论文打上同色标记，列表里一眼看出版本同源关系（失败不阻塞展示）
  useEffect(() => {
    if (papers.length < 2) {
      setDedupMap(new Map());
      return;
    }
    let alive = true;
    dedupPapers(papers.map((item) => item.paper_id))
      .then((result) => {
        if (!alive) return;
        const map = new Map<string, DedupBadge>();
        result.groups.forEach((group, groupIndex) => {
          map.set(group.canonical.paper_id, { index: groupIndex, canonical: true });
          group.duplicates.forEach((dup) =>
            map.set(dup.paper_id, { index: groupIndex, canonical: false })
          );
        });
        setDedupMap(map);
      })
      .catch(() => {
        /* 去重失败不阻塞论文列表展示 */
      });
    return () => {
      alive = false;
    };
  }, [papers]);

  const handleUploaded = useCallback((paper: PaperMeta) => {
    setPapers((prev) => {
      const exists = prev.some((item) => item.paper_id === paper.paper_id);
      return exists ? prev.map((item) => (item.paper_id === paper.paper_id ? paper : item)) : [paper, ...prev];
    });
    setNotice(`已解析入库：《${paper.title || paper.paper_id}》`);
    setHealthToken((value) => value + 1);
  }, []);

  const handleImportLocal = useCallback(async () => {
    setImporting(true);
    setNotice(null);
    try {
      const data = await importLocal();
      setPapers(data);
      setError(null);
      setNotice(`已导入 pdf/ 目录测试用例：${data.length} 篇`);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setImporting(false);
      setHealthToken((value) => value + 1);
    }
  }, []);

  const handleDelete = useCallback(
    async (paperId: string) => {
      setDeleting(paperId);
      try {
        await deletePaper(paperId);
        setPapers((prev) => prev.filter((item) => item.paper_id !== paperId));
        setNotice("已从资料库移除该论文。");
        setHealthToken((value) => value + 1);
      } catch (err) {
        setError(describeError(err));
      } finally {
        setDeleting(null);
      }
    },
    []
  );

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-paper">
      <AppHeader refreshToken={healthToken} />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1180px] px-6">
          {/* ------------------------------------------------- 刊头：定位与规模 */}
          <header className="flex flex-col gap-6 border-b border-rule pb-7 pt-9 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-[54ch]">
              <div className="flex items-center gap-2">
                <LoomMark />
                <p className="label-caps">PaperLoom · 科研文献工作台</p>
              </div>
              <h1 className="mt-3 font-serif text-[26px] leading-[1.4] tracking-[-0.02em] text-ink">
                把论文变成可检索、可追溯、可复核的证据
              </h1>
              <p className="mt-2.5 text-[12.5px] leading-[1.8] text-ink-muted">
                版面级解析 PDF，混合检索后逐句标注{" "}
                <span className="font-mono text-[11.5px] text-accent">[S#]</span>{" "}
                出处；点击引用即可回到原文页码与坐标，没有证据的问题直接拒答。
              </p>
            </div>

            <div className="flex shrink-0 items-end gap-8 lg:pb-1">
              <Metric label="论文" value={papers.length} unit="篇" />
              <span className="mb-1 h-8 w-px bg-rule" aria-hidden="true" />
              <Metric label="总页数" value={stats.pages} unit="页" />
              <span className="mb-1 h-8 w-px bg-rule" aria-hidden="true" />
              <Metric label="参考文献" value={stats.refs} unit="条" />
            </div>
          </header>

          <div className="grid grid-cols-1 gap-x-12 gap-y-8 py-8 lg:grid-cols-[304px_minmax(0,1fr)]">
            {/* ------------------------------------------------------- 左：入库 */}
            <aside className="space-y-6 lg:sticky lg:top-8 lg:self-start">
              <div className="space-y-3">
                <SectionLabel extra="01">文献入库</SectionLabel>
                <UploadDropzone onUploaded={handleUploaded} />
                <button
                  type="button"
                  className="btn w-full"
                  onClick={() => void handleImportLocal()}
                  disabled={importing}
                >
                  {importing ? "导入中…" : "一键导入 pdf/ 目录示例论文"}
                </button>
                <p className="text-[11px] leading-relaxed text-ink-faint">
                  导入接口为幂等操作：已解析的 PDF 不会重复入库。中英对照、图谱与去重均基于已入库论文实时计算。
                </p>
              </div>

            <div className="space-y-1.5 border-t border-rule pt-4">
              <SectionLabel extra="02">在线检索</SectionLabel>
              <p className="text-[11px] leading-relaxed text-ink-faint">
                arXiv 官方接口检索，预览题录后一键下载全文并入库。
              </p>
              <OnlineSearchCard onImported={handleUploaded} />
            </div>

            <div className="space-y-2 border-t border-rule pt-4">
              <SectionLabel extra="03">科研绘图转换</SectionLabel>
              <button type="button" className="btn w-full" onClick={() => setCsvOpen(true)}>
                CSV → TikZ / Mermaid 图表
              </button>
              <p className="text-[11px] leading-relaxed text-ink-faint">
                粘贴或上传 CSV/TSV 数据，确定性地生成 xychart-beta / pgfplots
                柱状图或 LaTeX 表格源码，可一键复制与下载。
              </p>
            </div>

            <div className="space-y-1.5 border-t border-rule pt-4 text-[11px] leading-relaxed text-ink-faint">
              <p className="label-caps pb-1">能力范围</p>
              <p>· 多模态版面解析：双栏重建、公式/表格/图注识别、扫描件 OCR</p>
              <p>· 混合检索：Dense + BM25 + RRF 融合，回答逐句溯源到页码与 bbox</p>
              <p>· 引用图谱：PageRank 基石文献、共被引交叉点、介数桥接文献</p>
              <p>· 版本去重、Future Work 聚类与表格/CSV 转 TikZ、Mermaid</p>
            </div>
          </aside>

          {/* ------------------------------------------------------- 右：论文库 */}
          <section className="min-w-0">
            <div className="flex items-baseline justify-between gap-4 border-b border-rule pb-3">
              <div className="flex items-baseline gap-3">
                <h2 className="font-serif text-[19px] leading-none text-ink">论文库</h2>
                <span className="font-mono text-[10.5px] text-ink-faint">
                  {papers.length} 篇 · 点击进入阅读工作台
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn btn-quiet" onClick={() => void load()} disabled={loading}>
                  刷新
                </button>
                <button
                  type="button"
                  className={selectMode ? "btn btn-primary" : "btn btn-quiet"}
                  onClick={() => (selectMode ? exitSelect() : setSelectMode(true))}
                >
                  {selectMode ? `退出多选${selected.length ? `（${selected.length}）` : ""}` : "多选"}
                </button>
              </div>
            </div>

            {selectMode ? (
              <div className="sticky top-0 z-10 mt-2 flex flex-wrap items-center gap-2 rounded border border-rule bg-raised px-2.5 py-1.5 shadow-sm">
                <span className="label-caps">已选 {selected.length} 篇</span>
                <div className="flex-1" />
                <button
                  type="button"
                  className="btn btn-quiet text-[11px]"
                  onClick={() => setSelected(papers.map((p) => p.paper_id))}
                >
                  全选
                </button>
                <button
                  type="button"
                  className="btn btn-quiet text-[11px]"
                  onClick={() => setSelected([])}
                  disabled={selected.length === 0}
                >
                  清空
                </button>
                <button
                  type="button"
                  className="btn btn-quiet text-[11px]"
                  disabled={selected.length < 2}
                  onClick={() => router.push(`/graph?paper_ids=${selected.join(",")}`)}
                  title={selected.length < 2 ? "至少选择 2 篇论文" : "为选中论文构建关系图谱"}
                >
                  构建图谱
                </button>
                <button
                  type="button"
                  className="btn btn-primary text-[11px]"
                  disabled={selected.length < 2}
                  onClick={() => router.push(`/review?paper_ids=${selected.join(",")}`)}
                  title={selected.length < 2 ? "至少选择 2 篇论文" : "基于选中论文生成综述"}
                >
                  生成综述
                </button>
              </div>
            ) : null}

            {notice ? (
              <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-ok">
                <StatusDot tone="ok" />
                {notice}
              </p>
            ) : null}

            {error ? (
              <div className="mt-3">
                <ErrorNotice message={error} onRetry={() => void load()} />
              </div>
            ) : null}

            <div className="mt-3">
              {loading && papers.length === 0 ? (
                <PaperSkeletonList />
              ) : papers.length === 0 ? (
                <div className="py-6">
                  <EmptyState
                    title="资料库为空"
                    hint="上传一篇 PDF，或一键导入 pdf/ 目录下的赛题测试用例，即可开始解析、检索与溯源问答。"
                    action={
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void handleImportLocal()}
                        disabled={importing}
                      >
                        {importing ? "导入中…" : "导入示例论文"}
                      </button>
                    }
                  />
                </div>
              ) : (
                papers.map((paper, index) => (
                  <PaperCard
                    key={paper.paper_id}
                    paper={paper}
                    index={index}
                    onDelete={(id) => void handleDelete(id)}
                    deleting={deleting === paper.paper_id}
                    selectable={selectMode}
                    selected={selected.includes(paper.paper_id)}
                    onToggleSelect={toggleSelect}
                    dedup={dedupMap.get(paper.paper_id) ?? null}
                  />
                ))
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-rule pt-3">
              <Chip title="浏览器侧直连的后端地址，可通过 NEXT_PUBLIC_API_BASE 覆盖">{`API ${API_BASE}`}</Chip>
              <Chip title="前端为独立部署单元，仅通过 REST + SSE 与后端通信">前后端解耦</Chip>
              <Chip title="Next.js App Router + TypeScript + Tailwind">Next.js 15</Chip>
            </div>
            </section>
          </div>
        </div>
      </div>
      <CsvVisualizeModal open={csvOpen} onClose={() => setCsvOpen(false)} />
    </div>
  );
}

/** 刊头条目：衬线大号数字 + 小型大写标签，承担「资料库规模」的视觉锚点。 */
function Metric({ label, value, unit }: { label: string; value: number; unit?: string }) {
  return (
    <div className="text-right">
      <p className="font-serif text-[26px] leading-none text-ink">
        {value}
        {unit ? <span className="ml-1 font-sans text-[10.5px] text-ink-faint">{unit}</span> : null}
      </p>
      <p className="mt-2 font-mono text-[9.5px] uppercase tracking-[0.16em] text-ink-faint">{label}</p>
    </div>
  );
}

/** 品牌标识：经线（静止）+ 纬线（绘制动画）+ 梭子（上下浮动），呼应「把证据编织起来」。 */
function LoomMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden className="shrink-0">
      <line x1="2" y1="5" x2="18" y2="5" stroke="var(--rule-strong)" strokeWidth="1" />
      <line x1="2" y1="10" x2="18" y2="10" stroke="var(--rule-strong)" strokeWidth="1" />
      <line x1="2" y1="15" x2="18" y2="15" stroke="var(--rule-strong)" strokeWidth="1" />
      <line
        className="loom-thread"
        x1="2"
        y1="10"
        x2="18"
        y2="10"
        stroke="var(--accent)"
        strokeWidth="1.2"
      />
      <circle className="loom-shuttle" cx="10" cy="10" r="1.6" fill="var(--accent-strong)" />
    </svg>
  );
}

/** 论文列表骨架屏：模拟卡片结构，加载时替代纯文字提示。 */
function PaperSkeletonList() {
  return (
    <div className="mt-3">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="grid animate-fade-up grid-cols-[34px_minmax(0,1fr)_auto] items-start gap-3 border-b border-rule px-3 py-[18px]"
          style={{ animationDelay: `${i * 60}ms` }}
        >
          <div className="skeleton h-3 w-4" />
          <div className="flex gap-3">
            <div className="skeleton" style={{ width: 62, height: 82 }} />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="skeleton h-4 w-3/4" />
              <div className="skeleton h-3 w-1/2" />
              <div className="flex gap-3">
                <div className="skeleton h-2.5 w-10" />
                <div className="skeleton h-2.5 w-12" />
                <div className="skeleton h-2.5 w-14" />
              </div>
              <div className="flex gap-1.5 pt-0.5">
                <div className="skeleton h-4 w-10" />
                <div className="skeleton h-4 w-14" />
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
