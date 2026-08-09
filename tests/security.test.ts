if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'thisisasecretkeyforjwtverificationthatisatleast32chars';
}

const HASURA_GRAPHQL_ENDPOINT = process.env.HASURA_GRAPHQL_ENDPOINT || 'http://localhost:8080/v1/graphql';

async function graphqlQuery(query: string, variables: any, token: string) {
  const res = await fetch(HASURA_GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ query, variables })
  });
  return await res.json();
}

async function runSecurityTests() {
  console.log('🔒 Running Priority 1 & 7 — Authentic JWT Security Baseline Tests...\n');
  const { AUTH_TOKENS } = await import('../backend/auth/jwt');


  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, message: string) {
    if (condition) {
      console.log(`  ✅ PASS: ${message}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${message}`);
      failed++;
    }
  }

  try {
    // ----------------------------------------------------
    // Test 1: Alice (Org A Owner) sees only Org A Workflows
    // ----------------------------------------------------
    const aliceRes = await graphqlQuery(
      `query { workflows { id name org_id } }`,
      {},
      AUTH_TOKENS.alice
    );
    const aliceWorkflows = aliceRes.data?.workflows || [];
    assert(
      aliceWorkflows.length > 0 && aliceWorkflows.every((w: any) => w.org_id === '11111111-1111-1111-1111-111111111111'),
      'Alice (Org A Owner JWT) sees only Org A workflows'
    );

    // ----------------------------------------------------
    // Test 2: Bob (Org A Viewer) sees only Org A Workflows
    // ----------------------------------------------------
    const bobRes = await graphqlQuery(
      `query { workflows { id name org_id } }`,
      {},
      AUTH_TOKENS.bob
    );
    const bobWorkflows = bobRes.data?.workflows || [];
    assert(
      bobWorkflows.length > 0 && bobWorkflows.every((w: any) => w.org_id === '11111111-1111-1111-1111-111111111111'),
      'Bob (Org A Viewer JWT) sees only Org A workflows'
    );

    // ----------------------------------------------------
    // Test 3: Charlie (Org B Owner) sees only Org B Workflows
    // ----------------------------------------------------
    const charlieRes = await graphqlQuery(
      `query { workflows { id name org_id } }`,
      {},
      AUTH_TOKENS.charlie
    );
    const charlieWorkflows = charlieRes.data?.workflows || [];
    assert(
      charlieWorkflows.length > 0 && charlieWorkflows.every((w: any) => w.org_id === '22222222-2222-2222-2222-222222222222'),
      'Charlie (Org B Owner JWT) sees only Org B workflows'
    );

    // ----------------------------------------------------
    // Test 4: Charlie attempts Direct ID Guessing on Org A Workflow
    // ----------------------------------------------------
    const directGuessRes = await graphqlQuery(
      `query DirectGuess($id: uuid!) { workflows_by_pk(id: $id) { id name org_id } }`,
      { id: 'a1111111-1111-1111-1111-111111111111' },
      AUTH_TOKENS.charlie
    );
    assert(
      directGuessRes.data?.workflows_by_pk === null,
      'Charlie direct ID guess on Org A workflow returns null (AIRTIGHT ISOLATION)'
    );

    // ----------------------------------------------------
    // Test 5: Bob (Viewer JWT) attempts to insert workflow step
    // ----------------------------------------------------
    const bobInsertRes = await graphqlQuery(
      `mutation InsertWorkflow($org_id: uuid!) {
        insert_workflows_one(object: { name: "Hacked Workflow", org_id: $org_id }) { id }
      }`,
      { org_id: '11111111-1111-1111-1111-111111111111' },
      AUTH_TOKENS.bob
    );
    assert(
      !!bobInsertRes.errors,
      'Bob (Viewer JWT) workflow creation mutation DENIED by Hasura role permissions'
    );

    // ----------------------------------------------------
    // Test 6: Alice (Owner JWT) creates workflow allowed
    // ----------------------------------------------------
    const aliceInsertRes = await graphqlQuery(
      `mutation InsertWorkflow($org_id: uuid!, $created_by: uuid!) {
        insert_workflows_one(object: { name: "Test Workflow by Alice", org_id: $org_id, created_by: $created_by }) { id }
      }`,
      {
        org_id: '11111111-1111-1111-1111-111111111111',
        created_by: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
      },
      AUTH_TOKENS.alice
    );

    if (aliceInsertRes.errors) {
      console.error('Alice Insert Error:', JSON.stringify(aliceInsertRes.errors, null, 2));
    }

    assert(
      !aliceInsertRes.errors && !!aliceInsertRes.data?.insert_workflows_one?.id,
      'Alice (Owner JWT) workflow creation mutation ALLOWED'
    );

  } catch (err: any) {
    console.error('Test Exception:', err);
    failed++;
  } finally {
    console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
    process.exit(failed > 0 ? 1 : 0);
  }
}

runSecurityTests();
