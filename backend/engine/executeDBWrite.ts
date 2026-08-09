import { pool } from '../auth/membership';

export async function executeDBWrite(config: any, contextInput: any, runId: string, stepId: string) {
  const payload = config.mapping ? { mapping: config.mapping, context: contextInput } : contextInput;

  const result = await pool.query(
    `INSERT INTO db_write_records (workflow_run_id, step_id, payload) VALUES ($1, $2, $3) RETURNING id, created_at`,
    [runId, stepId, JSON.stringify(payload)]
  );

  return {
    output: {
      success: true,
      record_id: result.rows[0].id,
      table: config.table || 'db_write_records',
      saved_at: result.rows[0].created_at,
      payload
    },
    attempts: 1
  };
}
