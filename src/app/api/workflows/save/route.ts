import { NextResponse } from 'next/server';
import { verifyAndDecodeJWT } from '@backend/auth/jwt';
import { pool, getWorkflowOrg, getOrgMembership } from '@backend/auth/membership';

const HASURA_GRAPHQL_ENDPOINT = process.env.HASURA_GRAPHQL_ENDPOINT || 'http://localhost:8080/v1/graphql';

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const decoded = verifyAndDecodeJWT(authHeader || undefined);

    if (!decoded) {
      return NextResponse.json({ message: 'Unauthorized: Invalid authentication JWT' }, { status: 401 });
    }

    const body = await req.json();
    const { workflow_id, steps } = body;

    if (!workflow_id || !Array.isArray(steps)) {
      return NextResponse.json({ message: 'Missing workflow_id or steps array' }, { status: 400 });
    }

    // 1. Verify workflow exists
    const workflow = await getWorkflowOrg(workflow_id);
    if (!workflow) {
      return NextResponse.json({ message: 'Workflow not found' }, { status: 404 });
    }

    // 2. Verify caller belongs to org with owner or editor role
    const membership = await getOrgMembership(decoded.userId, workflow.org_id);
    if (!membership) {
      return NextResponse.json({ message: 'Access Denied: You do not belong to this organization' }, { status: 403 });
    }

    if (membership.role === 'viewer') {
      return NextResponse.json({ message: 'Forbidden: Viewers cannot edit workflows' }, { status: 403 });
    }

    // 3. LAYER 2 GATED STEP SECURITY: Only Organization Owners can add or configure db_write or notify steps
    const hasGatedSteps = steps.some((s: any) => s.type === 'db_write' || s.type === 'notify');
    if (hasGatedSteps && membership.role !== 'owner') {
      return NextResponse.json(
        { message: 'Forbidden: Only Organization Owners can add or configure DB Write and Notify step nodes' },
        { status: 403 }
      );
    }

    // 4. Save steps using HASURA GRAPHQL MUTATIONS (Evaluated against Hasura Layer 1 permissions!)
    // Step A: Delete old steps via Hasura GraphQL Mutation
    const deleteRes = await fetch(HASURA_GRAPHQL_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authHeader!
      },
      body: JSON.stringify({
        query: `
          mutation ClearWorkflowSteps($workflow_id: uuid!) {
            delete_workflow_steps(where: { workflow_id: { _eq: $workflow_id } }) {
              affected_rows
            }
          }
        `,
        variables: { workflow_id }
      })
    });

    const deleteJson = await deleteRes.json();
    if (deleteJson.errors) {
      return NextResponse.json({ message: deleteJson.errors[0].message }, { status: 400 });
    }

    // Step B: Insert new steps via Hasura GraphQL Mutation
    const objects = steps.map((s: any) => ({
      workflow_id,
      step_order: s.step_order,
      type: s.type,
      config: s.config || {}
    }));

    const insertRes = await fetch(HASURA_GRAPHQL_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authHeader!
      },
      body: JSON.stringify({
        query: `
          mutation InsertWorkflowSteps($objects: [workflow_steps_insert_input!]!) {
            insert_workflow_steps(objects: $objects) {
              affected_rows
            }
          }
        `,
        variables: { objects }
      })
    });

    const insertJson = await insertRes.json();
    if (insertJson.errors) {
      return NextResponse.json({ message: insertJson.errors[0].message }, { status: 400 });
    }

    return NextResponse.json({ success: true, message: 'Workflow pipeline steps updated successfully via Hasura GraphQL Mutations' });
  } catch (err: any) {
    return NextResponse.json({ message: err.message || 'Error saving workflow steps' }, { status: 500 });
  }
}
