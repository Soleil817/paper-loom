"use client";

import Link from "next/link";
import { useState } from "react";
import { pageImageUrl, type PaperMeta } from "@/lib/api";
import { classNames, formatBytes, formatDate, truncate } from "@/lib/format";
import { Chip, MetaRow, StatusDot } from "./ui";

/** 去重分组的色板：同组论文共享同一条左边色，评审一眼看出同源关系。 */
const DEDUP_PALETTE = ["#89a3d1", "#8fa37e", "#b99a5e", "#b28cd2", "#6fb5c4"] as const;

export interface DedupBadge {
  /** 分组序号，决定色条颜色 */
  index: number;
  /** 是否为主版本（保留） */
  canonical: boolean;
}

/** 论文卡片：以期刊目录的行式排版承载高密度元信息。 */
export default function PaperCard({
  paper,
  index,
  onDelete,
  deleting,
  selectable,
  selected,
  onToggleSelect,
  dedup,
}: {
  paper: PaperMeta;
  index: number;
  onDelete: (paperId: string) => void;
  deleting: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (paperId: string) => void;
  dedup?: DedupBadge | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const [thumbError, setThumbError] = useState(false);
  const [thumbReady, setThumbReady] = useState(false);
  const authors = paper.authors.length > 0 ? paper.authors.join(" · ") : "作者信息未识别";
  const isLong = paper.page_count >= 100;
  const palette = dedup ? DEDUP_PALETTE[dedup.index % DEDUP_PALETTE.length] : null;

  return (
    <article
      className={classNames(
        "group relative -mx-3 grid animate-fade-up grid-cols-[34px_minmax(0,1fr)_auto] items-start gap-3 rounded-sm border-b border-rule px-3 py-[18px] transition-all duration-200 hover:-translate-y-[1px] hover:bg-accent-wash",
        palette && "border-l-2"
      )}
      style={{
        animationDelay: `${Math.min(index * 40, 400)}ms`,
        ...(palette ? { borderLeftColor: palette } : {}),
      }}
    >
      {selectable ? (
        <span className="pt-1">
          <input
            type="checkbox"
            checked={!!selected}
            onChange={() => onToggleSelect?.(paper.paper_id)}
            style={{ accentColor: "var(--accent)" }}
            className="h-3.5 w-3.5 cursor-pointer"
            aria-label={`选择 ${paper.title || paper.paper_id}`}
          />
        </span>
      ) : (
        <span className="pt-1 font-mono text-[10.5px] text-ink-faint transition-colors group-hover:text-accent">
          {`${index + 1}`.padStart(2, "0")}
        </span>
      )}

      <div className="min-w-0">
        <div className="flex gap-3">
          {/* 首屏缩略图：72 DPI 渲染第 1 页，列表里一眼区分论文，lazy 加载不拖慢首屏 */}
          <div
            className="relative shrink-0 overflow-hidden rounded-sm border border-rule bg-paper"
            style={{ width: 66, height: 88 }}
            aria-hidden
          >
            {!thumbReady && !thumbError ? <div className="skeleton h-full w-full" /> : null}
            {thumbError ? (
              <div className="flex h-full w-full items-center justify-center">
                <span className="font-mono text-[8px] text-ink-faint">p.1</span>
              </div>
            ) : (
              <img
                src={pageImageUrl(paper.paper_id, 1, 72)}
                alt=""
                loading="lazy"
                decoding="async"
                draggable={false}
                onLoad={() => setThumbReady(true)}
                onError={() => setThumbError(true)}
                className={classNames(
                  "h-full w-full object-contain transition-opacity duration-300",
                  thumbReady ? "opacity-100" : "opacity-0"
                )}
              />
            )}
            {isLong ? (
              <span className="absolute inset-x-0 bottom-0 bg-ink/80 py-[1px] text-center font-mono text-[8px] leading-none text-paper">
                {paper.page_count}p
              </span>
            ) : null}
          </div>

          <div className="min-w-0 flex-1">
            <Link
              href={`/reader/${paper.paper_id}`}
              className="block"
              onClick={
                selectable
                  ? (e) => {
                      e.preventDefault();
                      onToggleSelect?.(paper.paper_id);
                    }
                  : undefined
              }
            >
              <h3 className="font-serif text-[15px] leading-snug text-ink decoration-rule-strong underline-offset-4 group-hover:underline">
                {paper.title || "（未识别标题）"}
              </h3>
              <p className="mt-1 truncate text-[11.5px] text-ink-muted">{truncate(authors, 96)}</p>
              <MetaRow
                items={[
                  paper.year ? `${paper.year}` : "年份未知",
                  `pp. 1–${paper.page_count}`,
                  `${paper.chunk_count} chunks`,
                  `${paper.reference_count} refs`,
                  formatBytes(paper.size_bytes),
                  paper.arxiv_id ?? false,
                  formatDate(paper.created_at),
                ]}
              />
            </Link>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {paper.two_column ? <Chip title="版面解析判定为双栏">双栏</Chip> : null}
              {paper.scanned ? (
                <Chip tone="warn" title="原始 PDF 未检测到可抽取文本层">
                  <StatusDot tone="warn" /> 扫描件
                </Chip>
              ) : (
                <Chip tone="ok" title="具备可抽取文本层">
                  <StatusDot tone="ok" /> 文本层
                </Chip>
              )}
              {paper.ocr ? (
                <Chip tone="ok" title="已通过 Tesseract OCR 补齐文本层，可检索、可翻译">
                  OCR
                </Chip>
              ) : null}
              {paper.outline.length > 0 ? (
                <Chip title="标题树节点数">{paper.outline.length} 章节</Chip>
              ) : null}
              {isLong ? (
                <Chip tone="accent" title={`长篇文档：已完整解析 ${paper.page_count} 页，检索与翻页不截断`}>
                  长文档 {paper.page_count}p
                </Chip>
              ) : null}
              {dedup ? (
                <Chip
                  tone={dedup.canonical ? "ok" : "warn"}
                  title={dedup.canonical ? "去重判定为主版本，予以保留" : "与主版本判定为同源，可在阅读器「去重」面板查看差异"}
                >
                  {dedup.canonical ? "主版本" : "同源副本"}
                </Chip>
              ) : null}
              {paper.warnings.length > 0 ? (
                <Chip tone="warn" title={paper.warnings.join("\n")} className="max-w-[320px] truncate">
                  警告 {paper.warnings.length} 条
                </Chip>
              ) : null}
            </div>

            {paper.warnings.length > 0 ? (
              <p className="mt-1.5 text-[11px] leading-relaxed text-warn">
                {truncate(paper.warnings[0], 140)}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-col items-end gap-1.5">
        {!selectable ? (
          <Link
            href={`/reader/${paper.paper_id}`}
            className="font-mono text-[10.5px] text-ink-faint transition-colors hover:text-accent"
          >
            阅读 →
          </Link>
        ) : null}
        {confirming ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="btn border-err text-err hover:border-err hover:bg-sunken"
              disabled={deleting}
              onClick={() => onDelete(paper.paper_id)}
            >
              {deleting ? "删除中" : "确认删除"}
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setConfirming(false)}>
              取消
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-quiet opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
            onClick={() => setConfirming(true)}
            title="从资料库移除该论文（不会删除原始 PDF 文件）"
          >
            删除
          </button>
        )}
      </div>
    </article>
  );
}
