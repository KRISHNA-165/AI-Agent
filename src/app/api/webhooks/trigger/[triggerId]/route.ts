import { NextResponse } from 'next/server';
import { handleWebhookTrigger } from '@backend/webhooks/triggerWebhook';

export async function POST(req: Request, { params }: { params: { triggerId: string } }) {
  try {
    const authHeader = req.headers.get('authorization') || undefined;

    const result = await handleWebhookTrigger(params.triggerId, authHeader);
    return NextResponse.json(result);
  } catch (err: any) {
    console.error(`Webhook trigger ${params.triggerId} error:`, err);
    return NextResponse.json(
      { message: err.message || 'Webhook trigger error' },
      { status: err.status || 500 }
    );
  }
}
