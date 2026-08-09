const HASURA_ENDPOINT = process.env.HASURA_ENDPOINT || 'http://localhost:8080';
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET || 'myadminsecretkey';

async function hasuraMetadata(type, args) {
  const res = await fetch(`${HASURA_ENDPOINT}/v1/metadata`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': HASURA_ADMIN_SECRET
    },
    body: JSON.stringify({ type, args })
  });
  return await res.json();
}

async function setupActions() {
  console.log('⚡ Registering Hasura Actions...');

  // 1. Create Action Custom Types
  await hasuraMetadata('set_custom_types', {
    scalars: [],
    enums: [],
    input_objects: [
      {
        name: 'TriggerWorkflowInput',
        fields: [{ name: 'workflow_id', type: 'uuid!' }]
      },
      {
        name: 'ApproveStepInput',
        fields: [
          { name: 'step_run_id', type: 'uuid!' },
          { name: 'action', type: 'String' }
        ]
      }
    ],
    objects: [
      {
        name: 'TriggerWorkflowOutput',
        fields: [
          { name: 'workflow_run_id', type: 'uuid!' },
          { name: 'status', type: 'String!' },
          { name: 'message', type: 'String' }
        ]
      },
      {
        name: 'ApproveStepOutput',
        fields: [
          { name: 'success', type: 'Boolean!' },
          { name: 'status', type: 'String!' },
          { name: 'message', type: 'String' }
        ]
      }
    ]
  });

  // 2. Action: triggerWorkflowRun
  await hasuraMetadata('create_action', {
    name: 'triggerWorkflowRun',
    definition: {
      kind: 'synchronous',
      handler: 'http://host.docker.internal:3000/api/actions/trigger-workflow',
      forward_client_headers: true,
      arguments: [{ name: 'workflow_id', type: 'uuid!' }],
      output_type: 'TriggerWorkflowOutput'
    }
  });

  // 3. Action: approveStep
  await hasuraMetadata('create_action', {
    name: 'approveStep',
    definition: {
      kind: 'synchronous',
      handler: 'http://host.docker.internal:3000/api/actions/approve-step',
      forward_client_headers: true,
      arguments: [
        { name: 'step_run_id', type: 'uuid!' },
        { name: 'action', type: 'String' }
      ],
      output_type: 'ApproveStepOutput'
    }
  });

  // 4. Action Permissions: owner & editor can call triggerWorkflowRun & approveStep
  for (const role of ['owner', 'editor']) {
    await hasuraMetadata('create_action_permission', {
      action: 'triggerWorkflowRun',
      role
    });
    await hasuraMetadata('create_action_permission', {
      action: 'approveStep',
      role
    });
  }

  console.log('✅ Hasura Actions registered successfully!');
}

if (require.main === module) {
  setupActions().catch(err => {
    console.error('❌ Hasura Actions setup failed:', err);
  });
}

module.exports = { setupActions };
