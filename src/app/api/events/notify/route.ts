import { NextResponse } from 'next/server';
import { pool } from '@backend/auth/membership';

// This endpoint is called by Hasura Event Trigger when a row is inserted into the notifications table.
// It delivers the notification to the configured channel (Slack webhook, webhook.site, etc.)
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const event = body.event;
    const row = event?.data?.new;

    if (!row) {
      return NextResponse.json({ error: 'Invalid event payload' }, { status: 400 });
    }

    const { id: notificationId, channel, message, payload } = row;

    // Resolve delivery endpoint: SLACK_WEBHOOK_URL or NOTIFY_WEBHOOK_URL
    const deliveryUrl = process.env.SLACK_WEBHOOK_URL || process.env.NOTIFY_WEBHOOK_URL;

    let delivered = false;
    let error: string | null = null;

    if (!deliveryUrl) {
      console.warn(`[NOTIFY EVENT] No delivery URL configured (set SLACK_WEBHOOK_URL or NOTIFY_WEBHOOK_URL). Notification ${notificationId} recorded but not delivered.`);
      error = 'Delivery URL not configured';
    } else {
      try {
        // Send to Slack/webhook.site
        const res = await fetch(deliveryUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: `🤖 *AI Workflow Notification*\n📢 Channel: ${channel.toUpperCase()}\n💬 Message: ${message}`,
            attachments: [
              {
                color: '#6366f1',
                fields: [
                  { title: 'Notification ID', value: notificationId, short: true },
                  { title: 'Workflow Run', value: payload?.workflow_run_id || 'N/A', short: true },
                  { title: 'Triggered At', value: payload?.triggered_at || new Date().toISOString(), short: false }
                ]
              }
            ]
          })
        });

        if (res.ok) {
          delivered = true;
          console.log(`✅ [NOTIFY EVENT] Notification ${notificationId} delivered to ${deliveryUrl}`);
        } else {
          const text = await res.text();
          error = `Delivery failed: ${res.status} ${text}`;
          console.error(`❌ [NOTIFY EVENT] Delivery failed for ${notificationId}: ${error}`);
        }
      } catch (fetchErr: any) {
        error = fetchErr.message;
        console.error(`❌ [NOTIFY EVENT] Network error for ${notificationId}: ${error}`);
      }
    }

    // Update notification delivery status in database
    await pool.query(
      `UPDATE notifications SET delivered = $1, delivered_at = $2, error = $3 WHERE id = $4`,
      [delivered, delivered ? new Date().toISOString() : null, error, notificationId]
    );

    return NextResponse.json({ success: true, delivered, notification_id: notificationId });
  } catch (err: any) {
    console.error('[NOTIFY EVENT] Handler error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
