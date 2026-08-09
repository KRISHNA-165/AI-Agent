const { handleTriggerWorkflowRun } = require('../backend/actions/triggerWorkflow');
const { handleApproveStep } = require('../backend/actions/approveStep');
const { handleWebhookTrigger } = require('../backend/webhooks/triggerWebhook');
const { pool } = require('../backend/auth/membership');

async function runEngineTests() {
  console.log('⚙️ Running Phase 5 & 6 — Workflow Execution Engine & Approval Tests...\n');

  const ALICE_USER_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; // Org A Owner
  const BOB_USER_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';   // Org A Viewer
  const CHARLIE_USER_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';// Org B Owner
  const DEMO_WORKFLOW_ID = 'a1111111-1111-1111-1111-111111111111'; // Org A Demo Workflow
  const DEMO_WEBHOOK_TRIGGER_ID = 'e1111111-0000-0000-0000-000000000002';

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✅ PASS: ${message}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${message}`);
      failed++;
    }
  }

  try {
    // Test 1: Trigger workflow run as Alice (Org A Owner)
    console.log('▶️ Test 1: Triggering workflow run as Alice...');
    const triggerRes = await handleTriggerWorkflowRun({
      workflow_id: DEMO_WORKFLOW_ID,
      session_variables: { 'x-hasura-user-id': ALICE_USER_ID, 'x-hasura-role': 'owner' }
    });
    const runId = triggerRes.workflow_run_id;
    assert(Boolean(runId), `Workflow run created with ID: ${runId}`);

    // Wait 2.5 seconds for engine steps to execute up to approval gate
    await new Promise(r => setTimeout(r, 2500));

    // Test 2: Verify run status is 'paused' and step 4 is 'paused'
    const runCheck = await pool.query(`SELECT status FROM workflow_runs WHERE id = $1`, [runId]);
    assert(runCheck.rows[0]?.status === 'paused', `Workflow run status is 'paused' at approval gate`);

    const stepRunsCheck = await pool.query(
      `SELECT id, step_type, status FROM step_runs WHERE workflow_run_id = $1 ORDER BY step_order ASC`,
      [runId]
    );
    const stepRuns = stepRunsCheck.rows;
    assert(stepRuns.length >= 4, `4 step runs created`);
    assert(stepRuns[0]?.status === 'completed', `Step 1 (llm_call) is completed`);
    assert(stepRuns[1]?.status === 'completed', `Step 2 (http_request) is completed`);
    assert(stepRuns[2]?.status === 'completed', `Step 3 (conditional_branch) is completed`);
    assert(stepRuns[3]?.status === 'paused', `Step 4 (approval_gate) is paused`);

    const approvalStepRunId = stepRuns[3].id;

    // Test 3: Bob (Viewer) attempts to approve -> DENIED
    console.log('▶️ Test 3: Bob (Viewer) attempting to approve...');
    try {
      await handleApproveStep({
        step_run_id: approvalStepRunId,
        action: 'approve',
        session_variables: { 'x-hasura-user-id': BOB_USER_ID, 'x-hasura-role': 'viewer' }
      });
      assert(false, 'Bob (Viewer) approval succeeded (FAIL)');
    } catch (err) {
      assert(err.status === 403, 'Bob (Viewer) approval blocked with 403 Forbidden');
    }

    // Test 4: Charlie (Org B Owner) attempts to approve Org A step -> DENIED
    console.log('▶️ Test 4: Charlie (Org B Owner) attempting to approve Org A step...');
    try {
      await handleApproveStep({
        step_run_id: approvalStepRunId,
        action: 'approve',
        session_variables: { 'x-hasura-user-id': CHARLIE_USER_ID, 'x-hasura-role': 'owner' }
      });
      assert(false, 'Charlie cross-org approval succeeded (FAIL)');
    } catch (err) {
      assert(err.status === 403, 'Charlie cross-org approval blocked with 403 Forbidden');
    }

    // Test 5: Alice (Org A Owner) approves step -> RESUMES & COMPLETES WORKFLOW
    console.log('▶️ Test 5: Alice (Org A Owner) approving step...');
    const approveRes = await handleApproveStep({
      step_run_id: approvalStepRunId,
      action: 'approve',
      session_variables: { 'x-hasura-user-id': ALICE_USER_ID, 'x-hasura-role': 'owner' }
    });
    assert(approveRes.success === true, 'Alice approval action succeeded');

    // Wait 1.5 seconds for engine to finish Step 5 (db_write)
    await new Promise(r => setTimeout(r, 1500));

    const finalRunCheck = await pool.query(`SELECT status FROM workflow_runs WHERE id = $1`, [runId]);
    assert(finalRunCheck.rows[0]?.status === 'completed', `Workflow run status is 'completed'`);

    const dbRecordsCheck = await pool.query(
      `SELECT id FROM db_write_records WHERE workflow_run_id = $1`,
      [runId]
    );
    assert(dbRecordsCheck.rows.length > 0, `DB Write step inserted record into db_write_records table`);

    // Test 6: Webhook trigger security & execution
    console.log('▶️ Test 6: Testing Webhook trigger secret security...');
    try {
      await handleWebhookTrigger(DEMO_WEBHOOK_TRIGGER_ID, 'Bearer invalid-token');
      assert(false, 'Webhook with invalid token succeeded (FAIL)');
    } catch (err) {
      assert(err.status === 401, 'Webhook invalid secret token blocked with 401 Unauthorized');
    }

    const webhookRes = await handleWebhookTrigger(DEMO_WEBHOOK_TRIGGER_ID, 'Bearer whsec_orga_live_9f8a3b2c1d4e5f');
    assert(Boolean(webhookRes.workflow_run_id), 'Valid Bearer secret token triggered webhook execution successfully');

  } catch (err) {
    console.error('Engine test unhandled error:', err);
    failed++;
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

if (require.main === module) {
  runEngineTests();
}
