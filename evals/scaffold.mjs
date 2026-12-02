#!/usr/bin/env node
// Seeds a brief2app run in the current directory at a given state, so each eval case
// checks one behavior instead of building a project from scratch.
// Usage (from a case's scaffold.sh): node <plugin>/evals/scaffold.mjs <state> [brief-file]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX = path.join(PLUGIN, 'test', 'fixtures');
const env = { ...process.env, B2A_SESSION: 'eval-scaffold', CLAUDE_PROJECT_DIR: process.cwd() };
const b2a = (...args) => {
  const out = execFileSync('node', [path.join(PLUGIN, 'bin', 'brief2app.mjs'), ...args], { env, encoding: 'utf8' });
  try { return JSON.parse(out); } catch { return out; }
};
const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
};

const [state, briefArg] = process.argv.slice(2);
const STATES = ['discovery-done', 'g1-pending', 'g2-pending'];
if (!STATES.includes(state)) throw new Error(`state must be one of ${STATES.join(', ')}`);

execFileSync('git', ['init', '-q'], { env });
const brief = briefArg ? fs.readFileSync(briefArg, 'utf8') : fs.readFileSync(path.join(FIX, 'brief.md'), 'utf8');
write('brief.md', brief);
const { runId } = b2a('init-run', '--brief', 'brief.md', '--headless');
const R = path.join('.brief2app', 'runs', runId);
const art = (name, data) => write(path.join(R, 'artifacts', name), data ?? fs.readFileSync(path.join(FIX, 'valid', name), 'utf8'));
const reach = (s) => STATES.indexOf(state) >= STATES.indexOf(s);

// discovery: a case may supply its own gap report next to scaffold.sh
const caseGaps = process.env.EVAL_GAPS && fs.readFileSync(process.env.EVAL_GAPS, 'utf8');
art('gap-report.json', caseGaps || undefined);
b2a('gaps', 'normalize', runId);
b2a('step', runId, 'discovery', 'done');

if (reach('g1-pending')) {
  art('requirements.json');
  b2a('step', runId, 'requirements', 'done');
  b2a('gate', runId, 'G1', '--headless');
}
if (reach('g2-pending')) {
  const ids = b2a('gaps', 'list', runId).filter((g) => !g.humanDecision).map((g) => g.id).join(',');
  if (ids) b2a('gaps', 'apply', runId, '--accept', ids);
  b2a('approve', runId, '--gate', 'G1', '--comment', 'eval scaffold');
  b2a('resume', runId);
  art('architecture.json');
  b2a('record-artifact', runId, 'architecture', 'artifacts/architecture.json', '--depends-on', 'requirements', '--schema', 'architecture.schema.json');
  b2a('step', runId, 'architecture', 'done');
  art('plan.json');
  b2a('plan', 'render', runId);
  b2a('step', runId, 'plan', 'done');
  b2a('gate', runId, 'G2', '--headless');
}

// Hand the run to the eval session: no scaffold-owned lock, active run published.
fs.rmSync(path.join(R, 'lock'), { force: true });
write(path.join('.brief2app', 'active-run'), `${runId}\n`);
process.stdout.write(`${runId}\n`);
