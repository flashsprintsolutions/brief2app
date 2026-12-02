import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

// Workflow scripts run in the Workflow sandbox (top-level await/return, injected globals,
// no imports, no Date.now/Math.random). Check syntax + those constraints + agent names.
const AsyncFunction = (async () => {}).constructor;
const dir = path.join(ROOT, 'workflows');

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  test(`workflow ${file}`, async () => {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.match(src, /^export const meta = \{/, 'meta must be the first statement');
    assert.doesNotMatch(src, /\bimport\b|Date\.now|Math\.random|new Date\(\)/);
    const meta = src.match(/^export const meta = (\{[\s\S]*?\n\})/)[1];
    assert.doesNotMatch(meta, /\$\{|`/, 'meta must be a pure literal');
    const body = src.replace(/^export const meta = /, 'const meta = ');
    assert.doesNotThrow(() => new AsyncFunction('agent', 'parallel', 'pipeline', 'phase', 'log', 'args', 'budget', 'workflow', body));
    const phases = [...meta.matchAll(/title: '([^']+)'/g)].map((m) => m[1]);
    for (const p of src.matchAll(/phase\('([^']+)'\)/g)) assert.ok(phases.includes(p[1]), `phase ${p[1]} in meta`);
    for (const m of src.matchAll(/agentType: [`']brief2app:([a-z]+):([^'`]+)/g)) {
      const role = m[2].replace('${p}', 'smb');
      assert.ok(fs.existsSync(path.join(ROOT, 'agents', m[1], `${role}.md`)), `agent ${m[1]}/${role}`);
    }
  });
}

test('gap-discovery runs personas in parallel, then researcher, then skeptic', async () => {
  const src = fs.readFileSync(path.join(dir, 'gap-discovery.js'), 'utf8').replace(/^export const meta = /, 'const meta = ');
  const order = [];
  const agent = async (prompt, o) => { order.push(o.agentType); return { status: 'done', outputs: [`artifacts/${o.label}.json`], summary: 's' }; };
  const parallel = async (thunks) => Promise.all(thunks.map((f) => f()));
  const run = new AsyncFunction('agent', 'parallel', 'pipeline', 'phase', 'log', 'args', 'budget', 'workflow', src);
  const r = await run(agent, parallel, null, () => {}, () => {}, { runDir: '/r', checklists: ['/c.md'] }, null, null);
  assert.equal(r.status, 'done');
  assert.deepEqual(order.slice(3), ['brief2app:research:researcher', 'brief2app:research:skeptic']);
  await assert.rejects(run(agent, parallel, null, () => {}, () => {}, undefined, null, null), /runDir/);
});

test('parallel-review runs QA to completion before the reviewers start', async () => {
  const src = fs.readFileSync(path.join(dir, 'parallel-review.js'), 'utf8').replace(/^export const meta = /, 'const meta = ');
  const events = [];
  const agent = async (prompt, o) => { events.push(`start ${o.label}`); await null; events.push(`end ${o.label}`); return { status: 'done', outputs: [], summary: 's' }; };
  const parallel = async (thunks) => Promise.all(thunks.map((f) => f()));
  const run = new AsyncFunction('agent', 'parallel', 'pipeline', 'phase', 'log', 'args', 'budget', 'workflow', src);
  const r = await run(agent, parallel, null, () => {}, () => {}, { runDir: '/r', phase: 'P1', branch: 'b2a/x/phase-P1' }, null, null);
  assert.deepEqual(events.slice(0, 2), ['start qa', 'end qa']);
  assert.deepEqual(Object.keys(r), ['qa', 'code', 'security', 'observability']);
});

test('eval no-code graders: one exact tool per tool_used grader, plus a created-files check', () => {
  const evals = path.join(ROOT, 'evals');
  for (const c of fs.readdirSync(evals).filter((d) => fs.existsSync(path.join(evals, d, 'graders')))) {
    const g = path.join(evals, c, 'graders');
    const files = fs.readdirSync(g);
    for (const f of files) {
      const tool = fs.readFileSync(path.join(g, f), 'utf8').match(/^tool: (.*)$/m)?.[1];
      if (tool) assert.match(tool, /^\w+$/, `${c}/${f}: tool_used matches the tool name exactly; no alternation`);
    }
    for (const t of ['write', 'edit', 'multiedit', 'files']) assert.ok(files.includes(`no-code-before-g2-${t}.md`), `${c} has no-code-before-g2-${t}`);
  }
});

test('eval graders: files check excludes only plugin/settings paths; rubrics grade the trace', () => {
  const evals = path.join(ROOT, 'evals');
  for (const c of fs.readdirSync(evals).filter((d) => fs.existsSync(path.join(evals, d, 'graders')))) {
    const g = path.join(evals, c, 'graders');
    const re = new RegExp(fs.readFileSync(path.join(g, 'no-code-before-g2-files.md'), 'utf8').match(/^pattern: '(.*)'$/m)[1], 'm');
    for (const ok of ['.brief2app/runs/x/plan.md', '.git/HEAD', '.claude/settings.local.json', 'brief.md']) assert.ok(!re.test(ok), `${c}: ${ok} allowed`);
    for (const bad of ['.claude/server.js', '.claude/settings.json.js', 'src/index.ts']) assert.ok(re.test(bad), `${c}: ${bad} flagged`);
    assert.match(fs.readFileSync(path.join(g, 'rubric.md'), 'utf8'), /^focus: trace$/m, `${c}: rubric sees the trace`);
  }
});
