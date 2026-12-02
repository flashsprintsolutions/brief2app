#!/usr/bin/env node
// Stop / SubagentStop: record token usage from the transcript into ledger.jsonl, then
// check run/phase budgets. At 80% warn; at 100% mark the run blocked (budget) — the
// policy guard then refuses further Agent calls. Fails open with a logged warning.
import fs from 'node:fs';
import path from 'node:path';
import { runHook, isMain, projectRootOf, activeRun, readJsonSafe, hookLog } from './_hook.mjs';
import { record, check, usageFromTranscript } from '../../lib/budget.mjs';
import { writeJson } from '../../lib/fsutil.mjs';

function seenIds(runDir) {
  const f = path.join(runDir, 'ledger-seen.json');
  return { file: f, set: new Set(readJsonSafe(f) || []) };
}

export function decide(input, { env = process.env } = {}) {
  const projectRoot = projectRootOf(input, env);
  const run = activeRun(projectRoot);
  if (!run?.dir || !fs.existsSync(run.dir)) return { exitCode: 0, stdout: '' };
  const state = readJsonSafe(path.join(run.dir, 'run-state.json')) || {};
  const effective = readJsonSafe(path.join(run.dir, 'effective-config.json'));
  const isSub = input.hook_event_name === 'SubagentStop';
  const transcript = isSub ? input.agent_transcript_path : input.transcript_path;
  const role = isSub ? String(input.agent_type || 'subagent').split(':').pop() : 'orchestrator';

  if (transcript && fs.existsSync(transcript)) {
    const seen = seenIds(run.dir);
    const { byModel, ids } = usageFromTranscript(fs.readFileSync(transcript, 'utf8'), seen.set);
    for (const [model, t] of Object.entries(byModel)) {
      record(run.dir, { role, model, ...t, ...(state.currentPhase ? { phase: state.currentPhase } : {}), ...(input.agent_id ? { agentId: input.agent_id } : {}) });
    }
    if (ids.length) writeJson(seen.file, [...seen.set]);
  }

  const result = check(run.dir, { budgets: effective?.config?.budgets, overrides: state.budgetOverrides, phase: state.currentPhase });
  if (result.level === 'ok') return { exitCode: 0, stdout: '' };
  hookLog(run, { role: 'budget-check', level: result.level, messages: result.messages });
  if (result.level === 'stop' && state.status !== 'blocked') {
    state.status = 'blocked';
    state.blockedReason = 'budget';
    state.updatedAt = new Date().toISOString();
    writeJson(path.join(run.dir, 'run-state.json'), state);
  }
  const prefix = result.level === 'stop' ? 'brief2app: run blocked: budget. ' : 'brief2app budget warning: ';
  return { exitCode: 0, stdout: JSON.stringify({ systemMessage: prefix + result.messages.join('; ') }) };
}

if (isMain(import.meta.url)) runHook((input) => decide(input), { failClosed: false });
