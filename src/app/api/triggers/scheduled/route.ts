import { NextResponse } from 'next/server';
import { pool } from '@backend/auth/membership';
import { executeWorkflow } from '@backend/engine/executeWorkflow';

// POST /api/triggers/scheduled
// Called by the cron runner (scripts/cron-runner.js) every minute.
// Finds all scheduled triggers whose cron expression matches the current minute and fires them.
export async function POST(req: Request) {
  try {
    // Validate CRON_SECRET if configured — prevents unauthorized trigger invocation
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret) {
      const authHeader = req.headers.get('authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (token !== cronSecret) {
        return NextResponse.json(
          { error: 'Unauthorized: invalid or missing CRON_SECRET' },
          { status: 401 }
        );
      }
    }

    // Find all scheduled workflow triggers
    const triggersRes = await pool.query(
      `SELECT wt.id, wt.workflow_id, wt.config, w.org_id, w.is_active
       FROM workflow_triggers wt
       JOIN workflows w ON w.id = wt.workflow_id
       WHERE wt.trigger_type = 'scheduled' AND w.is_active = true`
    );

    const now = new Date();
    const firedRuns: string[] = [];
    const skipped: string[] = [];

    for (const trigger of triggersRes.rows) {
      const config = trigger.config || {};
      const cronExpr: string = config.cron_expression || '';

      // Simple cron matching: match minute + hour (HH:MM format in config.run_at)
      // Production would use a proper cron library like 'cron-parser'
      const shouldFire = matchesCron(cronExpr, now);

      if (!shouldFire) {
        skipped.push(trigger.id);
        continue;
      }

      // Create a workflow run
      const runRes = await pool.query(
        `INSERT INTO workflow_runs (workflow_id, org_id, trigger_type, status, triggered_by)
         VALUES ($1, $2, 'scheduled', 'pending', NULL) RETURNING id`,
        [trigger.workflow_id, trigger.org_id]
      );
      const runId = runRes.rows[0].id;

      // Check quota
      const orgRes = await pool.query(
        `SELECT quota_limit, quota_used FROM organizations WHERE id = $1`,
        [trigger.org_id]
      );
      const org = orgRes.rows[0];
      if (org && org.quota_used >= org.quota_limit) {
        await pool.query(
          `UPDATE workflow_runs SET status = 'failed', error = 'Organization quota exceeded', completed_at = NOW() WHERE id = $1`,
          [runId]
        );
        console.warn(`[SCHEDULED] Org ${trigger.org_id} quota exceeded, skipping run`);
        continue;
      }

      // Fire the workflow
      console.log(`[SCHEDULED] Firing workflow ${trigger.workflow_id} for trigger ${trigger.id}`);
      executeWorkflow(runId).catch(err => {
        console.error(`[SCHEDULED] Workflow run ${runId} failed:`, err);
      });

      firedRuns.push(runId);
    }

    return NextResponse.json({
      checked_at: now.toISOString(),
      triggers_checked: triggersRes.rows.length,
      runs_fired: firedRuns,
      skipped_count: skipped.length
    });
  } catch (err: any) {
    console.error('[SCHEDULED TRIGGER] Error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// Simple cron expression matcher for minute-level precision.
// Supports: "* * * * *", "30 * * * *", "0 9 * * *", etc.
function matchesCron(expr: string, date: Date): boolean {
  if (!expr || expr === 'always') return true;

  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return false;

  const [minuteExpr, hourExpr, domExpr, monthExpr, dowExpr] = parts;

  function matches(expr: string, value: number): boolean {
    if (expr === '*') return true;
    if (expr.includes('/')) {
      const [, step] = expr.split('/');
      return value % parseInt(step) === 0;
    }
    return parseInt(expr) === value;
  }

  return (
    matches(minuteExpr, date.getMinutes()) &&
    matches(hourExpr, date.getHours()) &&
    matches(domExpr, date.getDate()) &&
    matches(monthExpr, date.getMonth() + 1) &&
    matches(dowExpr, date.getDay())
  );
}
