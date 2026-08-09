# System Writeup — AI Agent Workflow Builder

## What This System Does

This is a full-stack workflow automation engine ("mini n8n") that allows teams inside an organization to build, configure, and run multi-step AI agent workflows. Each workflow is a chain of typed steps — LLM calls (via Gemini 2.5 Flash), HTTP requests, conditional branches, approval gates, database writes, and Slack notifications. Workflows can be started manually, via authenticated webhooks, on a cron schedule, or automatically when a database row changes.

---

## Architecture Decisions

**Why Hasura as the API layer?**  
Hasura provides two things that would otherwise require significant manual work: (1) a complete GraphQL API over PostgreSQL with relationships baked in, and (2) row-level permission enforcement that runs _before_ any application code sees the query. This means cross-organization data isolation is enforced at the SQL filter level — not in application logic that could be bypassed.

**Why two authorization layers?**  
Hasura's row-level permissions (Layer 1) prevent unauthorized _reads_ but cannot express all business logic. For example, a viewer in an organization should be able to _see_ a workflow run but should not be able to _approve_ an approval gate. That logic lives in the Hasura Action handler (Layer 2), which explicitly checks the caller's role and org membership before executing any mutation. These two layers are fully independent — compromising one does not compromise the other.

**Why Hasura Actions for triggerWorkflowRun and approveStep?**  
The GraphQL mutation path (`triggerWorkflowRun(workflow_id)`) passes through Hasura before reaching the execution handler. This means: Hasura's row-level permission check runs first (is this workflow visible to this user?), then the Action handler runs its own Layer 2 check (is this user an owner? is the org under quota?), then the execution engine starts. The two checks are intentionally redundant for defense in depth.

**Why Hasura Event Triggers for notify and db_event?**  
Event Triggers give us an event-driven architecture without polling. When the execution engine inserts into the `notifications` table, Hasura's Event Trigger fires asynchronously with retry semantics — the execution engine doesn't block on notification delivery, and failed deliveries are retried automatically. The same pattern applies to `db_event` triggers: a row change in `db_write_records` automatically starts a new workflow run via Hasura's built-in event dispatch.

**JWT Authentication**  
Rather than an external auth provider, the system uses a custom HMAC-SHA256 JWT issuer (using Node.js `crypto`) that produces tokens in Hasura's expected JWT claim format. The signing key comes exclusively from the `JWT_SECRET` environment variable — there is no hardcoded fallback. Tokens carry a 24-hour expiration enforced during verification.

---

## Two Security Properties Worth Noting

1. **Secrets per trigger, not global**: Webhook secrets are stored in `workflow_triggers.config` as a per-trigger JSONB field. There is no global webhook secret; each trigger has its own, so compromising one trigger's secret does not compromise others.

2. **Quota is a completed-run gate**: The quota check happens _before_ creating the run. The quota increment happens _after_ the run completes successfully. This means a failed or quota-blocked run never consumes quota, and a single successful run always increments exactly once.

---

## What's In the Demo Workflow

The pre-seeded "Customer Sentiment Analysis & Action" workflow (Org A) exercises every feature:
- **Step 1 (LLM Call)**: Gemini 2.5 Flash analyzes a customer inquiry and returns a JSON sentiment verdict
- **Step 2 (HTTP Request)**: Fetches a payload from httpbin.org to simulate an external API call
- **Step 3 (Conditional Branch)**: If sentiment is positive, continues normally; otherwise, jumps to skip the approval gate
- **Step 4 (Approval Gate)**: Pauses the run — only an org owner can approve; viewers get a 403
- **Step 5 (DB Write)**: Persists the workflow result to `db_write_records`; this INSERT triggers the `on_db_write_record_insert` Event Trigger, which starts a new run
- **Step 6 (Notify)**: Inserts into `notifications`; the `on_notification_insert` Event Trigger delivers a Slack/webhook message

All four trigger types are registered for this workflow: `manual`, `webhook`, `scheduled` (every 5 minutes), and `db_event` (on db_write_records insert).
