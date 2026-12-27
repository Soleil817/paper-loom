#!/bin/bash
# PaperLoom 单容器启动脚本：预导入 pdf/ → 启动后端 FastAPI(:8000) → 启动前端 Next.js(:3000)
# 用法：
#   ./start.sh           启动全部服务
#   ./start.sh --ingest  仅执行 pdf/ 目录预解析（构建期使用）
cd /app

ingest_pdfs() {
  PAPERLOOM_LLM_UNITS=0 python - <<'PY'
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, "/app")

from app.core.library import Library
from app.utils.text import stable_id


async def main() -> None:
    pdf_dir = Path("/app/pdf")
    data_root = Path("/app/data/papers")
    if not pdf_dir.exists():
        return
    library = Library()
    library.load_from_disk()  # 已入库的论文先加载，扫描件可复用同源文本版大纲
    for pdf in sorted(pdf_dir.glob("*.pdf")):
        paper_id = stable_id("pap", pdf.name, pdf.stat().st_size)
        if (data_root / paper_id / "meta.json").exists():
            continue
        await library.ingest(pdf, paper_id=paper_id)
        print(f"[ingest] {pdf.name} -> {paper_id}", flush=True)


asyncio.run(main())
PY
}

if [ "$1" = "--ingest" ]; then
  ingest_pdfs
  exit $?
fi

ingest_pdfs || true

uvicorn app.main:app --host 0.0.0.0 --port 8000 &
cd /app/frontend
PORT=3000 node server.js &
wait -n
kill 0 2>/dev/null
exit 1
