import { getWorkflowOrg, getOrgMembership, checkQuota, pool } from '../auth/membership';
import { executeWorkflow } from '../engine/executeWorkflow';
import { verifyAndDecodeJWT } from '../auth/jwt';

export async function handleTriggerWorkflowRun(reqBody: any, authHeader?: string) {
  const workflowId = reqBody.input?.workflow_id || reqBody.workflow_id;

  if (!authHeader) {
    throw { status: 401, message: 'Unauthorized: Missing Authorization header' };
  }

  const decoded = verifyAndDecodeJWT(authHeader);
  if (!decoded || !decoded.userId) {
    throw { status: 401, message: 'Unauthorized: Missing or invalid JWT authentication credentials' };
  }

  const userId = decoded.userId;

  if (!workflowId) {
    throw { status: 400, message: 'Bad Request: Missing workflow_id' };
  }

  // 1. Verify workflow exists
  const workflow = await getWorkflowOrg(workflowId);
  if (!workflow) {
    throw { status: 404, message: 'Workflow not found' };
  }

  // 2. Layer 1 + Layer 2 Security: Verify caller belongs to workflow's org with owner or editor role
  const membership = await getOrgMembership(userId, workflow.org_id);
  if (!membership) {
    throw { status: 403, message: 'Access Denied: You do not belong to the organization owning this workflow' };
  }

  if (membership.role === 'viewer') {
    throw { status: 403, message: 'Forbidden: Viewers are not authorized to trigger workflow runs' };
  }

  // 3. Quota Check (WITHOUT double incrementing): Verify org quota is not exhausted
  const quotaCheck = await checkQuota(workflow.org_id);
  if (!quotaCheck.allowed) {
    throw { status: 429, message: `Quota Exceeded: Organization execution limit reached (${quotaCheck.used}/${quotaCheck.limit})` };
  }

  // 4. Create workflow_run
  const runInsert = await pool.query(
    `INSERT INTO workflow_runs (workflow_id, org_id, triggered_by, trigger_type, status)
     VALUES ($1, $2, $3, 'manual', 'pending') RETURNING id`,
    [workflowId, workflow.org_id, userId]
  );
  const runId = runInsert.rows[0].id;

  // 5. Execute engine asynchronously
  executeWorkflow(runId).catch(err => {
    console.error(`Workflow execution background error for run ${runId}:`, err);
  });

  return {
    workflow_run_id: runId,
    status: 'running',
    message: 'Workflow run successfully triggered'
  };
}
