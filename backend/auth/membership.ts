import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://postgres:postgrespassword@localhost:5432/ai_workflow_db'
});

export interface OrgMember {
  id: string;
  org_id: string;
  user_id: string;
  role: 'owner' | 'editor' | 'viewer';
}

export async function getOrgMembership(userId: string, orgId: string): Promise<OrgMember | null> {
  const result = await pool.query<OrgMember>(
    `SELECT id, org_id, user_id, role FROM org_members WHERE user_id = $1 AND org_id = $2`,
    [userId, orgId]
  );
  return result.rows[0] || null;
}

export async function getWorkflowOrg(workflowId: string): Promise<{ id: string; org_id: string; is_active: boolean } | null> {
  const result = await pool.query<{ id: string; org_id: string; is_active: boolean }>(
    `SELECT id, org_id, is_active FROM workflows WHERE id = $1`,
    [workflowId]
  );
  return result.rows[0] || null;
}

// Single Quota Check (Does NOT increment. Increment happens strictly once on run completion)
export async function checkQuota(orgId: string): Promise<{ allowed: boolean; used: number; limit: number }> {
  const res = await pool.query<{ quota_limit: number; quota_used: number }>(
    `SELECT quota_limit, quota_used FROM organizations WHERE id = $1`,
    [orgId]
  );
  if (!res.rows.length) return { allowed: false, used: 0, limit: 0 };
  const { quota_limit, quota_used } = res.rows[0];
  if (quota_used >= quota_limit) {
    return { allowed: false, used: quota_used, limit: quota_limit };
  }
  return { allowed: true, used: quota_used, limit: quota_limit };
}

export { pool };
