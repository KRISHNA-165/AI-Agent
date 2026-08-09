import { NextResponse } from 'next/server';
import { handleApproveStep } from '@backend/actions/approveStep';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const authHeader = req.headers.get('authorization') || undefined;

    const result = await handleApproveStep(body, authHeader);
    return NextResponse.json(result);
  } catch (err: any) {
    console.error('Action approveStep error:', err);
    return NextResponse.json(
      { message: err.message || 'Internal Server Error' },
      { status: err.status || 500 }
    );
  }
}
