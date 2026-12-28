# syntax=docker/dockerfile:1
# PaperLoom 单容器部署：后端(Python/FastAPI:8000) + 前端(Next.js standalone:3000)
# 适配 HuggingFace Spaces（Docker SDK，app_port=3000）。
# 前端走同源 /api 代理到同容器内 127.0.0.1:8000，无 CORS / 无隧道拦截。

# ---------- 阶段 1：构建前端（Linux 原生构建，避免 Windows 产物不兼容） ----------
FROM node:20-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
ENV NEXT_PUBLIC_API_BASE="" \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---------- 阶段 2：运行时（Python + Node + 中文字体） ----------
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
# OCR 语言包（PyMuPDF 内置 tesseract 绑定读取，路径须为 ASCII）
COPY backend/.tessdata ./.tessdata

# 前端 standalone 产物
COPY --from=frontend /app/frontend/.next/standalone ./frontend
COPY --from=frontend /app/frontend/.next/static ./frontend/.next/static
COPY --from=frontend /app/frontend/public ./frontend/public

# 烤入已解析数据 + 源 PDF（评审期间开箱即用、不丢失）
COPY backend/data ./data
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

CMD ["./start.sh"]
