-- Seed 1: Organizations
INSERT INTO organizations (id, name, quota_limit, quota_used, quota_period_start) VALUES
  ('11111111-1111-1111-1111-111111111111', 'Acme AI Labs (Org A)', 100, 5, NOW()),
  ('22222222-2222-2222-2222-222222222222', 'Beta Cybernetics (Org B)', 50, 0, NOW())
ON CONFLICT (id) DO NOTHING;

-- Seed 2: Org Memberships
-- Alice: Org A Owner
-- Bob: Org A Viewer
-- Charlie: Org B Owner
INSERT INTO org_members (id, org_id, user_id, role) VALUES
  ('a1111111-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'owner'),
  ('a1111111-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'viewer'),
  ('b2222222-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'owner')
ON CONFLICT (org_id, user_id) DO UPDATE SET role = EXCLUDED.role;

-- Seed 3: Demo Workflow in Org A
INSERT INTO workflows (id, org_id, name, description, is_active, created_by) VALUES
  ('a1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'Customer Sentiment Analysis & Action', 'LLM sentiment check -> HTTP payload fetch -> Conditional check -> Owner Approval -> DB Record Write', true, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
ON CONFLICT (id) DO NOTHING;

-- Seed 4: Workflow Steps for Demo Workflow
INSERT INTO workflow_steps (id, workflow_id, step_order, type, config) VALUES
  (
    'f1111111-0000-0000-0000-000000000001',
    'a1111111-1111-1111-1111-111111111111',
    1,
    'llm_call',
    '{"provider": "gemini", "model": "gemini-2.5-flash", "prompt": "Analyze customer inquiry sentiment: {{input.message}}. Reply with JSON: {\"sentiment\": \"positive\", \"summary\": \"Great product request\"}"}'::jsonb
  ),
  (
    'f1111111-0000-0000-0000-000000000002',
    'a1111111-1111-1111-1111-111111111111',
    2,
    'http_request',
    '{"method": "GET", "url": "https://httpbin.org/json", "headers": {"Accept": "application/json"}}'::jsonb
  ),
  (
    'f1111111-0000-0000-0000-000000000003',
    'a1111111-1111-1111-1111-111111111111',
    3,
    'conditional_branch',
    '{"condition": {"field": "sentiment", "operator": "equals", "value": "positive"}}'::jsonb
  ),
  (
    'f1111111-0000-0000-0000-000000000004',
    'a1111111-1111-1111-1111-111111111111',
    4,
    'approval_gate',
    '{"message": "Approve customer response dispatch and database persistence?"}'::jsonb
  ),
  (
    'f1111111-0000-0000-0000-000000000005',
    'a1111111-1111-1111-1111-111111111111',
    5,
    'db_write',
    '{"table": "db_write_records", "mapping": {"result": "{{previous.output}}"}}'::jsonb
  ),
  (
    'f1111111-0000-0000-0000-000000000006',
    'a1111111-1111-1111-1111-111111111111',
    6,
    'notify',
    '{"channel": "slack", "message": "Workflow completed: Customer sentiment analysis approved and recorded. Check the dashboard for results."}'::jsonb
  )
ON CONFLICT (workflow_id, step_order) DO NOTHING;

-- Seed 5: Workflow Triggers (Manual, Webhook, Scheduled & DB Event)
INSERT INTO workflow_triggers (id, workflow_id, trigger_type, config) VALUES
  (
    'e1111111-0000-0000-0000-000000000001',
    'a1111111-1111-1111-1111-111111111111',
    'manual',
    '{}'::jsonb
  ),
  (
    'e1111111-0000-0000-0000-000000000002',
    'a1111111-1111-1111-1111-111111111111',
    'webhook',
    '{"secret": "whsec_orga_live_9f8a3b2c1d4e5f"}'::jsonb
  ),
  (
    'e1111111-0000-0000-0000-000000000003',
    'a1111111-1111-1111-1111-111111111111',
    'scheduled',
    '{"cron_expression": "*/5 * * * *", "description": "Runs every 5 minutes for demo purposes"}'::jsonb
  ),
  (
    'e1111111-0000-0000-0000-000000000004',
    'a1111111-1111-1111-1111-111111111111',
    'db_event',
    '{"watched_table": "db_write_records", "description": "Auto-starts a run when db_write_records receives a new row"}'::jsonb
  )
ON CONFLICT (id) DO NOTHING;

-- Seed 6: Demo Workflow in Org B (For Charlie)
INSERT INTO workflows (id, org_id, name, description, is_active, created_by) VALUES
  ('b2222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'Beta Org Confidential Workflow', 'Internal workflow strictly for Beta Cybernetics', true, 'cccccccc-cccc-cccc-cccc-cccccccccccc')
ON CONFLICT (id) DO NOTHING;
