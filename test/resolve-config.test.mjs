import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject, write, fakeFetch } from './helpers.mjs';
import {
  resolveConfig, parseRef, findOrgSource, mergeLayers, migrate, ConfigError, loadRefText, MAX_BYTES, managedDir,
} from '../lib/resolve-config.mjs';
import { sha256 } from '../lib/fsutil.mjs';

const ORG = 'schemaVersion: 1\norg: acme\nlocked: [auth.provider]\nauth: { provider: auth0 }\nbudgets: { perRunUsdMax: 99 }\n';
const noCreds = () => ({ source: 'none', canCreatePr: false });

test('no config anywhere: defaults with provenance', async (t) => {
  const dir = tmpProject(t);
  const eff = await resolveConfig({ projectRoot: dir });
  assert.equal(eff.sources.length, 1);
  assert.equal(eff.sources[0].layer, 'defaults');
  assert.equal(eff.config.budgets.perRunUsdMax, 150);
  assert.equal(eff.provenance['budgets.perRunUsdMax'], 'defaults');
  assert.deepEqual(eff.conflicts, []);
});

test('source resolution order: flag > env > userConfig > project file > managed > defaults', async (t) => {
  const dir = tmpProject(t);
  const mk = (name) => write(path.join(dir, `${name}.yaml`), `schemaVersion: 1\norg: ${name}\n`);
  write(path.join(dir, '.brief2app', 'org-config.yaml'), 'schemaVersion: 1\norg: projectfile\n');
  write(path.join(managedDir(), 'brief2app', 'org-config.yaml'), 'schemaVersion: 1\norg: managed\n');
  const env = { BRIEF2APP_ORG_CONFIG: mk('env') };
  assert.equal(findOrgSource({ flag: mk('flag'), env, userConfigPath: mk('uc'), projectRoot: dir }).layer, 'flag');
  assert.equal(findOrgSource({ env, userConfigPath: mk('uc'), projectRoot: dir }).layer, 'env');
  assert.equal(findOrgSource({ env: {}, userConfigPath: mk('uc'), projectRoot: dir }).layer, 'userConfig');
  assert.equal(findOrgSource({ env: {}, userConfigPath: '', projectRoot: dir }).layer, 'project-file');
  fs.rmSync(path.join(dir, '.brief2app', 'org-config.yaml'));
  assert.equal(findOrgSource({ env: {}, projectRoot: dir }).layer, 'managed');
  fs.rmSync(path.join(managedDir(), 'brief2app', 'org-config.yaml'));
  assert.equal(findOrgSource({ env: {}, projectRoot: dir }), null);
  const eff = await resolveConfig({ projectRoot: dir, flag: path.join(dir, 'flag.yaml') });
  assert.equal(eff.config.org, 'flag');
  assert.equal(eff.provenance.org, 'org:flag');
});

test('blank or unsubstituted userConfig orgConfigPath falls back without error', async (t) => {
  const dir = tmpProject(t);
  for (const v of ['', '   ', '${user_config.orgConfigPath}']) {
    assert.equal(findOrgSource({ env: {}, userConfigPath: v, projectRoot: dir }), null);
    const eff = await resolveConfig({ projectRoot: dir, userConfigPath: v });
    assert.equal(eff.sources.length, 1);
  }
});

test('parseRef: local, ~, https, github, pin, rejects http and bad pins', (t) => {
  const dir = tmpProject(t);
  assert.equal(parseRef('./a.yaml', dir).path, path.join(dir, 'a.yaml'));
  assert.equal(parseRef('~/x.yaml', dir).kind, 'local');
  assert.deepEqual(
    (({ kind, owner, repo, path: p, ref }) => ({ kind, owner, repo, p, ref }))(parseRef('github:acme/eng/brief2app/org.yaml@v3', dir)),
    { kind: 'github', owner: 'acme', repo: 'eng', p: 'brief2app/org.yaml', ref: 'v3' },
  );
  const pinned = parseRef(`https://c.example.com/o.yaml#sha256=${'a'.repeat(64)}`, dir);
  assert.equal(pinned.pin, 'a'.repeat(64));
  assert.equal(pinned.url, 'https://c.example.com/o.yaml');
  assert.throws(() => parseRef('http://x.example.com/o.yaml', dir), /Only https/);
  assert.throws(() => parseRef('x.yaml#sha256=abc', dir), /Invalid sha256 pin/);
  assert.throws(() => parseRef('github:acme/eng/../../etc@v1', dir), /Invalid github ref/);
  assert.throws(() => parseRef('', dir), /Empty/);
});

test('https ref: fetched, cached, served from cache within TTL', async (t) => {
  const dir = tmpProject(t);
  const url = 'https://cfg.example.com/org.yaml';
  const f = fakeFetch({ [url]: { body: ORG, headers: { etag: '"v1"' } } });
  const a = await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: f, creds: noCreds });
  assert.equal(a.config.org, 'acme');
  assert.equal(a.sources[1].fromCache, false);
  const b = await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: f, creds: noCreds });
  assert.equal(b.sources[1].fromCache, true);
  assert.equal(f.calls.length, 1);
});

test('https ref: sends auth header from env; revalidates with ETag after TTL (304)', async (t) => {
  const dir = tmpProject(t);
  const url = 'https://cfg.example.com/org.yaml';
  const f = fakeFetch((u, init, n) => (n === 1 ? { body: ORG, headers: { etag: '"v1"' } } : { status: 304 }));
  const env = { ...process.env, BRIEF2APP_ORG_CONFIG_AUTH: 'Bearer abc' };
  await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: f, env, creds: noCreds });
  assert.equal(f.calls[0].init.headers.Authorization, 'Bearer abc');
  const later = Date.now() + 2 * 60 * 60 * 1000;
  const eff = await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: f, env, now: later, creds: noCreds });
  assert.equal(f.calls[1].init.headers['If-None-Match'], '"v1"');
  assert.equal(eff.config.org, 'acme');
});

test('fetch failure uses last good cached copy with a warning', async (t) => {
  const dir = tmpProject(t);
  const url = 'https://cfg.example.com/org.yaml';
  await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: fakeFetch({ [url]: { body: ORG } }), creds: noCreds });
  const eff = await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: fakeFetch({}), now: Date.now() + 1e9, creds: noCreds });
  assert.equal(eff.config.org, 'acme');
  assert.match(eff.warnings[0], /Using cached copy/);
});

test('fetch failure without cache: defaults + warning, or fail closed when required', async (t) => {
  const dir = tmpProject(t);
  const url = 'https://cfg.example.com/org.yaml';
  const eff = await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: fakeFetch({}), creds: noCreds });
  assert.match(eff.warnings[0], /unavailable/);
  await assert.rejects(
    resolveConfig({ projectRoot: dir, flag: url, fetchImpl: fakeFetch({}), env: { BRIEF2APP_REQUIRE_ORG_CONFIG: '1' }, creds: noCreds }),
    /requireOrgConfig/,
  );
});

test('requireOrgConfig from a previously cached config fails closed later', async (t) => {
  const dir = tmpProject(t);
  const url = 'https://cfg.example.com/org.yaml';
  await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: fakeFetch({ [url]: { body: `${ORG}requireOrgConfig: true\n` } }), creds: noCreds });
  fs.rmSync(path.join(process.env.B2A_CACHE_DIR), { recursive: true, force: true, filter: () => true });
  fs.mkdirSync(process.env.B2A_CACHE_DIR, { recursive: true });
  // body/meta gone but the require marker is part of the cache dir too; simulate marker survival:
  fs.writeFileSync(path.join(process.env.B2A_CACHE_DIR, `${sha256(url)}.require`), '1');
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: url, fetchImpl: fakeFetch({}), creds: noCreds }), /requireOrgConfig/);
});

test('requireOrgConfig in managed config with no source fails closed', async (t) => {
  const dir = tmpProject(t);
  write(path.join(managedDir(), 'brief2app', 'org-config.yaml'), 'schemaVersion: 1\nrequireOrgConfig: true\n');
  const eff = await resolveConfig({ projectRoot: dir }); // managed config itself is the source
  assert.equal(eff.config.requireOrgConfig, true);
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: 'https://cfg.example.com/x.yaml', fetchImpl: fakeFetch({}), creds: noCreds }), /requireOrgConfig/);
});

test('github ref: contents API with raw accept, ref and token', async (t) => {
  const dir = tmpProject(t);
  const api = 'https://api.github.com/repos/acme/eng/contents/brief2app/org.yaml?ref=v3';
  const f = fakeFetch({ [api]: { body: ORG } });
  const eff = await resolveConfig({ projectRoot: dir, flag: 'github:acme/eng/brief2app/org.yaml@v3', fetchImpl: f, creds: () => ({ token: 'tkn' }) });
  assert.equal(eff.config.org, 'acme');
  assert.equal(f.calls[0].init.headers.Accept, 'application/vnd.github.raw');
  assert.equal(f.calls[0].init.headers.Authorization, 'Bearer tkn');
});

test('hash pin mismatch is an error; match passes', async (t) => {
  const dir = tmpProject(t);
  const file = write(path.join(dir, 'org.yaml'), ORG);
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: `${file}#sha256=${'0'.repeat(64)}` }), /pin mismatch/);
  const eff = await resolveConfig({ projectRoot: dir, flag: `${file}#sha256=${sha256(ORG)}` });
  assert.equal(eff.config.org, 'acme');
});

test('redirect to another host is rejected; same-host redirect followed', async (t) => {
  const dir = tmpProject(t);
  const url = 'https://cfg.example.com/org.yaml';
  const evil = fakeFetch({ [url]: { status: 302, headers: { location: 'https://evil.example.net/x' } } });
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: url, fetchImpl: evil, creds: noCreds }), /Refusing redirect/);
  const ok = fakeFetch({ [url]: { status: 301, headers: { location: '/v2/org.yaml' } }, 'https://cfg.example.com/v2/org.yaml': { body: ORG } });
  assert.equal((await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: ok, creds: noCreds })).config.org, 'acme');
});

test('retries 5xx then succeeds', async (t) => {
  const dir = tmpProject(t);
  const url = 'https://cfg.example.com/org.yaml';
  const f = fakeFetch((u, i, n) => (n < 3 ? { status: 503 } : { body: ORG }));
  assert.equal((await resolveConfig({ projectRoot: dir, flag: url, fetchImpl: f, creds: noCreds })).config.org, 'acme');
  assert.equal(f.calls.length, 3);
});

test('size limit enforced', async (t) => {
  const dir = tmpProject(t);
  const url = 'https://cfg.example.com/big.yaml';
  const f = fakeFetch({ [url]: { body: `schemaVersion: 1\nguidelines: "${'x'.repeat(MAX_BYTES)}"\n` } });
  await assert.rejects(loadRefText(parseRef(url, dir), { fetchImpl: f }), /exceeds/);
});

test('extends chain merges base first; cycle and depth errors', async (t) => {
  const dir = tmpProject(t);
  write(path.join(dir, 'base.yaml'), 'schemaVersion: 1\norg: base\nlocked: [cloud.target]\ncloud: { target: gcp }\nquality: { coverageMin: 70 }\n');
  write(path.join(dir, 'team.yaml'), 'schemaVersion: 1\nextends: ./base.yaml\norg: team\ncloud: { target: aws }\nquality: { coverageMin: 90 }\n');
  const eff = await resolveConfig({ projectRoot: dir, flag: path.join(dir, 'team.yaml') });
  assert.equal(eff.config.org, 'team');
  assert.equal(eff.config.cloud.target, 'gcp');
  assert.equal(eff.config.quality.coverageMin, 90);
  assert.deepEqual(eff.conflicts.map((c) => c.key), ['cloud.target']);
  assert.match(eff.provenance['cloud.target'], /^extends:/);

  write(path.join(dir, 'a.yaml'), 'schemaVersion: 1\nextends: ./b.yaml\n');
  write(path.join(dir, 'b.yaml'), 'schemaVersion: 1\nextends: ./a.yaml\n');
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: path.join(dir, 'a.yaml') }), /cycle/);

  for (const [n, next] of [['l0', 'l1'], ['l1', 'l2'], ['l2', 'l3'], ['l3', 'l4']]) write(path.join(dir, `${n}.yaml`), `schemaVersion: 1\nextends: ./${next}.yaml\n`);
  write(path.join(dir, 'l4.yaml'), 'schemaVersion: 1\n');
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: path.join(dir, 'l0.yaml') }), /deeper than 3/);
});

test('locked keys: project config and brief cannot override; conflicts listed; deep-merge objects, arrays replace', async (t) => {
  const dir = tmpProject(t);
  write(path.join(dir, 'org.yaml'), 'schemaVersion: 1\nlocked: [auth.provider, security]\nauth: { provider: auth0, mfa: optional }\nsecurity: { sast: [semgrep] }\nlicensing: { denylist: [AGPL-3.0, SSPL-1.0] }\n');
  write(path.join(dir, '.brief2app', 'project-config.yaml'), 'auth: { mfa: required }\nlicensing: { denylist: [GPL-3.0] }\nsecurity: { sast: [codeql] }\n');
  const eff = await resolveConfig({ projectRoot: dir, flag: path.join(dir, 'org.yaml'), briefPreferences: { auth: { provider: 'cognito' } } });
  assert.equal(eff.config.auth.provider, 'auth0');
  assert.equal(eff.config.auth.mfa, 'required');
  assert.deepEqual(eff.config.licensing.denylist, ['GPL-3.0']);
  assert.deepEqual(eff.config.security.sast, ['semgrep']);
  assert.deepEqual(eff.conflicts.map((c) => `${c.key}<-${c.attemptedBy}`).sort(), ['auth.provider<-brief', 'security.sast<-project']);
  assert.equal(eff.provenance['auth.mfa'], 'project');
  assert.equal(eff.provenance['auth.provider'], 'org:flag');
});


test('validation: unknown top-level key errors, x- keys allowed, secrets rejected, schemaVersion checked', async (t) => {
  const dir = tmpProject(t);
  write(path.join(dir, 'bad.yaml'), 'schemaVersion: 1\nfoo: 1\n');
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: path.join(dir, 'bad.yaml') }), /must NOT have additional properties "foo"/);
  write(path.join(dir, 'x.yaml'), 'schemaVersion: 1\nx-team: { slack: "#eng" }\n');
  assert.ok(await resolveConfig({ projectRoot: dir, flag: path.join(dir, 'x.yaml') }));
  write(path.join(dir, 's.yaml'), `schemaVersion: 1\nguidelines: "token ${'ghp'}_abcdefghijklmnopqrstuvwxyz0123456789AB"\n`);
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: path.join(dir, 's.yaml') }), /look like secrets at: guidelines/);
  write(path.join(dir, 'v.yaml'), 'schemaVersion: 2\n');
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: path.join(dir, 'v.yaml') }), /not supported/);
  write(path.join(dir, 'y.yaml'), 'schemaVersion: 1\nauth: !!js/function "x"\n');
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: path.join(dir, 'y.yaml') }), ConfigError);
  write(path.join(dir, 'g.yaml'), `schemaVersion: 1\nguidelines: "${'a'.repeat(4001)}"\n`);
  await assert.rejects(resolveConfig({ projectRoot: dir, flag: path.join(dir, 'g.yaml') }), /guidelines/);
});

test('selfImprove plugin option applies only when no config layer set it', async (t) => {
  const dir = tmpProject(t);
  const a = await resolveConfig({ projectRoot: dir, userSelfImprove: 'local' });
  assert.equal(a.config.selfImprove.mode, 'local');
  assert.equal(a.provenance['selfImprove.mode'], 'userConfig');
  write(path.join(dir, 'o.yaml'), 'schemaVersion: 1\nselfImprove: { mode: off }\n');
  const b = await resolveConfig({ projectRoot: dir, flag: path.join(dir, 'o.yaml'), userSelfImprove: 'on' });
  assert.equal(b.config.selfImprove.mode, 'off');
  await assert.rejects(resolveConfig({ projectRoot: dir, userSelfImprove: 'yes' }), /off\|local\|on/);
  assert.equal((await resolveConfig({ projectRoot: dir, userSelfImprove: '${user_config.selfImprove}' })).config.selfImprove.mode, 'on');
});

test('mergeLayers: later layer replaces subtree provenance', () => {
  const r = mergeLayers([{ name: 'a', data: { x: { y: 1, z: 2 } } }, { name: 'b', data: { x: { y: 3 } } }]);
  assert.deepEqual(r.config.x, { y: 3, z: 2 });
  assert.equal(r.provenance['x.y'], 'b');
  assert.equal(r.provenance['x.z'], 'a');
});

test('migrate', () => {
  assert.equal(migrate({ schemaVersion: 1 }).changed, false);
  assert.equal(migrate({ org: 'x' }).config.schemaVersion, 1);
  assert.throws(() => migrate({ schemaVersion: 9 }), /newer/);
});
