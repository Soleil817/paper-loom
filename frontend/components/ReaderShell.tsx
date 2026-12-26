"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_BASE, describeError, getPaper, getReferences, listPapers, listTerms, type CitationMention, type OutlineNode, type PaperMeta, type ReferenceEntry, type Term } from "@/lib/api";
import { classNames, truncate } from "@/lib/format";
import AppHeader from "./AppHeader";
import CopilotPanel, { type JumpTarget } from "./copilot/CopilotPanel";
import DedupPanel from "./panels/DedupPanel";
import FutureWorkPanel from "./panels/FutureWorkPanel";
import GraphPanel from "./panels/GraphPanel";
import NotesPanel from "./panels/NotesPanel";
import OutlinePanel from "./panels/OutlinePanel";
import PdfViewer, { type HighlightTarget, type ScrollTarget } from "./pdf/PdfViewer";
import ReferencePanel from "./panels/ReferencePanel";
import TerminologyPanel from "./panels/TerminologyPanel";
import WritingPanel from "./panels/WritingPanel";
import { Chip, ErrorNotice, LoadingBlock, StatusDot } from "./ui";

type TabKey = "outline" | "graph" | "citations" | "notes" | "terms" | "dedup" | "future" | "writing";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "outline", label: "大纲" },
  { key: "graph", label: "图谱" },
  { key: "citations", label: "引文" },
  { key: "notes", label: "笔记" },
  { key: "terms", label: "术语" },
  { key: "dedup", label: "去重" },
  { key: "future", label: "展望" },
  { key: "writing", label: "写作" },
];

type PanelPref = "auto" | "open" | "closed";

/** 窗口有效宽度（CSS px）低于阈值时自动收起对应侧栏，给中栏 PDF 让位 */
const LEFT_AUTO_BREAKPOINT = 1280;
const RIGHT_AUTO_BREAKPOINT = 1024;

/** 阅读工作台：左（结构/洞察）+ 中（PDF 与 bbox）+ 右（Copilot）。 */
export default function ReaderShell({
  paperId,
  initialPage,
}: {
  paperId: string;
  initialPage: number;
}) {
  const router = useRouter();
  const [paper, setPaper] = useState<PaperMeta | null>(null);
  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("outline");
  const [page, setPage] = useState(initialPage >= 1 ? initialPage : 1);
  const [highlight, setHighlight] = useState<HighlightTarget | null>(null);
  const [scrollTarget, setScrollTarget] = useState<ScrollTarget | null>(null);
  const [citations, setCitations] = useState<CitationMention[]>([]);
  const [references, setReferences] = useState<ReferenceEntry[]>([]);
  const [refFocus, setRefFocus] = useState<{ key: string; nonce: number } | null>(null);
  const [backTo, setBackTo] = useState<{ from: string; page: number } | null>(null);
  const [ask, setAsk] = useState<{ question: string; nonce: number } | null>(null);
  const [terms, setTerms] = useState<Term[]>([]);
  const [leftPref, setLeftPref] = useState<PanelPref>("auto");
  const [rightPref, setRightPref] = useState<PanelPref>("auto");
  const [viewportWidth, setViewportWidth] = useState<number | null>(null);
  const highlightTimer = useRef<number | null>(null);
  const scrollKey = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [meta, library] = await Promise.all([getPaper(paperId), listPapers()]);
      setPaper(meta);
      setPapers(library);
      setError(null);
    } catch (err) {
      setPaper(null);
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [paperId]);

  useEffect(() => {
    void load();
  }, [load]);

  // 左右侧栏自适应：窄窗口（含 125% 缩放）自动收起，手动开关后记住选择
  useEffect(() => {
    try {
      const savedLeft = window.localStorage.getItem("paperloom.reader.left");
      const savedRight = window.localStorage.getItem("paperloom.reader.right");
      if (savedLeft === "open" || savedLeft === "closed") setLeftPref(savedLeft);
      if (savedRight === "open" || savedRight === "closed") setRightPref(savedRight);
    } catch {
      // 本地存储不可用时仅按自动规则处理
    }
    const sync = () => setViewportWidth(window.innerWidth);
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);

  const leftOpen =
    leftPref === "auto"
      ? viewportWidth === null || viewportWidth >= LEFT_AUTO_BREAKPOINT
      : leftPref === "open";
  const rightOpen =
    rightPref === "auto"
      ? viewportWidth === null || viewportWidth >= RIGHT_AUTO_BREAKPOINT
      : rightPref === "open";

  const togglePanel = useCallback((side: "left" | "right", open: boolean) => {
    const value: PanelPref = open ? "open" : "closed";
    if (side === "left") setLeftPref(value);
    else setRightPref(value);
    try {
      window.localStorage.setItem(
        side === "left" ? "paperloom.reader.left" : "paperloom.reader.right",
        value
      );
    } catch {
      // 忽略本地存储不可用
    }
  }, []);

  // 图谱跳转过来时：支持 ?tab=graph，并记住来源论文以提供「返回图谱」
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "graph") {
      setTab("graph");
    }
    try {
      const raw = window.sessionStorage.getItem("paperloom.graphBack");
      if (!raw) return;
      const record = JSON.parse(raw) as { to?: string; from?: string; page?: number };
      if (record.to === paperId && record.from) {
        setBackTo({ from: record.from, page: record.page ?? 1 });
      }
    } catch {
      // 历史记录损坏时忽略即可
    }
  }, [paperId]);

  // 正文引用锚点：供阅读器把 [12] 变成可点击入口
  useEffect(() => {
    let alive = true;
    setCitations([]);
    setReferences([]);
    setRefFocus(null);
    getReferences(paperId)
      .then((data) => {
        if (alive) {
          setCitations(data.mentions);
          setReferences(data.references);
        }
      })
      .catch(() => {
        if (alive) {
          setCitations([]);
          setReferences([]);
        }
      });
    return () => {
      alive = false;
    };
  }, [paperId]);

  // 切换到另一篇论文时（同一路由段复用组件），把页码同步到目标页
  useEffect(() => {
    setPage(initialPage >= 1 ? initialPage : 1);
  }, [paperId, initialPage]);

  useEffect(
    () => () => {
      if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    },
    []
  );

  const flashHighlight = useCallback((target: HighlightTarget | null) => {
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    setHighlight(target);
    if (target) {
      highlightTimer.current = window.setTimeout(() => setHighlight(null), 5000);
    }
  }, []);

  // 跨论文带 bbox 跳转：URL ?bbox=x0,y0,x1,y1 → 论文加载后自动定位并脉冲高亮证据
  useEffect(() => {
    if (!paper) return;
    const params = new URLSearchParams(window.location.search);
    const bboxRaw = params.get("bbox");
    if (!bboxRaw) return;
    const bbox = bboxRaw.split(",").map((value) => Number.parseFloat(value));
    if (bbox.length !== 4 || bbox.some((value) => !Number.isFinite(value))) return;
    const targetPage = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
    setPage(targetPage);
    flashHighlight({ page: targetPage, bbox });
    setScrollTarget({ key: ++scrollKey.current, page: targetPage, y: bbox[1] ?? 0 });
  }, [paper, flashHighlight]);

  /** 统一跳转入口：同篇论文就地翻页 + 高亮，跨论文则路由跳转。 */
  const jumpTo = useCallback(
    (target: JumpTarget) => {
      if (target.paperId && target.paperId !== paperId) {
        // 从图谱跳走时记下来源，回来时可以一键回到原论文的图谱
        if (tab === "graph") {
          window.sessionStorage.setItem(
            "paperloom.graphBack",
            JSON.stringify({ to: target.paperId, from: paperId, page, tab })
          );
        }
        const bboxParam = target.bbox ? `&bbox=${target.bbox.join(",")}` : "";
        router.push(`/reader/${target.paperId}?page=${target.page}${bboxParam}`);
        return;
      }
      setPage(target.page);
      if (target.bbox) {
        flashHighlight({ page: target.page, bbox: target.bbox });
        setScrollTarget({ key: ++scrollKey.current, page: target.page, y: target.bbox[1] ?? 0 });
      }
    },
    [flashHighlight, page, paperId, router, tab]
  );

  const jumpToOutline = useCallback((node: OutlineNode) => {
    setPage(node.page);
    setScrollTarget({ key: ++scrollKey.current, page: node.page, y: node.y });
    flashHighlight(null);
  }, [flashHighlight]);

  // 全局术语本：左栏「术语」与「写作」共享同一份后端数据，编辑后互相刷新
  const refreshTerms = useCallback(async () => {
    try {
      setTerms(await listTerms());
    } catch {
      /* 术语加载失败不阻塞阅读 */
    }
  }, []);

  useEffect(() => {
    void refreshTerms();
  }, [refreshTerms]);

  /** 笔记跳转：翻到目标页并滚到页首。 */
  const jumpToNotePage = useCallback(
    (page: number) => {
      setPage(page);
      setScrollTarget({ key: ++scrollKey.current, page, y: 0 });
      flashHighlight(null);
    },
    [flashHighlight]
  );

  /** 正文 [12] → 高亮该标记并记下对应条目；不抢占左侧面板，避免把用户从大纲带走。 */
  const referenceMap = useMemo(() => {
    const map = new Map<string, ReferenceEntry>();
    for (const entry of references) {
      if (!map.has(entry.key)) map.set(entry.key, entry);
    }
    return map;
  }, [references]);

  const lookupReference = useCallback(
    (key: string) => referenceMap.get(key) ?? null,
    [referenceMap]
  );

  const openCitation = useCallback(
    (mention: CitationMention) => {
      setRefFocus({ key: mention.key, nonce: Date.now() });
      flashHighlight({ page: mention.page, bbox: mention.bbox });
    },
    [flashHighlight]
  );

  const libraryIds = papers.map((item) => item.paper_id);
  const scopeIds = libraryIds.length > 0 ? libraryIds : [paperId];
  const pageCount = Math.max(paper?.page_count ?? 1, 1);

  const title = paper?.title || "未识别标题";
  const authors = paper && paper.authors.length > 0 ? paper.authors.join(" · ") : "作者信息未识别";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-paper">
      <AppHeader
        center={
          <div className="flex min-w-0 items-baseline gap-2.5">
            <Link href="/" className="shrink-0 font-mono text-[10px] text-ink-faint hover:text-accent">
              ← 论文库
            </Link>
            {backTo ? (
              <>
                <span className="h-3 w-px bg-rule" aria-hidden="true" />
                <button
                  type="button"
                  className="shrink-0 font-mono text-[10px] text-accent hover:underline"
                  onClick={() => {
                    window.sessionStorage.removeItem("paperloom.graphBack");
                    router.push(`/reader/${backTo.from}?page=${backTo.page}&tab=graph`);
                  }}
                >
                  ← 返回图谱
                </button>
              </>
            ) : null}
            <span className="h-3 w-px bg-rule" aria-hidden="true" />
            <span className="min-w-0 truncate font-serif text-[13px] text-ink" title={title}>
              {title}
            </span>
            {paper ? (
              <span className="shrink-0 font-mono text-[10px] text-ink-faint">
                {paper.year ?? "—"} · {paper.page_count}p
              </span>
            ) : null}
          </div>
        }
      />

      {loading && !paper ? (
        <LoadingBlock label="加载论文与解析结果" />
      ) : !paper ? (
        <div className="mx-auto mt-10 w-full max-w-[560px] px-4">
          <ErrorNotice message={error ?? "论文不存在"} onRetry={() => void load()} />
          <Link href="/" className="mt-3 inline-block font-mono text-[11px] text-accent">
            ← 返回论文库
          </Link>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {/* ------------------------------------------------------ 左栏 */}
          {!leftOpen ? (
            <button
              type="button"
              onClick={() => togglePanel("left", true)}
              title="展开左侧面板（大纲 / 图谱 / 引文）"
              aria-label="展开左侧面板"
              className="flex w-8 shrink-0 flex-col items-center gap-2.5 border-r border-rule bg-paper pt-3 text-ink-faint transition-colors hover:bg-raised hover:text-accent"
            >
              <span aria-hidden="true" className="font-mono text-[11px]">
                ›
              </span>
              <span
                className="font-mono text-[10px] tracking-[0.2em]"
                style={{ writingMode: "vertical-rl" }}
              >
                大纲 · 图谱 · 引文 · 术语
              </span>
            </button>
          ) : null}
          <aside
            className={classNames(
              "flex w-[268px] min-w-[240px] max-w-[280px] shrink-0 flex-col border-r border-rule bg-paper",
              !leftOpen && "hidden"
            )}
          >
            <div className="shrink-0 border-b border-rule px-3 pb-1 pt-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="min-w-0 truncate font-serif text-[13.5px] leading-none text-ink" title={title}>
                  {truncate(title, 34)}
                </h2>
                <div className="flex shrink-0 items-center gap-1">
                  <a
                    href={`${API_BASE}/api/export/${paperId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-quiet px-1.5 py-0 font-mono text-[9.5px]"
                    title="导出结构化 Markdown（摘要 / 大纲 / 参考文献），可直接打印为 PDF 报告"
                  >
                    导出
                  </a>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => togglePanel("left", false)}
                    title="收起左侧面板"
                    aria-label="收起左侧面板"
                  >
                    ‹
                  </button>
                </div>
              </div>
              <p className="mt-1 truncate text-[10.5px] text-ink-faint" title={authors}>
                {truncate(authors, 60)}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <Chip title="页数">{paper.page_count}p</Chip>
                <Chip title="文本分块数">{paper.chunk_count} chunks</Chip>
                <Chip title="参考文献条目数">{paper.reference_count} refs</Chip>
                {paper.two_column ? <Chip>双栏</Chip> : null}
                {paper.scanned ? (
                  <Chip tone="warn">
                    <StatusDot tone="warn" /> 扫描件
                  </Chip>
                ) : null}
                {paper.ocr ? (
                  <Chip tone="ok" title="已通过 OCR 补齐文本层，可检索、可翻译">
                    OCR
                  </Chip>
                ) : null}
              </div>

              <nav className="mt-2 flex items-baseline gap-0.5 border-b border-rule">
                {TABS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={classNames("tab", tab === item.key && "tab-active")}
                  >
                    {item.label}
                  </button>
                ))}
              </nav>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className={tab === "outline" ? "block" : "hidden"}>
                <OutlinePanel outline={paper.outline} currentPage={page} onJump={jumpToOutline} />
              </div>
              <div className={tab === "graph" ? "block" : "hidden"}>
                <GraphPanel
                  paperIds={scopeIds}
                  currentPaperId={paperId}
                  active={tab === "graph"}
                  onAskCopilot={(question) => setAsk({ question, nonce: Date.now() })}
                  onOpenPaper={(id) => {
                    if (id !== paperId) {
                      window.sessionStorage.setItem(
                        "paperloom.graphBack",
                        JSON.stringify({ to: id, from: paperId, page, tab: "graph" })
                      );
                      router.push(`/reader/${id}`);
                    }
                  }}
                />
              </div>
              <div className={tab === "citations" ? "block" : "hidden"}>
                <ReferencePanel
                  paperId={paperId}
                  focus={refFocus}
                  onJump={(target) => jumpTo({ paperId, page: target.page, bbox: target.bbox })}
                />
              </div>
              <div className={tab === "notes" ? "block" : "hidden"}>
                <NotesPanel paperId={paperId} currentPage={page} onJump={jumpToNotePage} />
              </div>
              <div className={tab === "terms" ? "block" : "hidden"}>
                <TerminologyPanel terms={terms} refreshTerms={refreshTerms} />
              </div>
              <div className={tab === "dedup" ? "block" : "hidden"}>
                <DedupPanel paperIds={scopeIds} />
              </div>
              <div className={tab === "future" ? "block" : "hidden"}>
                <FutureWorkPanel
                  paperIds={scopeIds}
                  onJump={(id, targetPage) => jumpTo({ paperId: id, page: targetPage })}
                />
              </div>
              <div className={tab === "writing" ? "block" : "hidden"}>
                <WritingPanel terms={terms} refreshTerms={refreshTerms} />
              </div>
            </div>
          </aside>

          {/* ------------------------------------------------------ 中栏 */}
          <main className="flex min-w-0 flex-1 flex-col">
            <PdfViewer
              paperId={paperId}
              page={page}
              pageCount={pageCount}
              highlight={highlight}
              scrollTarget={scrollTarget}
              citations={citations}
              onOpenCitation={openCitation}
              referenceFor={lookupReference}
              onShowReferencePanel={(key) => {
                setTab("citations");
                setRefFocus({ key, nonce: Date.now() });
              }}
              onPageChange={(next) => {
                setPage(next);
                flashHighlight(null);
              }}
              onClearHighlight={() => flashHighlight(null)}
            />
          </main>

          {/* ------------------------------------------------------ 右栏 */}
          <CopilotPanel
            paperId={paperId}
            papers={papers}
            onJump={jumpTo}
            preset={ask}
            collapsed={!rightOpen}
            onCollapse={() => togglePanel("right", false)}
          />
          {!rightOpen ? (
            <button
              type="button"
              onClick={() => togglePanel("right", true)}
              title="展开 Copilot 面板"
              aria-label="展开 Copilot 面板"
              className="flex w-8 shrink-0 flex-col items-center gap-2.5 border-l border-rule bg-paper pt-3 text-ink-faint transition-colors hover:bg-raised hover:text-accent"
            >
              <span aria-hidden="true" className="font-mono text-[11px]">
                ‹
              </span>
              <span
                className="font-mono text-[10px] tracking-[0.2em]"
                style={{ writingMode: "vertical-rl" }}
              >
                Copilot · 证据问答
              </span>
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
