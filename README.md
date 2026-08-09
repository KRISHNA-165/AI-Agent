# AI Agent Workflow Builder

A production-grade, full-stack mini **n8n** for chaining AI agent steps, built on **Next.js + Hasura + PostgreSQL**. Implements two independent authorization layers, all four workflow trigger types, and a live step-execution streaming engine.

---

## Architecture

```
Browser (Next.js 14 App Router)
         │
         │  GraphQL Mutations (triggerWorkflowRun, approveStep)
         │  GraphQL Subscriptions (live step_runs updates)
         │  REST (login, webhook)
         ▼
Hasura GraphQL Engine  ──────────────────────────────────────────────
         │                  │                        │
   Layer 1: Row-Level    Hasura Actions         Hasura Event Triggers
   Permissions          /api/actions/           /api/events/notify
   (org_members filter) trigger-workflow        /api/triggers/db-event
         │              /api/actions/
         ▼              approve-step
PostgreSQL               │
(organizations           ▼
 org_members       Layer 2: Action Handler Logic
 workflows         - Role verification (viewer blocked)
 workflow_steps    - Quota enforcement
 workflow_triggers - db_write access gate
 workflow_runs
 step_runs
 db_write_records
 notifications)
         ▲
         │
Workflow Execution Engine (Next.js API Routes)
 executeLLM → executeHTTP → executeConditional
 → executeDBWrite → executeNotify
```

---

## Features

### Step Types
| Type | Description |
|------|-------------|
| `llm_call` | Calls Gemini 2.5 Flash with prompt interpolation from previous step output |
| `http_request` | Authenticated HTTP calls with configurable method/headers/body |
| `conditional_branch` | Field comparison → jumps to target step order, skips intermediate steps |
| `approval_gate` | Pauses the run; only org owners can approve via Hasura Action |
| `db_write` | Writes mapped output to `db_write_records`; blocked for non-owners |
| `notify` | Inserts into `notifications` table → Hasura Event Trigger → Slack/webhook delivery |

### Trigger Types
| Type | Implementation |
|------|---------------|
| `manual` | "Run Workflow" button → GraphQL mutation → Hasura Action |
| `webhook` | `POST /api/webhooks/trigger/:triggerId` with `Authorization: Bearer <secret>` |
| `scheduled` | Cron runner polls `/api/triggers/scheduled` every minute (matching cron expression) |
| `db_event` | Hasura Event Trigger on `db_write_records` INSERT → `/api/triggers/db-event` |

### Authorization (Two Independent Layers)
**Layer 1 — Hasura Row-Level Permissions**: Every SELECT/INSERT/UPDATE/DELETE is filtered through `org_members` where `user_id = X-Hasura-User-Id`. Cross-org data is invisible at the database query level.

**Layer 2 — Action Handler Logic**: Each Hasura Action handler independently verifies:
- JWT validity + expiration (strict HMAC-SHA256 check)
- Role-based gating: `viewer` cannot call `approveStep` (403)
- Org membership cross-check before any mutation
- Quota enforcement before creating a workflow run

### Security Properties
- JWTs signed with `JWT_SECRET` (env-only, no hardcoded fallback)
- Webhook secrets stored in `workflow_triggers.config` (per-trigger, not global)
- `approveStep` Action enforces `owner` role with explicit membership query
- Cross-org isolation: Charlie (Org B) cannot see Org A workflows at all

---

## Prerequisites

- Docker + Docker Compose
- Node.js 18+
- A webhook delivery URL (Slack Incoming Webhook or [webhook.site](https://webhook.site))

---

## Quick Start (Local)

```bash
# 1. Clone and install
git clone <repo-url>
cd ai-agent-workflow-builder
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env: set JWT_SECRET, NOTIFY_WEBHOOK_URL (from webhook.site or Slack)

# 3. Start Postgres + Hasura
docker-compose up -d

# 4. Run migrations + seed data
docker exec -i ai_workflow_postgres psql -U postgres -d ai_workflow_db < database/01_schema.sql
docker exec -i ai_workflow_postgres psql -U postgres -d ai_workflow_db < database/02_views.sql
docker exec -i ai_workflow_postgres psql -U postgres -d ai_workflow_db < database/03_seeds.sql

# 5. Configure Hasura (permissions + relationships + event triggers + actions)
npm run hasura:setup

# 6. Start the app
npm run dev

# 7. (Optional) Start the cron runner for scheduled triggers
npm run cron
```

Open [http://localhost:3000](http://localhost:3000)

---

## Demo Users

| Persona | User ID | Org | Role |
|---------|---------|-----|------|
| Alice | `aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa` | Acme AI Labs (Org A) | **owner** |
| Bob | `bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb` | Acme AI Labs (Org A) | **viewer** |
| Charlie | `cccccccc-cccc-cccc-cccc-cccccccccccc` | Beta Cybernetics (Org B) | **owner** |

---

## Final Task Walkthrough (End-to-End Proof)

### The Demo Scenario
This walkthrough proves: two-layer authorization, live subscription streaming, approval gate, cross-org isolation, Hasura Actions in path, and all trigger types.

**Step 1**: Login as **Alice** (Org A Owner) → Use the login form with `alice / password123`

**Step 2**: View the pre-seeded **"Customer Sentiment Analysis & Action"** workflow (6 steps: LLM → HTTP → Conditional → Approval Gate → DB Write → Notify)

**Step 3**: Click **"Run Workflow"** → This fires a `triggerWorkflowRun(workflow_id)` GraphQL mutation → Hasura routes it to the Action handler → checks quota and org membership → creates a `workflow_run` row → calls `executeWorkflow(runId)`

**Step 4**: Watch the **live execution panel** (GraphQL Subscription) stream step completions in real-time:
- Step 1 (LLM): Gemini analyzes sentiment → `completed`
- Step 2 (HTTP): httpbin.org/json payload fetch → `completed`
- Step 3 (Conditional): `sentiment == positive` → branch taken → `completed`
- Step 4 (Approval Gate): Run pauses → `paused` ⏸

**Step 5**: Switch to **Bob** (Viewer). Try to approve → the `approveStep` Hasura Action responds with **403 Forbidden** because Bob has `viewer` role. ❌

**Step 6**: Switch to **Charlie** (Org B Owner). Notice **Org A workflows are completely invisible** — Charlie sees only "Beta Org Confidential Workflow". Hasura row-level permissions enforce full cross-org isolation. ❌

**Step 7**: Switch back to **Alice**. Click **"Approve & Resume"** → fires `approveStep(step_run_id)` GraphQL mutation → Layer 2 checks Alice is an owner in the correct org → resumes execution from step 5.

**Step 8**: Watch resumption:
- Step 5 (DB Write): Record written to `db_write_records` → `completed`
- Step 6 (Notify): Inserts into `notifications` table → Hasura Event Trigger fires → POST to `NOTIFY_WEBHOOK_URL` → `delivered: true` → `completed`
- Workflow run → `completed` ✓

**Step 9**: Test **Webhook Trigger**: 
```bash
curl -X POST http://localhost:3000/api/webhooks/trigger/e1111111-0000-0000-0000-000000000002 \
  -H "Authorization: Bearer whsec_orga_live_9f8a3b2c1d4e5f" \
  -H "Content-Type: application/json" \
  -d '{"message": "Webhook-initiated run"}'
```
→ Second run fires, executes, and completes ✓

**Step 10**: Test **DB Event Trigger**: The `db_write_records` INSERT from step 5 automatically triggered Hasura's `on_db_write_record_insert` Event Trigger → called `/api/triggers/db-event` → which found the `db_event` workflow trigger → started a third run automatically ✓

**Step 11**: Test **Scheduled Trigger** (run cron manually):
```bash
npm run cron
# Or call the endpoint directly:
curl -X POST http://localhost:3000/api/triggers/scheduled -H "Content-Type: application/json" -d '{}'
```
→ Matches the `*/5 * * * *` cron expression → fires a scheduled run ✓

**Step 12**: Check **Quota Enforcement** — each completed run increments `organizations.quota_used`. At limit, further runs return `quota exceeded` error.

---

## Webhook API

```
POST /api/webhooks/trigger/:triggerId
Authorization: Bearer <webhook_secret_from_workflow_triggers.config>
Content-Type: application/json

{ "message": "optional context message" }
```

---

## Testing

```bash
# Security tests (cross-org isolation, role gating, JWT verification)
npm run test:security

# Engine tests (step execution, approval flow, conditional branch, retry)
npm run test:engine

# Run all (20/20 tests)
npm run test:all
```

---

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `JWT_SECRET` | ✅ | Signing key for JWTs (min 32 chars) |
| `DATABASE_URL` | ✅ | PostgreSQL connection string |
| `HASURA_GRAPHQL_ENDPOINT` | ✅ | Hasura GraphQL endpoint |
| `HASURA_GRAPHQL_ADMIN_SECRET` | ✅ | Hasura admin secret |
| `NEXT_PUBLIC_APP_URL` | ✅ | App URL (for Hasura Event Trigger webhooks) |
| `NOTIFY_WEBHOOK_URL` | ✅ | Slack webhook or webhook.site URL for notify step |
| `CRON_SECRET` | Optional | Bearer token for cron endpoint authentication |
| `GEMINI_API_KEY` | Optional | If not set, LLM step uses a structured mock response |

---

## Project Structure

```
├── src/app/
│   ├── page.tsx                  # Main UI (workflow builder + live execution)
│   ├── api/
│   │   ├── auth/login/           # POST - Custom HMAC-SHA256 JWT issuer
│   │   ├── actions/
│   │   │   ├── trigger-workflow/ # Hasura Action: triggerWorkflowRun
│   │   │   └── approve-step/    # Hasura Action: approveStep
│   │   ├── events/
│   │   │   └── notify/          # Hasura Event Trigger: notify delivery
│   │   ├── triggers/
│   │   │   ├── scheduled/       # Cron-based trigger endpoint
│   │   │   └── db-event/        # DB row-change trigger handler
│   │   └── webhooks/
│   │       └── trigger/[id]/    # Authenticated webhook trigger
├── backend/
│   ├── auth/
│   │   ├── jwt.ts               # HMAC-SHA256 JWT issue + verify (no fallback)
│   │   └── membership.ts        # Pool + org membership query
│   └── engine/
│       ├── executeWorkflow.ts   # Main execution loop + approval resume
│       ├── executeLLM.ts        # Gemini API + mock fallback
│       ├── executeHTTP.ts       # Configurable HTTP call + retry
│       ├── executeDBWrite.ts    # db_write_records insert
│       ├── executeNotify.ts     # notifications insert (→ Event Trigger)
│       ├── executeConditional.ts# Field comparison + step jump
│       └── retry.ts             # Exponential backoff retry
├── database/
│   ├── 01_schema.sql            # Full table definitions
│   ├── 02_views.sql             # org_usage_stats view
│   └── 03_seeds.sql             # 3 users, 2 orgs, demo workflow
├── hasura/
│   ├── setup_hasura.js          # Permissions + relationships + event triggers
│   └── setup_actions.js         # Hasura Actions registration
├── scripts/
│   └── cron-runner.js           # Scheduled trigger cron runner
└── tests/
    ├── security.test.ts          # Cross-org isolation + role gating
    └── engine.test.ts            # Execution + approval + retry
```
