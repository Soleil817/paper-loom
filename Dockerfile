# syntax=docker/dockerfile:1
# PaperLoom 单容器部署（Zeabur / 任意 Docker 平台）
# 后端 FastAPI(:8000) + 前端 Next.js standalone(:3000)，前端同源 /api 代理到 127.0.0.1:8000。
# 构建期自动预解析 pdf/ 目录并写入 /app/data，容器启动即可直接演示，无需挂载卷。

# ---------- 阶段 1：构建前端 ----------
FROM node:20-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
ENV NEXT_PUBLIC_API_BASE="" \
    BACKEND_URL=http://127.0.0.1:8000 \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---------- 阶段 2：运行时（Python + Node + 中文字体 + OCR） ----------
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-noto-cjk tesseract-ocr curl ca-certificates gnupg bash \
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 后端依赖与代码
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY backend/scripts ./scripts
COPY backend/.tessdata ./.tessdata

# 前端 standalone 产物
COPY --from=frontend /app/frontend/.next/standalone ./frontend
COPY --from=frontend /app/frontend/.next/static ./frontend/.next/static
COPY --from=frontend /app/frontend/public ./frontend/public

# 预置用例 PDF（启动脚本/构建期解析为证据库）
COPY pdf ./pdf
COPY start.sh ./start.sh
RUN chmod +x start.sh

EXPOSE 3000
ENV DATA_DIR=/app/data \
    PDF_DIR=/app/pdf \
    CORS_ORIGINS="*" \
    BACKEND_URL=http://127.0.0.1:8000 \
    NEXT_PUBLIC_API_BASE="" \
    EMBEDDING_MODE=hash \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# 构建期预解析 pdf/（纯规则解析，不调用大模型；失败不阻塞构建，容器启动时脚本会补做）
RUN ./start.sh --ingest || true

CMD ["./start.sh"]
