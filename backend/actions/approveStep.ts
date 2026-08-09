import { pool, getOrgMembership } from '../auth/membership';
import { executeWorkflow } from '../engine/executeWorkflow';
import { verifyAndDecodeJWT } from '../auth/jwt';

export async function handleApproveStep(reqBody: any, authHeader?: string) {
  const stepRunId = reqBody.input?.step_run_id || reqBody.step_run_id;
  const action = (reqBody.input?.action || reqBody.action || 'approve').toLowerCase();

  if (!authHeader) {
    throw { status: 401, message: 'Unauthorized: Missing Authorization header' };
  }

  const decoded = verifyAndDecodeJWT(authHeader);
  if (!decoded || !decoded.userId) {
    throw { status: 401, message: 'Unauthorized: Missing or invalid JWT authentication credentials' };
  }

  const userId = decoded.userId;

  if (!stepRunId) {
    throw { status: 400, message: 'Bad Request: Missing step_run_id' };
  }

  // 1. Fetch step_run, workflow_run, and org_id
  const stepRunRes = await pool.query(
    `SELECT sr.id, sr.workflow_run_id, sr.step_order, sr.status, wr.org_id, wr.workflow_id
     FROM step_runs sr
     JOIN workflow_runs wr ON sr.workflow_run_id = wr.id
     WHERE sr.id = $1`,
    [stepRunId]
  );

  if (!stepRunRes.rows.length) {
    throw { status: 404, message: 'Step run not found' };
  }

  const stepRun = stepRunRes.rows[0];

  // 2. Verify step is currently paused
  if (stepRun.status !== 'paused') {
    throw { status: 400, message: `Cannot approve step: current step status is '${stepRun.status}', expected 'paused'` };
  }

  // 3. Layer 2 Security: Verify approver belongs to org with owner or editor role
  const membership = await getOrgMembership(userId, stepRun.org_id);
  if (!membership) {
    throw { status: 403, message: 'Access Denied: You do not belong to the organization owning this workflow run' };
  }

  if (membership.role === 'viewer') {
    throw { status: 403, message: 'Forbidden: Viewers are not authorized to approve workflow step gates' };
  }

  if (action === 'reject') {
    await pool.query(
      `UPDATE step_runs SET status = 'failed', error = 'Step rejected by approver', completed_at = NOW() WHERE id = $1`,
      [stepRunId]
    );
    await pool.query(
      `UPDATE workflow_runs SET status = 'failed', error = 'Workflow rejected at approval gate', completed_at = NOW() WHERE id = $1`,
      [stepRun.workflow_run_id]
    );
    return { success: true, status: 'rejected', message: 'Step rejected and workflow run terminated' };
  }

  // 4. Update step_run status to completed
  await pool.query(
    `UPDATE step_runs SET status = 'completed', attempt_count = GREATEST(attempt_count, 1), approved_by = $1, approved_at = NOW(), completed_at = NOW() WHERE id = $2`,
    [userId, stepRunId]
  );

  // 5. Update workflow_run status to running
  await pool.query(
    `UPDATE workflow_runs SET status = 'running' WHERE id = $1`,
    [stepRun.workflow_run_id]
  );

  // 6. Resume workflow execution starting from next step
  executeWorkflow(stepRun.workflow_run_id, stepRun.step_order + 1).catch(err => {
    console.error(`Error resuming workflow ${stepRun.workflow_run_id}:`, err);
  });

  return {
    success: true,
    status: 'resumed',
    message: 'Step approved successfully. Workflow execution resumed.'
  };
}
