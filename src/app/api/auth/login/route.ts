import { NextResponse } from 'next/server';
import { pool } from '@backend/auth/membership';
import { generateHasuraJWT } from '@backend/auth/jwt';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const persona = (body.persona || '').toLowerCase();
    const password = body.password;

    // Standard credential validation
    const validUsers: Record<string, { userId: string; name: string }> = {
      alice: { userId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', name: 'Alice (Org A Owner)' },
      bob: { userId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', name: 'Bob (Org A Viewer)' },
      charlie: { userId: 'cccccccc-cccc-cccc-cccc-cccccccccccc', name: 'Charlie (Org B Owner)' }
    };

    const targetUser = validUsers[persona];
    if (!targetUser || password !== 'password123') {
      return NextResponse.json({ message: 'Invalid email/persona or password credentials' }, { status: 401 });
    }

    // Query database org_members table to determine authoritative organization role
    const memberRes = await pool.query(
      `SELECT org_id, role FROM org_members WHERE user_id = $1`,
      [targetUser.userId]
    );

    if (!memberRes.rows.length) {
      return NextResponse.json({ message: 'User membership record not found' }, { status: 403 });
    }

    const role = memberRes.rows[0].role;
    const token = generateHasuraJWT(targetUser.userId, role, targetUser.name);

    return NextResponse.json({
      success: true,
      persona,
      user_id: targetUser.userId,
      role,
      token
    });
  } catch (err: any) {
    return NextResponse.json({ message: err.message || 'Authentication error' }, { status: 500 });
  }
}
