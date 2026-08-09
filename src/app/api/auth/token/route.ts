import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json(
    { message: 'GET unauthenticated token requests are disabled. Use POST /api/auth/login with valid credentials.' },
    { status: 405 }
  );
}
