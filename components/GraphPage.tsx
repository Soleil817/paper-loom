"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { listPapers, type PaperMeta } from "@/lib/api";
import { truncate } from "@/lib/format";
import GraphPanel from "./panels/GraphPanel";
import { Chip, EmptyState } from "./ui";

/** 独立子集图谱页：首页多选论文后进入，全屏渲染力导向关系图谱。 */
export default function GraphPage() {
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

  useEffect(() => {
    void listPapers()
      .then(setPapers)
      .catch(() => undefined);
  }, []);

  const selectedPapers = useMemo(
    () => papers.filter((p) => paperIds.includes(p.paper_id)),
    [papers, paperIds]
  );

  if (paperIds.length < 2) {
    return (
      <div className="p-6">
        <EmptyState
          title="请选择论文"
          hint="至少选择 2 篇论文后再构建子集图谱。"
          action={
            <Link href="/" className="btn btn-primary">
              返回资料库
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-paper">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-rule px-5 py-2.5">
        <Link href="/" className="link-quiet text-[12px]">
          ← 返回资料库
        </Link>
        <span className="label-caps">子集关系图谱</span>
        <span className="font-mono text-[10px] text-ink-faint">{paperIds.length} 篇种子</span>
        <div className="ml-auto flex max-w-[60%] flex-wrap justify-end gap-1">
          {selectedPapers.length > 0
            ? selectedPapers.slice(0, 6).map((p) => (
                <Chip key={p.paper_id} title={p.title}>
                  {truncate(p.title || p.paper_id, 28)}
                </Chip>
              ))
            : paperIds.slice(0, 6).map((id) => (
                <Chip key={id}>{id}</Chip>
              ))}
          {selectedPapers.length > 6 ? <Chip>+{selectedPapers.length - 6}</Chip> : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <GraphPanel
          paperIds={paperIds}
          currentPaperId={paperIds[0]}
          onOpenPaper={(id) => router.push(`/reader/${id}`)}
          largeCanvas
        />
      </div>
    </div>
  );
}
