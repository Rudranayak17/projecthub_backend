# Freelance Platform — Microservices Backend

## Architecture

```
Frontend (React/Vite) → API Gateway (:8080)
                              └── Core API (Node.js :3001) → MongoDB
                                    └── WebSocket /ws → Redis pub/sub
```

| Service | Tech | Responsibility |
|---------|------|----------------|
| **gateway** | Node.js (dev) / Go (Docker) | Single entry point, CORS, routes `/api/*` and `/ws` |
| **core-api** | Node.js + Express + MongoDB | Auth, projects, bids, credits, conversations, WebSocket |
| **chat-service** | Go + WebSocket + Redis | Production real-time service (Docker); dev uses core-api `/ws` |
| **api-gateway** | Go | Production gateway (Docker Compose) |

## Quick Start (Local)

### 1. Start infrastructure

```bash
docker compose up -d mongodb redis
```

### 2. Install & seed Core API

```bash
cd core-api
npm install
cp .env.example .env   # or use provided .env
npm run seed
npm run dev
```

### 3. Start Gateway

```bash
# Terminal 2 — API Gateway (proxies REST + WebSocket)
cd gateway
npm install
npm run dev
```

Or use the helper script (starts core-api + gateway):

```bash
chmod +x start-dev.sh
./start-dev.sh
```

### 4. Start frontend

```bash
cd ../fronted
cp .env.example .env
npm install
npm run dev
```

## Demo Accounts

| Email | Password | Role |
|-------|----------|------|
| client@demo.com | demo | client |
| freelancer@demo.com | demo | freelancer |

## API Endpoints

- `POST /api/auth/register` — Create account
- `POST /api/auth/login` — Login (returns JWT)
- `GET /api/auth/me` — Current user
- `GET /api/projects` — List projects
- `POST /api/projects` — Create project (auth)
- `GET /api/bids/project/:id` — Bids for project
- `POST /api/bids` — Place bid (costs 1 credit)
- `GET /api/credits/balance` — Credit balance
- `POST /api/credits/purchase` — Buy credits
- `GET /api/conversations` — User conversations
- `GET /api/conversations/:id/messages` — Message history
- `POST /api/conversations/:id/messages` — Send message
- `WS /ws?token=JWT` — Real-time chat WebSocket

## Docker (Full Stack)

```bash
docker compose up --build
```