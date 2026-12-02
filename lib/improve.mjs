// Self-improvement: save retros locally, prepare a change in a temp clone, open the PR.
// Nothing leaves the machine before G5 is approved (enforced in bin: improve open-pr).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeJson, readJsonIfExists, atomicWrite } from './fsutil.mjs';
import { childEnv } from './gh-auth.mjs';

export const retrosDir = (home = os.homedir()) => path.join(home, '.brief2app', 'retros');

export function saveLocal(retro, { home } = {}) {
  const dir = path.join(retrosDir(home), retro.runId);
  writeJson(path.join(dir, 'retro.json'), retro);
  for (const p of retro.proposals) if (p.patch) atomicWrite(path.join(dir, `${p.slug}.patch`), p.patch);
  return dir;
}

/** Most recent N retros (by run id, which sorts by time). */
export function recentRetros({ home, limit = 10 } = {}) {
  const dir = retrosDir(home);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().reverse().slice(0, limit)
    .map((id) => readJsonIfExists(path.join(dir, id, 'retro.json')))
    .filter(Boolean);
}

export function branchName(slug, date = new Date()) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Error(`invalid slug ${slug}`);
  return `improve/${date.toISOString().slice(0, 10).replace(/-/g, '')}-${slug}`;
}

export const digest = (s) => createHash('sha256').update(s).digest('hex');

// Env names that look like credentials; stripped before running patch-controlled code.
const SECRET_ENV = /TOKEN|SECRET|PASSW|API_?KEY|PRIVATE_?KEY|CREDENTIAL|AUTH|COOKIE|SESSION|^AWS_|^AZURE_|^GOOGLE_APPLICATION/i;

/** Env for untrusted proposal checks: no credentials, and gh pointed at an empty config dir. */
export function checkEnv(base = process.env, ghConfigDir) {
  const env = Object.fromEntries(Object.entries(base).filter(([k]) => !SECRET_ENV.test(k)));
  return { ...env, GH_CONFIG_DIR: ghConfigDir, GIT_TERMINAL_PROMPT: '0' };
}

function run(cmd, args, opts) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 600_000, ...opts });
}

/**
 * Clone target, branch, apply patch, run tests and plugin validation.
 * @returns {{dir, branch, diff, checks: {name, passed, output}[]}}
 */
export function prepare({ target, proposal, creds, exec = run, tmpRoot = os.tmpdir() }) {
  if (!proposal.patch) throw new Error(`proposal ${proposal.slug} has no patch`);
  const dir = fs.mkdtempSync(path.join(tmpRoot, 'b2a-improve-'));
  const env = childEnv(creds);
  exec('gh', ['repo', 'clone', target, dir, '--', '--depth', '50'], { env });
  const branch = branchName(proposal.slug);
  exec('git', ['-C', dir, 'checkout', '-b', branch], { env });
  const patchFile = path.join(dir, '..', `${path.basename(dir)}.patch`);
  fs.writeFileSync(patchFile, proposal.patch);
  exec('git', ['-C', dir, 'apply', '--whitespace=nowarn', patchFile], { env });
  // npm ci/test and validate execute code from the patch: never give them credentials.
  // ponytail: env-strip only, no sandbox (HOME, keychain and network stay reachable); see docs/SECURITY.md.
  const untrusted = checkEnv(process.env, path.join(dir, '..', `${path.basename(dir)}.gh`));
  const checks = [];
  for (const [name, cmd, args] of [
    ['npm ci', 'npm', ['ci', '--no-audit', '--no-fund']],
    ['npm test', 'npm', ['test']],
    ['claude plugin validate --strict', 'claude', ['plugin', 'validate', '--strict', '.']],
  ]) {
    try {
      const output = exec(cmd, args, { cwd: dir, env: untrusted });
      checks.push({ name, passed: true, output: output.slice(-2000) });
    } catch (err) {
      checks.push({ name, passed: false, output: String(err.stdout || '').slice(-1000) + String(err.stderr || err.message).slice(-1000) });
      if (name === 'npm ci') break;
    }
  }
  exec('git', ['-C', dir, 'add', '-A'], { env });
  const diff = exec('git', ['-C', dir, 'diff', '--cached'], { env });
  return { dir, branch, diff, checks };
}

/** The diff to publish: staged changes, or the saved commit once open-pr has committed. */
export function currentDiff(dir, commit, exec = run) {
  if (!commit) return exec('git', ['-C', dir, 'diff', '--cached']);
  const head = exec('git', ['-C', dir, 'rev-parse', 'HEAD']).trim();
  if (head !== commit) throw new Error(`workdir HEAD ${head} is not the prepared commit ${commit}`);
  return exec('git', ['-C', dir, 'diff', `${commit}^`, commit]);
}

export function prBody(proposal, checks) {
  return [
    '## Problem',
    proposal.rationale,
    '',
    '## Change',
    `Files: ${proposal.files.map((f) => `\`${f}\``).join(', ')}`,
    '',
    '## Expected effect',
    proposal.expectedEffect || 'See problem statement.',
    '',
    '## How it was tested',
    ...checks.map((c) => `- ${c.passed ? '✅' : '❌'} \`${c.name}\``),
    '',
    'Proposed by the brief2app retro agent and reviewed by a developer before submission.',
  ].join('\n');
}

/**
 * Commit, push (target or fork) and open the PR. Returns PR URL.
 * Resumable: progress (commit, pushed, url) is written to `state` and persisted via `save` after
 * each step, so a retry skips what already happened.
 */
export function openPr({ dir, branch, target, fork, title, body, creds, exec = run, state = {}, save = () => {} }) {
  if (state.url) return state.url;
  const env = childEnv(creds);
  if (!state.commit) {
    exec('git', ['-C', dir, 'commit', '-m', title], { env });
    state.commit = exec('git', ['-C', dir, 'rev-parse', 'HEAD'], { env }).trim();
    save(state);
  }
  const headOwner = (fork || target).split('/')[0];
  if (!state.pushed) {
    if (fork) exec('gh', ['repo', 'fork', target, '--clone=false'], { env });
    // gh as a per-command credential helper: works with GH_TOKEN alone; token never in argv or URL.
    exec('git', ['-C', dir, '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
      'push', `https://github.com/${fork || target}.git`, `${branch}:${branch}`], { env });
    state.pushed = true;
    save(state);
  }
  const base = ['pr', 'create', '--repo', target, '--head', `${headOwner}:${branch}`, '--title', title, '--body', body];
  try {
    state.url = exec('gh', [...base, '--label', 'self-improvement', '--label', 'scope:generic'], { cwd: dir, env }).trim();
  } catch {
    // Labels may not exist on the target (or the user cannot apply them from a fork).
    state.url = exec('gh', base, { cwd: dir, env }).trim();
  }
  save(state);
  return state.url;
}
