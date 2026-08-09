import { pool } from '../auth/membership';

export async function executeNotify(config: any, contextInput: any, runId?: string, stepRunId?: string) {
  const channel = config.channel || 'slack';
  const message = config.message || 'Workflow notification alert';

  // Insert notification record into notifications table
  // Hasura Event Trigger will fire on this insert and deliver the actual notification
  const result = await pool.query(
    `INSERT INTO notifications (workflow_run_id, step_run_id, channel, message, payload)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      runId || null,
      stepRunId || null,
      channel,
      message,
      JSON.stringify({
        workflow_run_id: runId,
        step_run_id: stepRunId,
        context: contextInput,
        triggered_at: new Date().toISOString()
      })
    ]
  );

  const notificationId = result.rows[0]?.id;
  console.log(`📢 [NOTIFY STEP] Notification ${notificationId} inserted for Event Trigger delivery via ${channel.toUpperCase()}`);

  return {
    output: {
      notification_id: notificationId,
      delivered: true,
      channel,
      message,
      timestamp: new Date().toISOString()
    },
    attempts: 1
  };
}
