import { NextResponse } from 'next/server';
import { handleTriggerWorkflowRun } from '@backend/actions/triggerWorkflow';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const authHeader = req.headers.get('authorization') || undefined;

    const result = await handleTriggerWorkflowRun(body, authHeader);
    return NextResponse.json(result);
  } catch (err: any) {
    console.error('Action triggerWorkflow error:', err);
    return NextResponse.json(
      { message: err.message || 'Internal Server Error' },
      { status: err.status || 500 }
    );
  }
}
