'use client';

import React, { useState } from 'react';
import { Plus, Trash2, ArrowUp, ArrowDown, Bot, Globe, Database, Bell, GitFork, ShieldCheck, X, Lock } from 'lucide-react';

interface StepItem {
  id?: string;
  step_order: number;
  type: string;
  config: any;
}

interface WorkflowBuilderModalProps {
  workflow: any;
  userRole: 'owner' | 'editor' | 'viewer';
  jwtToken: string;
  onClose: () => void;
  onSaved: () => void;
}

const STEP_TYPES = [
  { type: 'llm_call', label: 'LLM Call', icon: Bot, gated: false },
  { type: 'http_request', label: 'HTTP Request', icon: Globe, gated: false },
  { type: 'conditional_branch', label: 'Conditional Branch', icon: GitFork, gated: false },
  { type: 'approval_gate', label: 'Approval Gate', icon: ShieldCheck, gated: false },
  { type: 'db_write', label: 'DB Write', icon: Database, gated: true },
  { type: 'notify', label: 'Notify Alert', icon: Bell, gated: true }
];

export default function WorkflowBuilderModal({ workflow, userRole, jwtToken, onClose, onSaved }: WorkflowBuilderModalProps) {
  const [steps, setSteps] = useState<StepItem[]>(
    workflow?.steps?.map((s: any) => ({
      step_order: s.step_order,
      type: s.type,
      config: s.config || {}
    })) || []
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleAddStep(type: string, isGated: boolean) {
    if (isGated && userRole !== 'owner') {
      setError('Forbidden: Only Organization Owners can add DB Write or Notify steps');
      return;
    }

    const nextOrder = steps.length + 1;
    let defaultConfig: any = {};

    switch (type) {
      case 'llm_call':
        defaultConfig = { provider: 'gemini', model: 'gemini-1.5-flash', prompt: 'Analyze input: {{input}}' };
        break;
      case 'http_request':
        defaultConfig = { method: 'GET', url: 'https://httpbin.org/json' };
        break;
      case 'conditional_branch':
        defaultConfig = { condition: { field: 'sentiment', operator: 'equals', value: 'positive' }, on_true: nextOrder + 1, on_false: nextOrder + 2 };
        break;
      case 'approval_gate':
        defaultConfig = { message: 'Approve execution step before proceeding' };
        break;
      case 'db_write':
        defaultConfig = { table: 'db_write_records', mapping: { result: '{{previous.output}}' } };
        break;
      case 'notify':
        defaultConfig = { channel: 'slack', message: 'Workflow notification alert' };
        break;
    }

    setSteps([...steps, { step_order: nextOrder, type, config: defaultConfig }]);
  }

  function handleDeleteStep(index: number) {
    const newSteps = steps.filter((_, i) => i !== index).map((s, i) => ({ ...s, step_order: i + 1 }));
    setSteps(newSteps);
  }

  function handleMoveStep(index: number, direction: 'up' | 'down') {
    if ((direction === 'up' && index === 0) || (direction === 'down' && index === steps.length - 1)) return;
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    const newSteps = [...steps];
    const temp = newSteps[index];
    newSteps[index] = newSteps[targetIdx];
    newSteps[targetIdx] = temp;

    setSteps(newSteps.map((s, i) => ({ ...s, step_order: i + 1 })));
  }

  function handleUpdateConfig(index: number, configJsonStr: string) {
    try {
      const parsed = JSON.parse(configJsonStr);
      const newSteps = [...steps];
      newSteps[index].config = parsed;
      setSteps(newSteps);
    } catch {
      // Allow drafting
    }
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/workflows/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${jwtToken}`
        },
        body: JSON.stringify({
          workflow_id: workflow.id,
          steps
        })
      });

      const json = await res.json();
      if (!res.ok) {
        setError(json.message || 'Failed to save workflow steps');
      } else {
        onSaved();
        onClose();
      }
    } catch (err: any) {
      setError(err.message || 'Error saving workflow');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-[#0F172A] border border-gray-800 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-white">Visual Workflow Builder</h3>
            <p className="text-xs text-gray-400">Add, reorder, and configure steps for {workflow?.name}</p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6">
          {error && (
            <div className="p-3 rounded-xl bg-red-950/80 border border-red-500/60 text-red-200 text-xs flex items-center justify-between">
              <span>{error}</span>
              <button onClick={() => setError(null)} className="text-[10px] underline">Dismiss</button>
            </div>
          )}

          {/* Add Step Node Selector Buttons */}
          <div>
            <p className="text-xs font-bold text-gray-400 mb-2 uppercase">Add Step Node to Pipeline:</p>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              {STEP_TYPES.map(st => {
                const Icon = st.icon;
                const isBlocked = st.gated && userRole !== 'owner';

                return (
                  <button
                    key={st.type}
                    onClick={() => handleAddStep(st.type, st.gated)}
                    disabled={isBlocked}
                    className={`p-2.5 rounded-xl border text-left text-xs font-semibold flex items-center justify-between transition-all ${
                      isBlocked
                        ? 'bg-gray-950 border-gray-800/80 text-gray-500 cursor-not-allowed opacity-50'
                        : 'bg-gray-900 hover:bg-indigo-950/40 border-gray-800 hover:border-indigo-500/50 text-gray-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon className={`w-4 h-4 ${isBlocked ? 'text-gray-600' : 'text-indigo-400'} shrink-0`} />
                      <span>{st.label}</span>
                    </div>
                    {isBlocked && <Lock className="w-3 h-3 text-amber-500/80" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Steps Reordering Canvas List */}
          <div className="flex flex-col gap-3">
            <p className="text-xs font-bold text-gray-400 uppercase">Workflow Pipeline ({steps.length} Steps):</p>
            {steps.map((step, idx) => {
              const icons: Record<string, any> = {
                llm_call: Bot,
                http_request: Globe,
                conditional_branch: GitFork,
                approval_gate: ShieldCheck,
                db_write: Database,
                notify: Bell
              };
              const Icon = icons[step.type] || Bot;

              return (
                <div key={idx} className="p-4 rounded-xl bg-gray-900/80 border border-gray-800 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-lg bg-indigo-950 text-indigo-400 text-xs font-bold flex items-center justify-center border border-indigo-800/40">
                        {step.step_order}
                      </span>
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-indigo-400" />
                        <span className="text-xs font-bold text-white uppercase">{step.type.replace('_', ' ')}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleMoveStep(idx, 'up')}
                        disabled={idx === 0}
                        className="p-1 rounded text-gray-400 hover:text-white disabled:opacity-30"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleMoveStep(idx, 'down')}
                        disabled={idx === steps.length - 1}
                        className="p-1 rounded text-gray-400 hover:text-white disabled:opacity-30"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteStep(idx)}
                        className="p-1 rounded text-red-400 hover:text-red-300 ml-2"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Config Editor */}
                  <div>
                    <label className="text-[11px] font-medium text-gray-400 mb-1 block">Step JSON Configuration:</label>
                    <textarea
                      defaultValue={JSON.stringify(step.config, null, 2)}
                      onBlur={(e) => handleUpdateConfig(idx, e.target.value)}
                      className="w-full h-24 bg-gray-950 text-xs text-gray-300 font-mono p-2.5 rounded-lg border border-gray-800 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-gray-800 flex justify-end gap-2 bg-gray-950/60">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/30"
          >
            {saving ? 'Saving Steps...' : 'Save Workflow Changes'}
          </button>
        </div>

      </div>
    </div>
  );
}
