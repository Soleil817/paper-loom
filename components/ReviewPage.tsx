"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  describeError,
  generateReview,
  listPapers,
  type PaperMeta,
  type ReviewResponse,
  type Source,
} from "@/lib/api";
import { linkCitations } from "@/lib/citations";
import { truncate } from "@/lib/format";
import Markdown from "./Markdown";
import { Chip, ErrorNotice, SectionLabel, Spinner } from "./ui";

/** 综述生成页：首页多选论文后进入，输入主题 → 生成带 [S#] 溯源的结构化综述。 */
export default function ReviewPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const paperIds = useMemo(
    () =>
      (searchParams.get("paper_ids") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    [searchParams]
  );

  const [papers, setPapers] = useState<PaperMeta[]>([]);
  const [topic, setTopic] = useState("");
  const [result, setResult] = useState<ReviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void listPapers()
      .then(setPapers)
      .catch(() => undefined);
  }, []);

  const selectedPapers = useMemo(
    () => papers.filter((p) => paperIds.includes(p.paper_id)),
    [papers, paperIds]
  );

  // [S#] 编号 → 来源（后端已在每条被引来源上标注原始 cite_no）
  const sourceByNo = useMemo(() => {
    const m = new Map<number, Source>();
    result?.sources.forEach((s) => {
      if (typeof s.cite_no === "number") m.set(s.cite_no, s);
    });
    return m;
  }, [result]);

  const run = async () => {
    if (paperIds.length < 2 || !topic.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      setResult(await generateReview(paperIds, topic.trim()));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  };

  const jump = (no: number) => {
    const src = sourceByNo.get(no);
    if (src) router.push(`/reader/${src.paper_id}?page=${src.page}`);
  };

  const copyMd = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* ignore */
    }
  };

  const downloadMd = () => {
    if (!result) return;
    const blob = new Blob([result.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `review-${(topic || "literature").slice(0, 24).replace(/[^\w\u4e00-\u9fa5-]+/g, "_")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex items-center gap-2 border-b border-rule pb-3">
        <Link href="/" className="link-quiet text-[12px]">
          ← 返回资料库
        </Link>
        <div className="flex-1" />
        <h1 className="font-serif text-[18px] text-ink">文献综述生成</h1>
      </div>

      {paperIds.length < 2 ? (
        <ErrorNotice message="请至少选择 2 篇论文后再生成综述。" onRetry={() => router.push("/")} />
      ) : (
        <>
          <div className="mb-3">
            <SectionLabel extra={`${selectedPapers.length || paperIds.length} 篇`}>已选论文</SectionLabel>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {selectedPapers.length > 0
                ? selectedPapers.map((p) => (
                    <Chip key={p.paper_id} title={p.title}>
                      {truncate(p.title || p.paper_id, 40)}
                    </Chip>
                  ))
                : paperIds.map((id) => (
                    <Chip key={id}>{id}</Chip>
                  ))}
            </div>
          </div>

          <div className="rounded border border-rule bg-raised p-2.5">
            <textarea
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              rows={2}
              placeholder="输入研究主题或问题，例如：自监督视觉预训练方法的演进与对比"
              className="w-full resize-y border-0 bg-transparent px-1 py-1 text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-faint"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void run()}
                disabled={loading || !topic.trim()}
              >
                {loading ? "生成中…" : "生成综述"}
              </button>
              {result ? (
                <>
                  <button type="button" className="btn btn-quiet text-[11px]" onClick={() => void copyMd()}>
                    {copied ? "已复制" : "复制 Markdown"}
                  </button>
                  <button type="button" className="btn btn-quiet text-[11px]" onClick={downloadMd}>
                    导出 .md
                  </button>
                </>
              ) : null}
              {result?.mode === "mock" ? (
                <span className="text-[10px] text-ink-faint">离线占位模式</span>
              ) : null}
            </div>
          </div>

          {loading && !result ? (
            <div className="mt-4">
              <Spinner label="生成综述中：检索证据 → 归纳大纲 → 逐节撰写" />
            </div>
          ) : null}
          {error ? (
            <div className="mt-4">
              <ErrorNotice message={error} onRetry={() => void run()} />
            </div>
          ) : null}

          {result?.warnings?.length ? (
            <ul className="mt-3 space-y-0.5">
              {result.warnings.map((w, i) => (
                <li key={i} className="text-[11px] text-warn">
                  ⚠ {w}
                </li>
              ))}
            </ul>
          ) : null}

          {result ? (
            <div className="mt-4 space-y-4">
              <article className="card">
                <Markdown onCitation={jump}>{linkCitations(result.markdown)}</Markdown>
              </article>

              {result.sources.length > 0 ? (
                <div className="card overflow-hidden">
                  <div className="border-b border-rule bg-sunken px-2.5 py-1.5">
                    <SectionLabel>引用来源（点击 [S#] 跳回原文）</SectionLabel>
                  </div>
                  <ul className="divide-y divide-rule">
                    {result.sources.map((s) => (
                      <li key={s.chunk_id} className="px-2.5 py-2">
                        <div className="flex items-center gap-1.5">
                          <Chip tone="accent" title="引用编号">
                            [{s.cite_no ?? "?"}]
                          </Chip>
                          <span className="truncate text-[11.5px] text-ink">
                            {truncate(s.paper_title, 50)}
                          </span>
                          <span className="ml-auto shrink-0 font-mono text-[10px] text-ink-faint">
                            p.{s.page}
                            {s.page_end !== s.page ? `–${s.page_end}` : ""}
                          </span>
                          <Link
                            href={`/reader/${s.paper_id}?page=${s.page}`}
                            className="link-quiet shrink-0 text-[10.5px]"
                          >
                            查看原文 →
                          </Link>
                        </div>
                        <p className="mt-1 max-h-8 overflow-hidden text-[11px] leading-relaxed text-ink-muted">
                          {truncate(s.quote, 180)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
