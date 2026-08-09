import { pool, checkQuota } from '../auth/membership';
import { executeWorkflow } from '../engine/executeWorkflow';

export async function handleWebhookTrigger(triggerId: string, authHeader?: string) {
  // 1. Fetch trigger config & secret
  const triggerRes = await pool.query(
    `SELECT t.id, t.workflow_id, t.config, w.org_id, w.is_active
     FROM workflow_triggers t
     JOIN workflows w ON t.workflow_id = w.id
     WHERE t.id = $1 AND t.trigger_type = 'webhook'`,
    [triggerId]
  );

  if (!triggerRes.rows.length) {
    throw { status: 404, message: 'Webhook trigger endpoint not found' };
  }

  const trigger = triggerRes.rows[0];

  if (!trigger.is_active) {
    throw { status: 400, message: 'Associated workflow is inactive' };
  }

  // 2. Validate Authorization Bearer secret token (STRICT NO-FALLBACK SECURITY)
  const expectedSecret = trigger.config?.secret;
  if (!expectedSecret) {
    throw { status: 500, message: 'Webhook secret is not configured' };
  }

  const providedToken = authHeader?.replace(/^Bearer\s+/i, '').trim();

  if (!providedToken || providedToken !== expectedSecret) {
    throw { status: 401, message: 'Unauthorized: Invalid or missing Webhook Bearer secret token' };
  }

  // 3. Quota check (WITHOUT double incrementing)
  const quotaCheck = await checkQuota(trigger.org_id);
  if (!quotaCheck.allowed) {
    throw { status: 429, message: `Quota Exceeded: Organization execution limit reached (${quotaCheck.used}/${quotaCheck.limit})` };
  }

  // 4. Create workflow_run
  const runInsert = await pool.query(
    `INSERT INTO workflow_runs (workflow_id, org_id, trigger_type, status)
     VALUES ($1, $2, 'webhook', 'pending') RETURNING id`,
    [trigger.workflow_id, trigger.org_id]
  );
  const runId = runInsert.rows[0].id;

  // 5. Execute engine asynchronously
  executeWorkflow(runId).catch(err => {
    console.error(`Webhook workflow execution background error for run ${runId}:`, err);
  });

  return {
    workflow_run_id: runId,
    status: 'running',
    message: 'Webhook trigger accepted. Workflow execution initiated.'
  };
}
