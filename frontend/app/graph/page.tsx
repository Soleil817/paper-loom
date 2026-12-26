import { Suspense } from "react";
import GraphPage from "@/components/GraphPage";

export default function GraphRoute() {
  return (
    <Suspense fallback={<div className="p-6 text-ink-muted">加载中…</div>}>
      <GraphPage />
    </Suspense>
  );
}
