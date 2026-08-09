#!/usr/bin/env node
/**
 * Cron Runner for AI Agent Workflow Builder
 * 
 * This script polls /api/triggers/scheduled every minute.
 * It is the background process that drives scheduled workflow triggers.
 * 
 * Usage:
 *   node scripts/cron-runner.js
 *   
 * Environment:
 *   NEXT_PUBLIC_APP_URL - Base URL of the running Next.js app (default: http://localhost:3000)
 *   CRON_SECRET - Secret token for internal cron endpoint authentication
 */

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
const CRON_SECRET = process.env.CRON_SECRET;

console.log(`[CRON RUNNER] Starting. Polling ${APP_URL}/api/triggers/scheduled every 60 seconds`);
console.log(`[CRON RUNNER] Press Ctrl+C to stop`);

async function tick() {
  const now = new Date();
  console.log(`[CRON RUNNER] Tick at ${now.toISOString()}`);

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (CRON_SECRET) {
      headers['Authorization'] = `Bearer ${CRON_SECRET}`;
    }

    const res = await fetch(`${APP_URL}/api/triggers/scheduled`, {
      method: 'POST',
      headers
    });

    if (!res.ok) {
      const text = await res.text();
      console.error(`[CRON RUNNER] Error response: ${res.status} ${text}`);
      return;
    }

    const data = await res.json();
    console.log(`[CRON RUNNER] Result:`, JSON.stringify(data));
  } catch (err) {
    console.error(`[CRON RUNNER] Request failed:`, err.message);
  }
}

// Run immediately on start
tick();

// Then every 60 seconds
setInterval(tick, 60_000);
