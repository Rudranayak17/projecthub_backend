#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"

echo "Starting Redis (if not running)..."
redis-cli ping >/dev/null 2>&1 || redis-server --daemonize yes

echo "Starting Core API..."
cd "$ROOT/core-api"
npm run dev &
CORE_PID=$!

echo "Starting API Gateway..."
cd "$ROOT/gateway"
npm run dev &
GATEWAY_PID=$!

trap 'kill $CORE_PID $GATEWAY_PID 2>/dev/null' EXIT

echo ""
echo "Services running:"
echo "  Core API:     http://localhost:3001"
echo "  API Gateway:  http://localhost:8080"
echo "  WebSocket:    ws://localhost:8080/ws"
echo ""
echo "Demo login: freelancer@demo.com / demo"
echo "Press Ctrl+C to stop"

wait