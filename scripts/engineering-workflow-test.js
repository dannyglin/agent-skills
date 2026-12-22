const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync, execFileSync } = require('node:child_process');
const cli = join(__dirname, '../skills/engineering-orchestrator/scripts/flow.sh');

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'flow-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    ...process.env,
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[key];
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  const commit = (path = 'src/app.js') => {
    writeFileSync(join(cwd, path), Math.random().toString());
    git('add', path);
    git('commit', '-qm', 'change');
  };
  require('node:fs').mkdirSync(join(cwd, 'src'));
  commit();
  function flow(...args) {
    const result = spawnSync('bash', [cli, ...args], { cwd, env, encoding: 'utf8' });
    if (result.status !== 0) throw Error(result.stderr);
    return JSON.parse(result.stdout);
  }
  const start = () => flow('start', '42', 'main', 'small', 'src');
  const ready = () => {
    start();
    commit();
    flow('check', '42', process.execPath, '-e', 'process.exit(0)');
    flow('review', '42', 'Test and diff checked');
  };
  return { cwd, env, git, commit, flow, start, ready };
}

test('resume, reject stale evidence, retain metrics', (t) => {
  const { ready, flow, commit } = fixture(t);
  ready();
  assert.equal(flow('resume', '42').ready, true);
  commit();
  assert.equal(flow('resume', '42').ready, false);
  assert.equal(flow('metrics').tasks, 1);
});
test('scope and failed checks block publication', (t) => {
  const { flow, ready, commit } = fixture(t);
  ready();
  assert.throws(() => flow('check', '42', 'true'), /pinned/);
  assert.equal(flow('resume', '42').ready, true);
  commit('unrelated');
  assert.throws(() => flow('check', '42', 'true'), /scope/);
});
test('worktrees isolate edits, reject bad IDs and wrong branches', (t) => {
  const { flow, cwd, git } = fixture(t);
  assert.throws(() => flow('start', '../escape', 'main', 'small', 'src'), /ID/);
  const target = join(cwd, 'work');
  flow('worktree', '12', 'main', target);
  assert.equal(git('branch', '--show-current'), 'main');
  assert.ok(existsSync(join(target, '.git')));
});

const { classify, github } = require('../skills/engineering-orchestrator/lib/github');
const pr = {
  isDraft: true,
  number: 7,
  state: 'OPEN',
  baseRefName: 'main',
  headRefName: 'task/42',
  headRefOid: 'abc',
  threads: [],
  statusCheckRollup: [{ state: 'SUCCESS' }],
};
test('no false green when checks are absent, failed, stale, or disputed', () => {
  for (const [change, result] of [
    [{}, 'checks-passed'],
    [{ state: 'MERGED' }, 'merged'],
    [{ state: 'CLOSED' }, 'closed'],
    [{ headRefOid: 'other' }, 'stale'],
    [{ statusCheckRollup: [] }, 'pending'],
    [{ statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'FAILURE' }] }, 'failed'],
    [{ threads: [{ isResolved: false }] }, 'feedback'],
    [{ reviewDecision: 'CHANGES_REQUESTED' }, 'feedback'],
    [{ mergeable: 'CONFLICTING' }, 'conflict'],
    [{ statusCheckRollup: [{ state: 'ERROR' }] }, 'failed'],
  ])
    assert.equal(classify({ ...pr, ...change }, 'abc'), result);
});
test('GitHub adapter pins verified commit, paginates threads and reuses open PR', () => {
  const url = 'https://github.com/a/b/pull/7';
  const calls = [];
  let remote = 'base\trefs/heads/main',
    listed = [];
  const git = (cmd, ...args) => {
    if (cmd === 'remote') return 'git@github.com:a/b.git';
    if (cmd === 'rev-parse') return 'abc';
    if (cmd === 'ls-remote') return remote;
    if (cmd === 'push') calls.push(args);
    else throw Error(cmd);
  };
  const run = (bin, cmd, action, ...args) => {
    assert.equal(bin, 'gh');
    if (cmd === 'api') {
      assert.ok(args.includes('--paginate'));
      return JSON.stringify(
        [1, 2].map((id) => ({
          data: { repository: { pullRequest: { reviewThreads: { nodes: [{ id }] } } } },
        }))
      );
    }
    if (action === 'list') return JSON.stringify(listed);
    if (action === 'view') return JSON.stringify(pr);
    assert.ok(args.includes('--draft'));
    calls.push(action);
    return url;
  };
  const api = github(run, git, assert.ok);
  const s = { branch: 'task/42', base: 'main' };
  const publish = () => api.publish(s, { sha: 'abc', baseSha: 'base' }, 'Test', __filename);
  s.pr = publish();
  remote += '\nabc\trefs/heads/task/42';
  listed = [{ ...pr, url }];
  assert.deepEqual(publish(), s.pr);
  assert.deepEqual(calls, [['origin', 'abc:refs/heads/task/42'], 'create']);
  assert.equal(api.status(s).threads.length, 2);
  remote = 'changed\trefs/heads/main';
  assert.throws(publish, /base/);
});
test('new base, dirty tree, and switches invalidate readiness', (t) => {
  const { ready, git, commit, cwd, flow } = fixture(t);
  ready();
  writeFileSync(join(cwd, 'new'), 'change');
  assert.equal(flow('resume', '42').ready, false);
  rmSync(join(cwd, 'new'));
  git('switch', '-q', 'main');
  assert.throws(() => flow('review', '42', 'ok'), /Switch/);
  commit('README.md');
  git('switch', '-q', 'task/42');
  assert.equal(flow('resume', '42').ready, false);
});
test('retry budget and recurring feedback survive restart', (t) => {
  const { flow, ready, git, cwd } = fixture(t);
  ready();
  const file = join(cwd, '.git/engineering-flow/42.json');
  const s = JSON.parse(readFileSync(file));
  s.pr = { sha: git('rev-parse', 'HEAD') };
  s.remote = { state: 'failed', sha: git('rev-parse', 'HEAD') };
  writeFileSync(file, JSON.stringify(s));
  flow('retry', '42', 'fix parser');
  assert.throws(() => flow('retry', '42', 'fix parser'), /Repeated/);
  flow('retry', '42', 'update fixture');
  assert.throws(() => flow('retry', '42', 'repeat'), /exhausted/);
  flow('feedback', '42', 'logging', 'accepted');
  flow('feedback', '42', 'logging', 'deferred');
  assert.deepEqual(flow('metrics').recurringFeedback, ['logging']);
});
test('failed suite invalidates approval until all pinned commands pass again', (t) => {
  const { env, start, commit, flow, cwd } = fixture(t);
  start();
  commit();
  const suite = join(cwd, '.git', 'suite.json');
  writeFileSync(
    suite,
    JSON.stringify([
      [process.execPath, '-v'],
      [process.execPath, '-e', 'process.exit(Number(process.env.FAIL||0))'],
    ])
  );
  flow('check', '42', '--suite', suite);
  flow('review', '42', 'full diff');
  env.FAIL = '1';
  assert.throws(() => flow('check', '42'), /failed/);
  assert.throws(() => flow('publish', '42', 'title', suite, '--push-draft'), /passing checks/);
  assert.equal(flow('resume', '42').next, 'check');
  env.FAIL = '0';
  assert.equal(flow('check', '42').next, 'review');
});
test('launcher gives publication rights only to explicit draft mode', () => {
  const launcher = join(__dirname, 'engineer');
  const preview = (mode, id) =>
    execFileSync('bash', [launcher, '--preview', mode, id], { encoding: 'utf8' });
  assert.match(preview('draft', '42'), /I authorize pushing/);
  for (const mode of ['review', 'feedback', 'local', 'resume', 'repair', 'plan', 'post-merge'])
    assert.doesNotMatch(preview(mode, '42'), /I authorize pushing/);
  assert.equal(spawnSync('bash', [launcher, '--preview', 'draft', '42; whoami']).status, 2);
});

test('draft to CI repair to post-merge lifecycle using a fake provider', (t) => {
  const { ready, git, flow, cwd, env, commit } = fixture(t);
  const bin = join(cwd, '.git');
  const body = join(bin, 'body.md');
  writeFileSync(body, 'PR summary');
  git('remote', 'add', 'origin', 'https://github.com/example/demo.git');
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  env.REAL_GIT = realGit;
  env.PATH = bin + ':' + env.PATH;
  env.BASE = git('rev-parse', 'HEAD');
  writeFileSync(
    join(bin, 'git'),
    `#!/bin/bash
case "$1" in
  ls-remote)
    printf '%s\\trefs/heads/main\\n' "$BASE"
    if [[ -n "$PREV" ]]; then printf '%s\\trefs/heads/task/42\\n' "$PREV"; fi ;;
  push) exit 0 ;;
  *) exec "$REAL_GIT" "$@" ;;
esac
`,
    { mode: 0o755 }
  );
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env node
const {PREV,STATE,RESULT}=process.env
const pr={isDraft:true,number:3,headRefName:'task/42',headRefOid:PREV,baseRefName:'main',state:STATE,
  mergeCommit:STATE==='MERGED'?{oid:'merge'}:null,
  statusCheckRollup:[{state:RESULT}],url:'https://github.com/example/demo/pull/3'}
const op=process.argv[3]
if(op==='create') console.log(pr.url)
else if(op==='list') console.log(JSON.stringify(PREV?[pr]:[]))
else if(op==='view') console.log(JSON.stringify(pr))
else if(op==='graphql') console.log('[{"data":{"repository":{"pullRequest":{"reviewThreads":{"nodes":[]}}}}}]')
else process.exit(2)
`,
    { mode: 0o755 }
  );
  ready();
  const publish = () => flow('publish', '42', 'Title', body, '--push-draft');
  assert.equal(publish().pr.number, 3);
  env.PREV = git('rev-parse', 'HEAD');
  env.STATE = 'OPEN';
  env.RESULT = 'FAILURE';
  assert.equal(flow('watch', '42', '1').next, 'diagnose-ci');
  flow('retry', '42', 'fix regression');
  commit();
  flow('check', '42');
  flow('review', '42', 'regression verified');
  assert.equal(publish().pr.number, 3);
  env.PREV = git('rev-parse', 'HEAD');
  env.RESULT = 'SUCCESS';
  assert.equal(flow('sync', '42').next, 'confirm-required-reviews');
  assert.throws(() => flow('post-merge', '42', 'fake'), /Confirm merge/);
  env.STATE = 'MERGED';
  assert.equal(flow('post-merge', '42', 'smoke checks passed').next, 'complete');
  assert.equal(flow('metrics').merged, 1);
});
test('read-only commands leave the checkout and task directory untouched', (t) => {
  const { flow, cwd, git, start } = fixture(t);
  assert.equal(flow('onboard').branch, 'main');
  assert.equal(flow('metrics').tasks, 0);
  assert.equal(flow('route', 'critical').maxReviewers, 3);
  const dir = join(cwd, '.git', 'engineering-flow');
  assert.equal(existsSync(dir), false);
  assert.equal(git('status', '--porcelain'), '');
  start();
  const lock = join(dir, '42.json.lock');
  writeFileSync(lock, 'writer');
  assert.equal(flow('resume', '42').next, 'implement');
  assert.throws(() => flow('note', '42', 'locked'), /EEXIST/);
  assert.equal(readFileSync(lock, 'utf8'), 'writer');
});
