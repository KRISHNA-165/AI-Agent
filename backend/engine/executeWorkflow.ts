import { pool } from '../auth/membership';
import { executeLLM } from './executeLLM';
import { executeHTTP } from './executeHTTP';
import { executeDBWrite } from './executeDBWrite';
import { executeNotify } from './executeNotify';
import { executeConditional } from './executeConditional';

export async function executeWorkflow(runId: string, startFromStepOrder: number = 1, initialInput: any = {}) {
  const runRes = await pool.query(
    `SELECT r.id, r.workflow_id, r.org_id, r.status FROM workflow_runs r WHERE r.id = $1`,
    [runId]
  );
  if (!runRes.rows.length) throw new Error(`Workflow run ${runId} not found`);
  const run = runRes.rows[0];

  await pool.query(
    `UPDATE workflow_runs SET status = 'running', started_at = COALESCE(started_at, NOW()) WHERE id = $1`,
    [runId]
  );

  const stepsRes = await pool.query(
    `SELECT id, step_order, type, config FROM workflow_steps WHERE workflow_id = $1 ORDER BY step_order ASC`,
    [run.workflow_id]
  );
  const steps = stepsRes.rows;

  let previousOutput: any = { ...initialInput };
  let currentStepIndex = 0;

  // Position index to startFromStepOrder
  if (startFromStepOrder > 1) {
    currentStepIndex = steps.findIndex(s => s.step_order >= startFromStepOrder);
    if (currentStepIndex === -1) currentStepIndex = steps.length;

    // Fetch previous step completed output
    const prevRunRes = await pool.query(
      `SELECT output FROM step_runs WHERE workflow_run_id = $1 AND status = 'completed' ORDER BY step_order DESC LIMIT 1`,
      [runId]
    );
    if (prevRunRes.rows.length) {
      previousOutput = prevRunRes.rows[0].output;
    }
  }

  while (currentStepIndex < steps.length) {
    const step = steps[currentStepIndex];

    // Ensure step_run row exists
    let stepRunRes = await pool.query(
      `SELECT id, status, attempt_count FROM step_runs WHERE workflow_run_id = $1 AND step_id = $2`,
      [runId, step.id]
    );

    let stepRunId = stepRunRes.rows[0]?.id;
    if (!stepRunId) {
      const initStepRun = await pool.query(
        `INSERT INTO step_runs (workflow_run_id, step_id, step_order, step_type, status, input)
         VALUES ($1, $2, $3, $4, 'pending', $5) RETURNING id`,
        [runId, step.id, step.step_order, step.type, JSON.stringify(previousOutput)]
      );
      stepRunId = initStepRun.rows[0].id;
    }

    // Handle approval_gate step -> Pause cleanly
    if (step.type === 'approval_gate') {
      await pool.query(
        `UPDATE step_runs SET status = 'paused', started_at = NOW(), attempt_count = COALESCE(attempt_count, 0) + 1, input = $1 WHERE id = $2`,
        [JSON.stringify(previousOutput), stepRunId]
      );
      await pool.query(
        `UPDATE workflow_runs SET status = 'paused' WHERE id = $1`,
        [runId]
      );
      console.log(`⏸ Workflow run ${runId} PAUSED at approval_gate step ${step.id}`);
      return { status: 'paused', step_run_id: stepRunId, paused_at_step: step.step_order };
    }

    // Mark step as running
    await pool.query(
      `UPDATE step_runs SET status = 'running', started_at = NOW(), attempt_count = attempt_count + 1 WHERE id = $1`,
      [stepRunId]
    );

    try {
      let stepResult: { output: any; attempts: number };

      switch (step.type) {
        case 'llm_call':
          stepResult = await executeLLM(step.config, previousOutput);
          break;
        case 'http_request':
          stepResult = await executeHTTP(step.config, previousOutput);
          break;
        case 'db_write':
          stepResult = await executeDBWrite(step.config, previousOutput, runId, step.id);
          break;
        case 'notify':
          stepResult = await executeNotify(step.config, previousOutput, runId, stepRunId);
          break;
        case 'conditional_branch':
          stepResult = await executeConditional(step.config, previousOutput);
          break;
        default:
          throw new Error(`Unknown step type: ${step.type}`);
      }

      previousOutput = stepResult.output;

      // Mark step as completed
      await pool.query(
        `UPDATE step_runs SET status = 'completed', output = $1, completed_at = NOW(), attempt_count = $2 WHERE id = $3`,
        [JSON.stringify(previousOutput), stepResult.attempts || 1, stepRunId]
      );

      // Real If/Else Branch Jump Navigation
      if (step.type === 'conditional_branch' && previousOutput?.target_step_order) {
        const targetOrder = Number(previousOutput.target_step_order);
        const targetIdx = steps.findIndex(s => s.step_order === targetOrder);

        if (targetIdx !== -1 && targetIdx > currentStepIndex) {
          // Mark intermediate steps as skipped
          for (let skipIdx = currentStepIndex + 1; skipIdx < targetIdx; skipIdx++) {
            const skipStep = steps[skipIdx];
            await pool.query(
              `INSERT INTO step_runs (workflow_run_id, step_id, step_order, step_type, status, input, output)
               VALUES ($1, $2, $3, $4, 'skipped', '{}'::jsonb, '{"skipped_by_branch": true}'::jsonb)
               ON CONFLICT DO NOTHING`,
              [runId, skipStep.id, skipStep.step_order, skipStep.type]
            );
          }
          currentStepIndex = targetIdx;
          continue;
        }
      }

      currentStepIndex++;

    } catch (err: any) {
      const errorMsg = err.message || String(err);
      await pool.query(
        `UPDATE step_runs SET status = 'failed', error = $1, completed_at = NOW() WHERE id = $2`,
        [errorMsg, stepRunId]
      );
      await pool.query(
        `UPDATE workflow_runs SET status = 'failed', error = $1, completed_at = NOW() WHERE id = $2`,
        [errorMsg, runId]
      );
      return { status: 'failed', error: errorMsg, failed_step_id: stepRunId };
    }
  }

  // Single Quota Increment Model: Increments quota_used strictly ONCE on successful completion
  await pool.query(
    `UPDATE workflow_runs SET status = 'completed', completed_at = NOW() WHERE id = $1`,
    [runId]
  );
  await pool.query(
    `UPDATE organizations SET quota_used = quota_used + 1 WHERE id = $1`,
    [run.org_id]
  );

  console.log(`✅ Workflow run ${runId} COMPLETED successfully!`);
  return { status: 'completed', run_id: runId };
}
