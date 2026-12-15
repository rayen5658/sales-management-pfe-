#!/usr/bin/env bash
# Render build script — runs in the repo root on every deploy.
# 1. Installs backend dependencies
# 2. Installs frontend dependencies
# 3. Builds the React app into frontend/dist (which the backend then serves)
set -e

echo "=== Installing backend dependencies ==="
cd backend && npm ci --omit=dev && cd ..

echo "=== Installing frontend dependencies ==="
cd frontend && npm ci && cd ..

echo "=== Building frontend ==="
cd frontend && npm run build && cd ..

echo "=== Build complete ==="
