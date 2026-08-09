'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { 
  ShieldCheck, 
  Play, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Bot, 
  Globe, 
  Database, 
  Bell, 
  GitFork, 
  Lock, 
  UserCheck, 
  Zap, 
  RefreshCw, 
  Building2,
  Terminal,
  XCircle,
  Edit3
} from 'lucide-react';
import { subscribeToStepRuns } from '@/lib/subscription';
import WorkflowBuilderModal from '@/components/WorkflowBuilderModal';

interface Persona {
  name: string;
  user_id: string;
  role: 'owner' | 'editor' | 'viewer';
  org_id: string;
  org_name: string;
  avatar: string;
}

const PERSONAS: Record<string, Persona> = {
  alice: {
    name: 'Alice (Org A Owner)',
    user_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    role: 'owner',
    org_id: '11111111-1111-1111-1111-111111111111',
    org_name: 'Acme AI Labs (Org A)',
    avatar: '👩‍💼'
  },
  bob: {
    name: 'Bob (Org A Viewer)',
    user_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    role: 'viewer',
    org_id: '11111111-1111-1111-1111-111111111111',
    org_name: 'Acme AI Labs (Org A)',
    avatar: '🧑‍💻'
  },
  charlie: {
    name: 'Charlie (Org B Owner)',
    user_id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    role: 'owner',
    org_id: '22222222-2222-2222-2222-222222222222',
    org_name: 'Beta Cybernetics (Org B)',
    avatar: '👨‍🔬'
  }
};

export default function Dashboard() {
  const [activePersonaKey, setActivePersonaKey] = useState<string>('alice');
  const activePersona = PERSONAS[activePersonaKey];
  const [jwtToken, setJwtToken] = useState<string>('');

  const [workflows, setWorkflows] = useState<any[]>([]);
  const [activeWorkflow, setActiveWorkflow] = useState<any>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [stepRuns, setStepRuns] = useState<any[]>([]);
  const [runStatus, setRunStatus] = useState<string>('idle');
  const [orgStats, setOrgStats] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [approvalLoading, setApprovalLoading] = useState<boolean>(false);
  const [showBuilderModal, setShowBuilderModal] = useState<boolean>(false);

  // Direct ID guess security tester state
  const [guessWorkflowId, setGuessWorkflowId] = useState<string>('a1111111-1111-1111-1111-111111111111');
  const [guessResult, setGuessResult] = useState<any>(null);

  // Webhook trigger state
  const [webhookToken, setWebhookToken] = useState<string>('whsec_orga_live_9f8a3b2c1d4e5f');
  const [webhookLog, setWebhookLog] = useState<string | null>(null);

  // Authenticate user credentials via POST /api/auth/login
  useEffect(() => {
    let isMounted = true;
    async function loginPersona() {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ persona: activePersonaKey, password: 'password123' })
        });
        const data = await res.json();
        if (res.ok && isMounted) {
          setJwtToken(data.token);
        } else if (isMounted) {
          setActionError(data.message || 'Authentication Failed');
        }
      } catch (err) {
        console.error('Login error:', err);
      }
    }
    loginPersona();
    return () => { isMounted = false; };
  }, [activePersonaKey]);

  const fetchStepRuns = useCallback(async (runId: string, token: string) => {
    if (!runId || !token) return;
    try {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          query: `
            query GetStepRuns($runId: uuid!) {
              workflow_runs_by_pk(id: $runId) {
                id
                status
                error
              }
              step_runs(where: { workflow_run_id: { _eq: $runId } }, order_by: { step_order: asc }) {
                id
                step_order
                step_type
                status
                input
                output
                error
                attempt_count
                approved_by
                approved_at
                started_at
                completed_at
              }
            }
          `,
          variables: { runId }
        })
      });
      const json = await res.json();
      if (json.data?.workflow_runs_by_pk) {
        setRunStatus(json.data.workflow_runs_by_pk.status);
      }
      if (json.data?.step_runs) {
        setStepRuns(json.data.step_runs);
      }
    } catch (err: any) {
      console.error('Fetch step runs error:', err);
    }
  }, []);

  const fetchOrgStats = useCallback(async (token: string) => {
    if (!token) return;
    try {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          query: `
            query GetOrgStats {
              org_usage_stats {
                org_id
                org_name
                quota_limit
                quota_used
                total_runs
                avg_duration_ms
              }
            }
          `
        })
      });
      const json = await res.json();
      setOrgStats(json.data?.org_usage_stats?.[0] || null);
    } catch (err: any) {
      console.error('Fetch stats error:', err);
    }
  }, []);

  const fetchWorkflows = useCallback(async (token: string) => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          query: `
            query GetOrgWorkflows {
              workflows {
                id
                name
                description
                org_id
                created_at
                steps(order_by: { step_order: asc }) {
                  id
                  step_order
                  type
                  config
                }
                triggers {
                  id
                  trigger_type
                  config
                }
                runs(order_by: { created_at: desc }, limit: 1) {
                  id
                  status
                  error
                }
              }
            }
          `
        })
      });
      const json = await res.json();
      const list = json.data?.workflows || [];
      setWorkflows(list);

      if (list.length > 0) {
        const wf = list[0];
        setActiveWorkflow(wf);

        if (wf.runs && wf.runs.length > 0) {
          const latestRun = wf.runs[0];
          setActiveRunId((prev) => (prev !== latestRun.id ? latestRun.id : prev));
          setRunStatus(latestRun.status);
          fetchStepRuns(latestRun.id, token);
        }
      } else {
        setActiveWorkflow(null);
        setActiveRunId(null);
        setStepRuns([]);
        setRunStatus('idle');
      }
    } catch (err: any) {
      console.error('Fetch workflows error:', err);
    } finally {
      setLoading(false);
    }
  }, [fetchStepRuns]);

  // Fetch Workflows & Org Stats whenever Active Persona or JWT Token changes
  useEffect(() => {
    if (!jwtToken) return;
    fetchWorkflows(jwtToken);
    fetchOrgStats(jwtToken);
    setActionError(null);
    setGuessResult(null);
  }, [activePersonaKey, jwtToken, fetchWorkflows, fetchOrgStats]);

  // Real-Time GraphQL WebSocket Subscription 100% powering live step execution monitor
  useEffect(() => {
    if (!activeRunId || !jwtToken) return;

    fetchStepRuns(activeRunId, jwtToken);

    // Pure WebSocket Subscription Stream over graphql-transport-ws
    const unsubscribe = subscribeToStepRuns(
      activeRunId,
      jwtToken,
      (data) => {
        if (data?.step_runs) {
          setStepRuns(data.step_runs);
          const latestWfStatus = data.step_runs[0]?.workflow_run?.status;
          if (latestWfStatus) {
            setRunStatus(latestWfStatus);
          }
        }
      }
    );

    return () => {
      unsubscribe();
    };
  }, [activeRunId, jwtToken, fetchStepRuns]);

  // CRITICAL ARCHITECTURAL FIX: Call Hasura GraphQL Action (triggerWorkflowRun) directly via Hasura Engine!
  async function handleTriggerRun() {
    if (!activeWorkflow || !jwtToken) return;
    setActionError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${jwtToken}`
        },
        body: JSON.stringify({
          query: `
            mutation TriggerWorkflow($workflow_id: uuid!) {
              triggerWorkflowRun(workflow_id: $workflow_id) {
                workflow_run_id
                status
                message
              }
            }
          `,
          variables: {
            workflow_id: activeWorkflow.id
          }
        })
      });

      const json = await res.json();
      if (json.errors) {
        setActionError(json.errors[0]?.message || 'Hasura Action trigger failed');
      } else if (json.data?.triggerWorkflowRun) {
        const runData = json.data.triggerWorkflowRun;
        setActiveRunId(runData.workflow_run_id);
        setRunStatus(runData.status || 'running');
        await fetchStepRuns(runData.workflow_run_id, jwtToken);
        await fetchOrgStats(jwtToken);
      }
    } catch (err: any) {
      setActionError(err.message || 'Network error triggering run via Hasura Action');
    } finally {
      setLoading(false);
    }
  }

  // CRITICAL ARCHITECTURAL FIX: Call Hasura GraphQL Action (approveStep) directly via Hasura Engine!
  async function handleApproveStep(stepRunId: string, action: 'approve' | 'reject') {
    if (!jwtToken) return;
    setActionError(null);
    setApprovalLoading(true);

    try {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${jwtToken}`
        },
        body: JSON.stringify({
          query: `
            mutation ApproveStep($step_run_id: uuid!, $action: String!) {
              approveStep(step_run_id: $step_run_id, action: $action) {
                success
                status
                message
              }
            }
          `,
          variables: {
            step_run_id: stepRunId,
            action
          }
        })
      });

      const json = await res.json();
      if (json.errors) {
        setActionError(json.errors[0]?.message || 'Hasura Action approval failed');
      } else if (json.data?.approveStep) {
        await fetchStepRuns(activeRunId!, jwtToken);
        await fetchOrgStats(jwtToken);
      }
    } catch (err: any) {
      setActionError(err.message || 'Approval Hasura Action error');
    } finally {
      setApprovalLoading(false);
    }
  }

  async function testDirectIdGuessing() {
    if (!jwtToken) return;
    setGuessResult(null);
    try {
      const res = await fetch('/api/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${jwtToken}`
        },
        body: JSON.stringify({
          query: `
            query DirectIdGuess($id: uuid!) {
              workflows_by_pk(id: $id) {
                id
                name
                org_id
              }
            }
          `,
          variables: { id: guessWorkflowId }
        })
      });
      const json = await res.json();
      setGuessResult(json);
    } catch (err: any) {
      setGuessResult({ error: err.message });
    }
  }

  async function testWebhookTrigger() {
    setWebhookLog('Dispatching webhook POST request...');
    try {
      const webhookTriggerId = activeWorkflow?.triggers?.find((t: any) => t.trigger_type === 'webhook')?.id || 'e1111111-0000-0000-0000-000000000002';
      const res = await fetch(`/api/webhooks/trigger/${webhookTriggerId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${webhookToken}`
        },
        body: JSON.stringify({ source: 'headless_test_webhook' })
      });
      const data = await res.json();
      if (res.ok) {
        setWebhookLog(`✅ Webhook Triggered! Run ID: ${data.workflow_run_id}`);
        setActiveRunId(data.workflow_run_id);
        if (jwtToken) await fetchStepRuns(data.workflow_run_id, jwtToken);
      } else {
        setWebhookLog(`❌ Webhook Error (${res.status}): ${data.message}`);
      }
    } catch (err: any) {
      setWebhookLog(`❌ Webhook Network Error: ${err.message}`);
    }
  }

  return (
    <div className="flex-1 flex flex-col">
      {/* Top Header & Persona Switcher */}
      <header className="border-b border-gray-800 bg-[#0F172A]/80 backdrop-blur sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-gradient-to-tr from-indigo-600 to-violet-600 rounded-xl shadow-lg shadow-indigo-500/20">
              <Bot className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white flex items-center gap-2">
                AI Agent Workflow Builder
                <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">Mini n8n</span>
              </h1>
              <p className="text-xs text-gray-400">Nhost SDK & Hasura GraphQL Actions / Row-Level Permissions</p>
            </div>
          </div>

          {/* Authenticated Persona Account Switcher */}
          <div className="flex items-center gap-2 bg-gray-900/80 p-1.5 rounded-xl border border-gray-800">
            <span className="text-xs text-gray-400 px-2 flex items-center gap-1 font-medium">
              <UserCheck className="w-3.5 h-3.5 text-indigo-400" /> Authenticated Account:
            </span>
            {Object.entries(PERSONAS).map(([key, p]) => (
              <button
                key={key}
                onClick={() => setActivePersonaKey(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  activePersonaKey === key
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800'
                }`}
              >
                <span>{p.avatar}</span>
                <span>{p.name.split(' ')[0]}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded uppercase ${
                  p.role === 'owner' ? 'bg-amber-500/20 text-amber-300' : 'bg-blue-500/20 text-blue-300'
                }`}>
                  {p.role}
                </span>
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto w-full px-4 py-6 flex-1 flex flex-col gap-6">

        {/* Quota & Tenant Info Card */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="glass-panel p-4 rounded-xl flex items-center justify-between">
            <div>
              <p className="text-xs text-gray-400 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-indigo-400" /> Active Tenant Organization
              </p>
              <p className="text-sm font-bold text-white mt-1">{activePersona.org_name}</p>
            </div>
            <span className="text-xs px-2.5 py-1 rounded-full bg-indigo-900/40 text-indigo-300 border border-indigo-700/40 font-medium">
              {activePersona.role.toUpperCase()}
            </span>
          </div>

          <div className="glass-panel p-4 rounded-xl flex flex-col justify-between">
            <div className="flex justify-between items-center text-xs">
              <span className="text-gray-400 flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-amber-400" /> Monthly Quota Usage
              </span>
              <span className="text-white font-bold">
                {orgStats ? `${orgStats.quota_used} / ${orgStats.quota_limit}` : 'Loading...'}
              </span>
            </div>
            <div className="w-full bg-gray-800 h-2 rounded-full mt-2 overflow-hidden">
              <div 
                className="bg-gradient-to-r from-indigo-500 to-amber-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${orgStats ? Math.min(100, (orgStats.quota_used / orgStats.quota_limit) * 100) : 0}%` }}
              />
            </div>
          </div>

          <div className="glass-panel p-4 rounded-xl flex items-center justify-between">
            <div>
              <p className="text-xs text-gray-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Hasura Authorization Status
              </p>
              <p className="text-sm font-semibold text-emerald-400 mt-1">Hasura Row-Level Permissions</p>
            </div>
            <Lock className="w-5 h-5 text-emerald-400/80" />
          </div>
        </div>

        {/* Global Action Error Banner */}
        {actionError && (
          <div className="p-4 rounded-xl bg-red-950/80 border border-red-500/60 text-red-200 text-sm flex items-center justify-between shadow-lg shadow-red-950/40">
            <div className="flex items-center gap-3">
              <XCircle className="w-5 h-5 text-red-400 shrink-0" />
              <div>
                <p className="font-bold text-red-300">Action Denied (Layer 2 Security Block)</p>
                <p className="text-xs text-red-200">{actionError}</p>
              </div>
            </div>
            <button 
              onClick={() => setActionError(null)}
              className="text-xs px-2.5 py-1 rounded bg-red-900/60 hover:bg-red-800 text-red-200"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main Grid: Workflow Builder & Live Execution Monitor */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

          {/* Left Column: Workflow Chain & Controls (5 Cols) */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="glass-panel p-5 rounded-2xl flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <GitFork className="w-4 h-4 text-indigo-400" /> Workflow Chain
                </h2>
                
                <div className="flex items-center gap-2">
                  {/* Visual Workflow Builder Button (For Owner/Editor) */}
                  {activePersona.role !== 'viewer' && activeWorkflow && (
                    <button
                      onClick={() => setShowBuilderModal(true)}
                      className="px-3 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-indigo-300 border border-indigo-500/30 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Canvas
                    </button>
                  )}

                  {/* Run Button Hidden for Viewer Role */}
                  {activePersona.role !== 'viewer' ? (
                    <button
                      onClick={handleTriggerRun}
                      disabled={loading || !activeWorkflow || !jwtToken}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold text-xs flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition-all disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> Run Workflow (Hasura Action)
                    </button>
                  ) : (
                    <span className="text-xs px-3 py-1.5 rounded-lg bg-gray-800 text-gray-500 border border-gray-700 flex items-center gap-1.5">
                      <Lock className="w-3 h-3" /> Run Hidden (Viewer)
                    </span>
                  )}
                </div>
              </div>

              {activeWorkflow ? (
                <div className="flex flex-col gap-3 mt-2">
                  <div className="p-3 rounded-xl bg-gray-900/60 border border-gray-800">
                    <p className="text-sm font-semibold text-indigo-300">{activeWorkflow.name}</p>
                    <p className="text-xs text-gray-400 mt-1">{activeWorkflow.description}</p>
                  </div>

                  {/* Step Chain Visualizer Nodes */}
                  <div className="flex flex-col gap-2 mt-1">
                    <p className="text-xs font-semibold text-gray-400">Execution Step Chain ({activeWorkflow.steps?.length || 0} Nodes):</p>
                    {activeWorkflow.steps?.map((step: any) => {
                      const icons: Record<string, any> = {
                        llm_call: Bot,
                        http_request: Globe,
                        conditional_branch: GitFork,
                        approval_gate: ShieldCheck,
                        db_write: Database,
                        notify: Bell
                      };
                      const Icon = icons[step.type] || Bot;
                      
                      const currentStepRun = stepRuns.find((sr: any) => sr.step_order === step.step_order);
                      const status = currentStepRun?.status || 'pending';

                      return (
                        <div key={step.id} className={`glass-panel glass-panel-hover p-3 rounded-xl flex items-center justify-between transition-all ${
                          status === 'paused' ? 'border-amber-500/60 bg-amber-950/20' :
                          status === 'completed' ? 'border-emerald-500/40 bg-emerald-950/10' :
                          status === 'running' ? 'border-indigo-500/60 bg-indigo-950/20' :
                          status === 'skipped' ? 'border-gray-800 bg-gray-950/40 opacity-60' : ''
                        }`}>
                          <div className="flex items-center gap-3">
                            <span className={`w-6 h-6 rounded-lg text-xs font-bold flex items-center justify-center border ${
                              status === 'completed' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' :
                              status === 'paused' ? 'bg-amber-500/20 text-amber-400 border-amber-500/40' :
                              status === 'running' ? 'bg-indigo-500/20 text-indigo-400 border-indigo-500/40' :
                              'bg-indigo-950 text-indigo-400 border-indigo-800/40'
                            }`}>
                              {step.step_order}
                            </span>
                            <div className="flex items-center gap-2">
                              <Icon className="w-4 h-4 text-indigo-400" />
                              <span className="text-xs font-semibold text-gray-200 uppercase">{step.type.replace('_', ' ')}</span>
                            </div>
                          </div>
                          
                          <div className="flex items-center gap-2">
                            {status === 'completed' && <span className="text-[10px] text-emerald-400 font-bold flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> COMPLETED</span>}
                            {status === 'paused' && <span className="text-[10px] text-amber-300 font-bold flex items-center gap-1"><Clock className="w-3.5 h-3.5 animate-spin" /> PAUSED</span>}
                            {status === 'running' && <span className="text-[10px] text-indigo-400 font-bold flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5 animate-spin" /> RUNNING</span>}
                            {status === 'skipped' && <span className="text-[10px] text-gray-500 font-bold uppercase">SKIPPED</span>}
                            {status === 'pending' && <span className="text-[10px] text-gray-500 font-medium uppercase">PENDING</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-gray-500 py-4">No workflows found for this organization.</p>
              )}
            </div>

            {/* Webhook Endpoint Runner Box */}
            <div className="glass-panel p-5 rounded-2xl flex flex-col gap-3">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Terminal className="w-4 h-4 text-indigo-400" /> Webhook Trigger Endpoint
              </h3>
              <p className="text-xs text-gray-400">Headless execution endpoint secured with Bearer token authentication.</p>
              
              <div className="flex gap-2">
                <input
                  type="text"
                  value={webhookToken}
                  onChange={(e) => setWebhookToken(e.target.value)}
                  className="flex-1 bg-gray-900 text-xs text-gray-200 px-3 py-2 rounded-xl border border-gray-800 focus:outline-none focus:border-indigo-500"
                  placeholder="Bearer Token"
                />
                <button
                  onClick={testWebhookTrigger}
                  className="px-3 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-white text-xs font-medium"
                >
                  Send Webhook
                </button>
              </div>

              {webhookLog && (
                <div className="p-3 rounded-xl bg-gray-950 font-mono text-[11px] text-gray-300 border border-gray-800">
                  {webhookLog}
                </div>
              )}
            </div>

            {/* Direct ID Guessing Isolation Prover */}
            <div className="glass-panel p-5 rounded-2xl flex flex-col gap-3 border-emerald-900/30">
              <h3 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" /> Cross-Org Direct ID Guessing Test
              </h3>
              <p className="text-xs text-gray-400">
                Proves that querying Org A workflow ID as Charlie (Org B) returns 0 rows due to Hasura Row-Level Permissions.
              </p>
              
              <div className="flex gap-2">
                <input
                  type="text"
                  value={guessWorkflowId}
                  onChange={(e) => setGuessWorkflowId(e.target.value)}
                  className="flex-1 bg-gray-900 text-xs text-gray-200 px-3 py-2 rounded-xl border border-gray-800 font-mono"
                />
                <button
                  onClick={testDirectIdGuessing}
                  className="px-3 py-2 rounded-xl bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-700/40 text-xs font-semibold"
                >
                  Query ID
                </button>
              </div>

              {guessResult && (
                <div className="p-3 rounded-xl bg-gray-950 font-mono text-[11px] border border-gray-800">
                  {guessResult.data?.workflows_by_pk === null ? (
                    <span className="text-emerald-400 font-bold flex items-center gap-1">
                      ✅ ACCESS DENIED: workflows_by_pk = null (0 rows returned - Airtight Isolation)
                    </span>
                  ) : (
                    <pre className="text-gray-300">{JSON.stringify(guessResult, null, 2)}</pre>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Live WebSocket Subscription Progress & Approval Panel (7 Cols) */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            <div className="glass-panel p-6 rounded-2xl flex-1 flex flex-col gap-4">
              <div className="flex items-center justify-between pb-4 border-b border-gray-800">
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <RefreshCw className={`w-4 h-4 text-indigo-400 ${runStatus === 'running' ? 'animate-spin' : ''}`} />
                    Live Step Execution Monitor (WebSocket Subscription)
                  </h2>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {activeRunId ? `Bound to Workflow Run: ${activeRunId}` : 'Select or trigger a run'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`text-xs px-3 py-1 rounded-full font-semibold border flex items-center gap-1.5 ${
                    runStatus === 'completed' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' :
                    runStatus === 'paused' ? 'bg-amber-500/20 text-amber-300 border-amber-500/30 animate-pulse' :
                    runStatus === 'running' ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' :
                    runStatus === 'failed' ? 'bg-red-500/20 text-red-300 border-red-500/30' :
                    'bg-gray-800 text-gray-400 border-gray-700'
                  }`}>
                    {runStatus === 'paused' && <Clock className="w-3.5 h-3.5 text-amber-300" />}
                    {runStatus.toUpperCase()}
                  </span>
                </div>
              </div>

              {/* Step Runs Progress Stream */}
              {activeRunId && activeWorkflow?.steps ? (
                <div className="flex flex-col gap-3">
                  {activeWorkflow.steps.map((step: any) => {
                    const sr = stepRuns.find((r: any) => r.step_order === step.step_order);
                    const status = sr?.status || (runStatus === 'running' && step.step_order === 1 ? 'running' : 'pending');
                    const isPaused = status === 'paused';
                    const isCompleted = status === 'completed';
                    const isRunning = status === 'running';
                    const isSkipped = status === 'skipped';

                    return (
                      <div 
                        key={step.id} 
                        className={`p-4 rounded-xl border transition-all ${
                          isPaused ? 'bg-amber-950/30 border-amber-500/50 shadow-lg shadow-amber-500/10' :
                          isCompleted ? 'bg-gray-900/60 border-emerald-500/30' :
                          isRunning ? 'bg-indigo-950/30 border-indigo-500/50 animate-pulse-glow' :
                          isSkipped ? 'bg-gray-950/40 border-gray-800/80 opacity-60' :
                          'bg-gray-900/30 border-gray-800'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <span className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center ${
                              isCompleted ? 'bg-emerald-500/20 text-emerald-400' :
                              isPaused ? 'bg-amber-500/20 text-amber-400' :
                              'bg-gray-800 text-gray-400'
                            }`}>
                              {step.step_order}
                            </span>
                            <div>
                              <p className="text-xs font-bold text-white uppercase">{step.type.replace('_', ' ')}</p>
                              <p className="text-[11px] text-gray-400">Attempts: {sr?.attempt_count || 0}</p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {isCompleted && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                            {isPaused && <Clock className="w-4 h-4 text-amber-400 animate-spin" />}
                            <span className={`text-xs font-semibold uppercase ${
                              isCompleted ? 'text-emerald-400' :
                              isPaused ? 'text-amber-400 font-bold' :
                              isRunning ? 'text-indigo-400' : 'text-gray-500'
                            }`}>
                              {status}
                            </span>
                          </div>
                        </div>

                        {/* Output inspect */}
                        {sr?.output && Object.keys(sr.output).length > 0 && (
                          <div className="mt-3 p-2.5 rounded-lg bg-gray-950/80 border border-gray-800/80 font-mono text-[11px] text-gray-300">
                            <pre className="whitespace-pre-wrap">{JSON.stringify(sr.output, null, 2)}</pre>
                          </div>
                        )}

                        {/* Interactive Approval Panel for approval_gate step */}
                        {isPaused && sr && (
                          <div className="mt-4 p-4 rounded-xl bg-amber-950/50 border border-amber-500/40 flex flex-col gap-3">
                            <div className="flex items-center justify-between">
                              <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4 text-amber-400" /> Mid-Execution Approval Required
                              </p>
                              <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold">
                                {activePersona.role === 'owner' || activePersona.role === 'editor' ? 'Authorized Approver' : 'Viewer / Unauthorized Persona'}
                              </span>
                            </div>
                            <p className="text-xs text-amber-100">
                              This workflow is paused awaiting authorized role approval before proceeding to DB write.
                            </p>

                            {/* Inline error feedback if viewer or cross-org user clicks */}
                            {activePersona.role === 'viewer' && (
                              <div className="p-2.5 rounded-lg bg-red-950/80 border border-red-500/60 text-red-200 text-xs font-semibold flex items-center gap-2">
                                <Lock className="w-4 h-4 text-red-400 shrink-0" />
                                <span>Layer 2 Security: Bob (Viewer) is blocked from approving step gates. Switch persona to Alice (Owner) to approve!</span>
                              </div>
                            )}

                            {activePersona.role === 'owner' && activePersona.org_id !== '11111111-1111-1111-1111-111111111111' && (
                              <div className="p-2.5 rounded-lg bg-red-950/80 border border-red-500/60 text-red-200 text-xs font-semibold flex items-center gap-2">
                                <Lock className="w-4 h-4 text-red-400 shrink-0" />
                                <span>Layer 2 Security: Charlie (Org B Owner) cannot approve Org A workflows. Switch persona to Alice (Org A Owner)!</span>
                              </div>
                            )}

                            <div className="flex gap-2 mt-1">
                              <button
                                onClick={() => handleApproveStep(sr.id, 'approve')}
                                disabled={approvalLoading}
                                className={`flex-1 py-2.5 rounded-xl font-bold text-xs shadow-lg transition-all flex items-center justify-center gap-2 ${
                                  activePersona.role === 'owner' && activePersona.org_id === '11111111-1111-1111-1111-111111111111'
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30'
                                    : 'bg-gray-800 text-gray-400 cursor-pointer hover:bg-gray-700'
                                }`}
                              >
                                {approvalLoading ? (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Approving & Resuming...
                                  </>
                                ) : (
                                  'Approve & Resume Execution (Hasura Action)'
                                )}
                              </button>
                              <button
                                onClick={() => handleApproveStep(sr.id, 'reject')}
                                disabled={approvalLoading}
                                className="px-4 py-2.5 rounded-xl bg-red-900/60 hover:bg-red-800 text-red-200 font-semibold text-xs border border-red-700/40"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-8 border border-dashed border-gray-800 rounded-xl">
                  <Play className="w-8 h-8 text-gray-600 mb-2" />
                  <p className="text-sm font-semibold text-gray-300">No Execution Selected</p>
                  <p className="text-xs text-gray-500 mt-1 max-w-sm">
                    Click "Run Workflow" or dispatch a webhook request to view live step execution progress and approval state.
                  </p>
                </div>
              )}
            </div>
          </div>

        </div>
      </main>

      {/* Visual Workflow Builder Modal */}
      {showBuilderModal && activeWorkflow && (
        <WorkflowBuilderModal
          workflow={activeWorkflow}
          userRole={activePersona.role}
          jwtToken={jwtToken}
          onClose={() => setShowBuilderModal(false)}
          onSaved={() => fetchWorkflows(jwtToken)}
        />
      )}
    </div>
  );
}
