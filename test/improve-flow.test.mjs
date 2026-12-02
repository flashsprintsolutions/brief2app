import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpProject } from './helpers.mjs';
import { prepare, openPr } from '../lib/improve.mjs';

function recorder(fail = {}) {
  const calls = [];
  const exec = (cmd, args, opts = {}) => {
    calls.push({ cmd, args, env: opts.env });
    const key = `${cmd} ${args[0]} ${args[1] ?? ''}`.trim();
    for (const [k, v] of Object.entries(fail)) {
      if (key.startsWith(k)) {
        const e = new Error(v);
        e.stderr = v;
        throw e;
      }
    }
    if (cmd === 'git' && args.includes('diff')) return 'diff --git a/x b/x\n+line\n';
    if (cmd === 'gh' && args[0] === 'pr') return 'https://github.com/up/brief2app/pull/7\n';
    return 'ok';
  };
  return { exec, calls };
}

test('prepare: clones, branches improve/<date>-<slug>, applies patch, runs checks with token in env only', (t) => {
  const tmp = tmpProject(t);
  const { exec, calls } = recorder({ 'npm test': 'tests failed' });
  const r = prepare({ target: 'up/brief2app', proposal: { slug: 'cap-items', patch: 'diff' }, creds: { token: 'tkn' }, exec, tmpRoot: tmp });
  assert.match(r.branch, /^improve\/\d{8}-cap-items$/);
  assert.deepEqual(r.checks.map((c) => [c.name, c.passed]), [['npm ci', true], ['npm test', false], ['claude plugin validate --strict', true]]);
  assert.deepEqual(calls[0].args.slice(0, 3), ['repo', 'clone', 'up/brief2app']);
  assert.equal(calls[0].env.GH_TOKEN, 'tkn');
  assert.ok(!calls.some((c) => c.args.join(' ').includes('tkn')), 'token never in argv');
  assert.match(r.diff, /\+line/);
  assert.throws(() => prepare({ target: 'a/b', proposal: { slug: 'x' }, creds: {}, exec }), /no patch/);
  const stop = recorder({ 'npm ci': 'no lockfile' });
  assert.equal(prepare({ target: 'a/b', proposal: { slug: 'x', patch: 'p' }, creds: {}, exec: stop.exec, tmpRoot: tmp }).checks.length, 1);
});

test('openPr: direct push to target', () => {
  const { exec, calls } = recorder();
  assert.equal(openPr({ dir: '/w', branch: 'improve/x', target: 'up/brief2app', fork: null, title: 'fix: x', body: 'b', creds: {}, exec }), 'https://github.com/up/brief2app/pull/7');
  assert.deepEqual(calls.find((c) => c.args.includes('push')).args.slice(-2), ['https://github.com/up/brief2app.git', 'improve/x:improve/x']);
  assert.ok(calls.find((c) => c.args[0] === 'pr').args.includes('up:improve/x'));
});

test('openPr: fork push with --head owner:branch, retries without labels', () => {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(args);
    if (cmd === 'gh' && args[0] === 'pr') {
      if (args.includes('--label')) throw new Error('label not found');
      return 'url\n';
    }
    return 'ok';
  };
  assert.equal(openPr({ dir: '/w', branch: 'improve/x', target: 'up/brief2app', fork: 'me/brief2app', title: 't', body: 'b', creds: {}, exec }), 'url');
  assert.ok(calls.some((a) => a[0] === 'repo' && a[1] === 'fork'));
  assert.ok(calls.some((a) => a.includes('https://github.com/me/brief2app.git')));
  assert.ok(calls.filter((a) => a[0] === 'pr').at(-1).includes('me:improve/x'));
});
