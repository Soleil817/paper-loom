#!/bin/bash
# 单容器内同时启动后端与前端；任一进程退出则终止整个容器。
cd /app
uvicorn app.main:app --host 0.0.0.0 --port 8000 &
cd /app/frontend
PORT=3000 node server.js &
wait -n
kill 0 2>/dev/null
exit 1
