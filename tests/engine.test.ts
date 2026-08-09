if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'thisisasecretkeyforjwtverificationthatisatleast32chars';
}

async function runEngineTests() {
  console.log('⚙️ Running Phase 5 & 6 — Workflow Execution Engine & Approval Tests...\n');
  const { handleTriggerWorkflowRun } = await import('../backend/actions/triggerWorkflow');
  const { handleApproveStep } = await import('../backend/actions/approveStep');
  const { handleWebhookTrigger } = await import('../backend/webhooks/triggerWebhook');
  const { pool } = await import('../backend/auth/membership');
  const { AUTH_TOKENS } = await import('../backend/auth/jwt');


  const DEMO_WORKFLOW_ID = 'a1111111-1111-1111-1111-111111111111';
  const DEMO_WEBHOOK_TRIGGER_ID = 'e1111111-0000-0000-0000-000000000002';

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
    // Test 1: Trigger Workflow via Action Handler
    // ----------------------------------------------------
    console.log('▶️ Test 1: Triggering workflow run as Alice via Bearer JWT...');
    const triggerRes = await handleTriggerWorkflowRun({ workflow_id: DEMO_WORKFLOW_ID }, `Bearer ${AUTH_TOKENS.alice}`);
    assert(!!triggerRes.workflow_run_id, `Workflow run created with ID: ${triggerRes.workflow_run_id}`);

    const runId = triggerRes.workflow_run_id;

    // Helper to poll for status
    async function waitForStatus(expected: string, timeoutMs = 12000) {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const check = await pool.query(`SELECT status FROM workflow_runs WHERE id = $1`, [runId]);
        if (check.rows[0]?.status === expected) return true;
        await new Promise(r => setTimeout(r, 200));
      }
      return false;
    }

    // Wait for engine to pause at approval gate
    await waitForStatus('paused');

    // ----------------------------------------------------
    // Test 2: Verify Step Runs Progress
    // ----------------------------------------------------
    const runCheck = await pool.query(`SELECT status FROM workflow_runs WHERE id = $1`, [runId]);
    assert(runCheck.rows[0]?.status === 'paused', "Workflow run status reached 'paused' at approval gate");


    const stepsCheck = await pool.query(
      `SELECT step_order, step_type, status FROM step_runs WHERE workflow_run_id = $1 ORDER BY step_order`,
      [runId]
    );

    assert(stepsCheck.rows.length === 4, `4 step runs created`);
    assert(stepsCheck.rows[0]?.status === 'completed', `Step 1 (llm_call) is completed`);
    assert(stepsCheck.rows[1]?.status === 'completed', `Step 2 (http_request) is completed`);
    assert(stepsCheck.rows[2]?.status === 'completed', `Step 3 (conditional_branch) is completed`);
    assert(stepsCheck.rows[3]?.status === 'paused', `Step 4 (approval_gate) is paused`);

    // ----------------------------------------------------
    // Test 3: Unauthorized Bob Approval Attempt (Layer 2 Security Block)
    // ----------------------------------------------------
    const pausedStepId = (await pool.query(
      `SELECT id FROM step_runs WHERE workflow_run_id = $1 AND status = 'paused'`,
      [runId]
    )).rows[0]?.id;

    console.log('\n▶️ Test 3: Bob (Viewer JWT) attempting to approve...');
    try {
      await handleApproveStep({ step_run_id: pausedStepId, action: 'approve' }, `Bearer ${AUTH_TOKENS.bob}`);
      assert(false, "Bob approval should have failed");
    } catch (err: any) {
      assert(err.status === 403, "Bob (Viewer JWT) approval blocked with 403 Forbidden");
    }

    // ----------------------------------------------------
    // Test 4: Cross-Org Charlie Approval Attempt (Layer 2 Security Block)
    // ----------------------------------------------------
    console.log('\n▶️ Test 4: Charlie (Org B Owner JWT) attempting to approve Org A step...');
    try {
      await handleApproveStep({ step_run_id: pausedStepId, action: 'approve' }, `Bearer ${AUTH_TOKENS.charlie}`);
      assert(false, "Charlie approval should have failed");
    } catch (err: any) {
      assert(err.status === 403, "Charlie cross-org approval blocked with 403 Forbidden");
    }

    // ----------------------------------------------------
    // Test 5: Authorized Alice Approval (Resume Execution)
    // ----------------------------------------------------
    console.log('\n▶️ Test 5: Alice (Org A Owner JWT) approving step...');
    const approveRes = await handleApproveStep({ step_run_id: pausedStepId, action: 'approve' }, `Bearer ${AUTH_TOKENS.alice}`);
    assert(approveRes.success === true, "Alice approval action succeeded");

    // Wait for remaining DB write step to complete
    await waitForStatus('completed');

    const finalRunCheck = await pool.query(`SELECT status FROM workflow_runs WHERE id = $1`, [runId]);
    assert(finalRunCheck.rows[0]?.status === 'completed', "Workflow run status reached 'completed'");

    const dbWriteCheck = await pool.query(`SELECT * FROM db_write_records WHERE workflow_run_id = $1`, [runId]);
    assert(dbWriteCheck.rows.length > 0, "DB Write step inserted record into db_write_records table");

    // ----------------------------------------------------
    // Test 6: Webhook Trigger Secret Security
    // ----------------------------------------------------
    console.log('\n▶️ Test 6: Testing Webhook trigger secret security...');
    try {
      await handleWebhookTrigger(DEMO_WEBHOOK_TRIGGER_ID, 'Bearer invalid_secret_token');
      assert(false, "Webhook invalid secret should have failed");
    } catch (err: any) {
      assert(err.status === 401, "Webhook invalid secret token blocked with 401 Unauthorized");
    }

    const webhookRes = await handleWebhookTrigger(DEMO_WEBHOOK_TRIGGER_ID, 'Bearer whsec_orga_live_9f8a3b2c1d4e5f');
    assert(!!webhookRes.workflow_run_id, "Valid Bearer secret token triggered webhook execution successfully");

  } catch (err: any) {
    console.error("Test Exception:", err);
    failed++;
  } finally {
    console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
    process.exit(failed > 0 ? 1 : 0);
  }
}

runEngineTests();
