const HASURA_ENDPOINT = process.env.HASURA_GRAPHQL_ENDPOINT || 'http://localhost:8080/v1/metadata';
const ADMIN_SECRET = process.env.HASURA_GRAPHQL_ADMIN_SECRET || 'myadminsecretkey';

async function hasuraMetadata(type, args) {
  try {
    const res = await fetch(HASURA_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': ADMIN_SECRET
      },
      body: JSON.stringify({ type, args })
    });
    const json = await res.json();
    if (json.error || json.errors) {
      console.warn(`[Hasura Metadata Warning] ${type}: ${json.error || JSON.stringify(json.errors)}`);
    } else {
      console.log(`[Hasura Metadata OK] ${type}: success`);
    }
    return json;
  } catch (err) {
    console.error(`[Hasura Metadata Error] ${type}:`, err);
  }
}

async function setupHasura() {
  console.log('🚀 Setting up Hasura Metadata & Layer 1 Permissions...');

  // 1. Drop inconsistent metadata to clean state
  await hasuraMetadata('drop_inconsistent_metadata', {});

  // 2. Track Postgres Database Source
  await hasuraMetadata('pg_add_source', {
    name: 'default',
    configuration: {
      connection_info: {
        database_url: process.env.DATABASE_URL || 'postgres://postgres:postgrespassword@postgres:5432/ai_workflow_db',
        pool_settings: {
          max_connections: 50,
          idle_timeout: 180,
          retries: 3
        }
      }
    }
  });

  // 3. Track Tables
  const tables = [
    'organizations',
    'org_members',
    'workflows',
    'workflow_steps',
    'workflow_triggers',
    'workflow_runs',
    'step_runs',
    'db_write_records',
    'org_usage_stats',
    'notifications'
  ];

  for (const table of tables) {
    await hasuraMetadata('pg_track_table', {
      source: 'default',
      table
    });
  }

  // 3b. Register Hasura Event Triggers (drop first for idempotent re-runs, then recreate)
  const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://host.docker.internal:3000';

  // Drop existing event triggers for idempotent re-runs
  await hasuraMetadata('pg_delete_event_trigger', { name: 'on_notification_insert', source: 'default' });
  await hasuraMetadata('pg_delete_event_trigger', { name: 'on_db_write_record_insert', source: 'default' });

  // Event Trigger: notify delivery — fires on notifications table INSERT
  await hasuraMetadata('pg_create_event_trigger', {
    name: 'on_notification_insert',
    source: 'default',
    table: { name: 'notifications', schema: 'public' },
    webhook: `${APP_URL}/api/events/notify`,
    insert: { columns: '*' },
    retry_conf: {
      num_retries: 3,
      interval_sec: 10,
      timeout_sec: 60
    },
    replace: false
  });

  // Event Trigger: db_event workflow trigger — fires on db_write_records table INSERT
  await hasuraMetadata('pg_create_event_trigger', {
    name: 'on_db_write_record_insert',
    source: 'default',
    table: { name: 'db_write_records', schema: 'public' },
    webhook: `${APP_URL}/api/triggers/db-event`,
    insert: { columns: '*' },
    retry_conf: {
      num_retries: 2,
      interval_sec: 15,
      timeout_sec: 60
    },
    replace: false
  });

  // 4. Create Object & Array Relationships for Scoping
  // Organizations -> Members
  await hasuraMetadata('pg_create_array_relationship', {
    source: 'default',
    table: 'organizations',
    name: 'members',
    using: {
      foreign_key_constraint_on: {
        table: 'org_members',
        column: 'org_id'
      }
    }
  });

  // Organizations -> Workflows
  await hasuraMetadata('pg_create_array_relationship', {
    source: 'default',
    table: 'organizations',
    name: 'workflows',
    using: {
      foreign_key_constraint_on: {
        table: 'workflows',
        column: 'org_id'
      }
    }
  });

  // Org Members -> Organization
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'org_members',
    name: 'organization',
    using: {
      foreign_key_constraint_on: 'org_id'
    }
  });

  // Workflows -> Organization
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'workflows',
    name: 'organization',
    using: {
      foreign_key_constraint_on: 'org_id'
    }
  });

  // Workflows -> Steps
  await hasuraMetadata('pg_create_array_relationship', {
    source: 'default',
    table: 'workflows',
    name: 'steps',
    using: {
      foreign_key_constraint_on: {
        table: 'workflow_steps',
        column: 'workflow_id'
      }
    }
  });

  // Workflows -> Triggers
  await hasuraMetadata('pg_create_array_relationship', {
    source: 'default',
    table: 'workflows',
    name: 'triggers',
    using: {
      foreign_key_constraint_on: {
        table: 'workflow_triggers',
        column: 'workflow_id'
      }
    }
  });

  // Workflows -> Runs
  await hasuraMetadata('pg_create_array_relationship', {
    source: 'default',
    table: 'workflows',
    name: 'runs',
    using: {
      foreign_key_constraint_on: {
        table: 'workflow_runs',
        column: 'workflow_id'
      }
    }
  });

  // Workflow Steps -> Workflow
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'workflow_steps',
    name: 'workflow',
    using: {
      foreign_key_constraint_on: 'workflow_id'
    }
  });

  // Workflow Triggers -> Workflow
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'workflow_triggers',
    name: 'workflow',
    using: {
      foreign_key_constraint_on: 'workflow_id'
    }
  });

  // Workflow Runs -> Workflow
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'workflow_runs',
    name: 'workflow',
    using: {
      foreign_key_constraint_on: 'workflow_id'
    }
  });

  // Workflow Runs -> Organization
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'workflow_runs',
    name: 'organization',
    using: {
      foreign_key_constraint_on: 'org_id'
    }
  });

  // Workflow Runs -> Step Runs
  await hasuraMetadata('pg_create_array_relationship', {
    source: 'default',
    table: 'workflow_runs',
    name: 'step_runs',
    using: {
      foreign_key_constraint_on: {
        table: 'step_runs',
        column: 'workflow_run_id'
      }
    }
  });

  // Step Runs -> Workflow Run
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'step_runs',
    name: 'workflow_run',
    using: {
      foreign_key_constraint_on: 'workflow_run_id'
    }
  });

  // Step Runs -> Step
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'step_runs',
    name: 'step',
    using: {
      foreign_key_constraint_on: 'step_id'
    }
  });

  // Notifications -> Workflow Run
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'notifications',
    name: 'workflow_run',
    using: {
      foreign_key_constraint_on: 'workflow_run_id'
    }
  });

  // Notifications -> Step Run
  await hasuraMetadata('pg_create_object_relationship', {
    source: 'default',
    table: 'notifications',
    name: 'step_run',
    using: {
      foreign_key_constraint_on: 'step_run_id'
    }
  });

  // 5. LAYER 1 PERMISSIONS CONFIGURATION
  const orgMemberExistsCondition = {
    members: {
      user_id: { _eq: 'X-Hasura-User-Id' }
    }
  };

  const workflowOrgMemberExistsCondition = {
    organization: {
      members: {
        user_id: { _eq: 'X-Hasura-User-Id' }
      }
    }
  };

  const roles = ['owner', 'editor', 'viewer'];

  for (const role of roles) {
    // SELECT Permissions for Organizations
    await hasuraMetadata('pg_create_select_permission', {
      source: 'default',
      table: 'organizations',
      role,
      permission: {
        columns: '*',
        filter: orgMemberExistsCondition
      }
    });

    // SELECT Permissions for Org Members
    await hasuraMetadata('pg_create_select_permission', {
      source: 'default',
      table: 'org_members',
      role,
      permission: {
        columns: '*',
        filter: {
          organization: orgMemberExistsCondition
        }
      }
    });

    // SELECT Permissions for Workflows
    await hasuraMetadata('pg_create_select_permission', {
      source: 'default',
      table: 'workflows',
      role,
      permission: {
        columns: '*',
        filter: workflowOrgMemberExistsCondition
      }
    });

    // SELECT Permissions for Workflow Steps
    await hasuraMetadata('pg_create_select_permission', {
      source: 'default',
      table: 'workflow_steps',
      role,
      permission: {
        columns: '*',
        filter: {
          workflow: workflowOrgMemberExistsCondition
        }
      }
    });

    // SELECT Permissions for Workflow Triggers
    await hasuraMetadata('pg_create_select_permission', {
      source: 'default',
      table: 'workflow_triggers',
      role,
      permission: {
        columns: '*',
        filter: {
          workflow: workflowOrgMemberExistsCondition
        }
      }
    });

    // SELECT Permissions for Workflow Runs
    await hasuraMetadata('pg_create_select_permission', {
      source: 'default',
      table: 'workflow_runs',
      role,
      permission: {
        columns: '*',
        filter: {
          organization: orgMemberExistsCondition
        }
      }
    });

    // SELECT Permissions for Step Runs
    await hasuraMetadata('pg_create_select_permission', {
      source: 'default',
      table: 'step_runs',
      role,
      permission: {
        columns: '*',
        filter: {
          workflow_run: {
            organization: orgMemberExistsCondition
          }
        }
      }
    });

    // SELECT Permissions for Notifications
    await hasuraMetadata('pg_create_select_permission', {
      source: 'default',
      table: 'notifications',
      role,
      permission: {
        columns: '*',
        filter: {
          workflow_run: {
            organization: orgMemberExistsCondition
          }
        }
      }
    });
  }

  // INSERT, UPDATE, DELETE Permissions for Owners and Editors
  const writeRoles = ['owner', 'editor'];

  for (const role of writeRoles) {
    // Workflows INSERT
    await hasuraMetadata('pg_create_insert_permission', {
      source: 'default',
      table: 'workflows',
      role,
      permission: {
        check: workflowOrgMemberExistsCondition,
        columns: ['id', 'org_id', 'name', 'description', 'created_by', 'is_active']
      }
    });

    // Workflows UPDATE
    await hasuraMetadata('pg_create_update_permission', {
      source: 'default',
      table: 'workflows',
      role,
      permission: {
        filter: workflowOrgMemberExistsCondition,
        columns: ['name', 'description', 'is_active', 'updated_at']
      }
    });

    // Workflows DELETE
    await hasuraMetadata('pg_create_delete_permission', {
      source: 'default',
      table: 'workflows',
      role,
      permission: {
        filter: workflowOrgMemberExistsCondition
      }
    });

    // Workflow Steps INSERT
    await hasuraMetadata('pg_create_insert_permission', {
      source: 'default',
      table: 'workflow_steps',
      role,
      permission: {
        check: {
          workflow: workflowOrgMemberExistsCondition
        },
        columns: ['id', 'workflow_id', 'step_order', 'type', 'config']
      }
    });

    // Workflow Steps UPDATE
    await hasuraMetadata('pg_create_update_permission', {
      source: 'default',
      table: 'workflow_steps',
      role,
      permission: {
        filter: {
          workflow: workflowOrgMemberExistsCondition
        },
        columns: ['step_order', 'type', 'config']
      }
    });

    // Workflow Steps DELETE
    await hasuraMetadata('pg_create_delete_permission', {
      source: 'default',
      table: 'workflow_steps',
      role,
      permission: {
        filter: {
          workflow: workflowOrgMemberExistsCondition
        }
      }
    });

    // Workflow Triggers INSERT
    await hasuraMetadata('pg_create_insert_permission', {
      source: 'default',
      table: 'workflow_triggers',
      role,
      permission: {
        check: {
          workflow: workflowOrgMemberExistsCondition
        },
        columns: ['id', 'workflow_id', 'trigger_type', 'config']
      }
    });

    // Workflow Triggers UPDATE
    await hasuraMetadata('pg_create_update_permission', {
      source: 'default',
      table: 'workflow_triggers',
      role,
      permission: {
        filter: {
          workflow: workflowOrgMemberExistsCondition
        },
        columns: ['trigger_type', 'config']
      }
    });

    // Workflow Triggers DELETE
    await hasuraMetadata('pg_create_delete_permission', {
      source: 'default',
      table: 'workflow_triggers',
      role,
      permission: {
        filter: {
          workflow: workflowOrgMemberExistsCondition
        }
      }
    });
  }

  // Owner specific org_members insert permission
  await hasuraMetadata('pg_create_insert_permission', {
    source: 'default',
    table: 'org_members',
    role: 'owner',
    permission: {
      check: {
        organization: orgMemberExistsCondition
      },
      columns: ['org_id', 'user_id', 'role']
    }
  });

  // Reload Hasura Metadata
  await hasuraMetadata('reload_metadata', {});
  console.log('✅ Hasura Metadata & Layer 1 Permissions fully configured!');
}

if (require.main === module) {
  setupHasura().catch(console.error);
}
