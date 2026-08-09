import { NextResponse } from 'next/server';
import { pool } from '@backend/auth/membership';
import { executeWorkflow } from '@backend/engine/executeWorkflow';

// POST /api/triggers/db-event
// Called by Hasura Event Trigger when a row is inserted into db_write_records.
// Looks up workflow_triggers of type 'db_event' linked to the affected workflow and starts a new run.
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const event = body.event;
    const row = event?.data?.new;
    const tableName: string = body.table?.name || 'db_write_records';

    if (!row) {
      return NextResponse.json({ error: 'Invalid event payload' }, { status: 400 });
    }

    console.log(`[DB EVENT] Row inserted into ${tableName}:`, row);

    // Find all db_event triggers watching this table
    const triggersRes = await pool.query(
      `SELECT wt.id, wt.workflow_id, wt.config, w.org_id, w.is_active
       FROM workflow_triggers wt
       JOIN workflows w ON w.id = wt.workflow_id
       WHERE wt.trigger_type = 'db_event'
         AND w.is_active = true
         AND (wt.config->>'watched_table' = $1 OR wt.config->>'watched_table' IS NULL)`,
      [tableName]
    );

    if (!triggersRes.rows.length) {
      console.log(`[DB EVENT] No db_event triggers registered for table ${tableName}`);
      return NextResponse.json({ success: true, message: 'No triggers matched', runs_fired: [] });
    }

    const firedRuns: string[] = [];

    for (const trigger of triggersRes.rows) {
      // Check quota
      const orgRes = await pool.query(
        `SELECT quota_limit, quota_used FROM organizations WHERE id = $1`,
        [trigger.org_id]
      );
      const org = orgRes.rows[0];
      if (org && org.quota_used >= org.quota_limit) {
        console.warn(`[DB EVENT] Org ${trigger.org_id} quota exceeded, skipping run`);
        continue;
      }

      // Create a workflow run
      const runRes = await pool.query(
        `INSERT INTO workflow_runs (workflow_id, org_id, trigger_type, status, triggered_by)
         VALUES ($1, $2, 'db_event', 'pending', NULL) RETURNING id`,
        [trigger.workflow_id, trigger.org_id]
      );
      const runId = runRes.rows[0].id;

      console.log(`[DB EVENT] Firing workflow ${trigger.workflow_id} (run: ${runId}) via trigger ${trigger.id}`);

      // Fire asynchronously
      executeWorkflow(runId, 1, { db_event_row: row }).catch(err => {
        console.error(`[DB EVENT] Workflow run ${runId} failed:`, err);
      });

      firedRuns.push(runId);
    }

    return NextResponse.json({
      success: true,
      table: tableName,
      triggers_matched: triggersRes.rows.length,
      runs_fired: firedRuns
    });
  } catch (err: any) {
    console.error('[DB EVENT TRIGGER] Error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
