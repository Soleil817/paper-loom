import { Suspense } from "react";
import ReviewPage from "@/components/ReviewPage";

export default function ReviewRoute() {
  return (
    <Suspense fallback={<div className="p-6 text-ink-muted">加载中…</div>}>
      <ReviewPage />
    </Suspense>
  );
}
