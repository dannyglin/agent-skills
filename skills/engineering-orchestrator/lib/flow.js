const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { github } = require('./github');
const levels = ['trivial', 'small', 'medium', 'large', 'critical'];
const run = (bin, ...args) =>
  execFileSync(bin, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  }).trimEnd();
const git = (...args) => run('git', ...args);
const requireThat = (ok, message) => {
  if (!ok) throw Error(message);
};
const clean = () =>
  requireThat(!git('status', '--porcelain'), 'Preserve or finish outstanding changes first');
const head = () => git('rev-parse', 'HEAD');
const branch = () => git('branch', '--show-current');
const now = () => new Date().toISOString();
const unique = (rows) => [...new Set(rows)];

function inventory() {
  const files = git('ls-files', '-z').split('\0').filter(Boolean);
  const signals =
    /(^|\/)(AGENTS\.md|CLAUDE\.md|CONTRIBUTING.*|README.*|CODEOWNERS|.*lock|package.json|pyproject.toml|Cargo.toml|go.mod|Makefile|pom.xml|.*[Tt][Ee][Mm][Pp][Ll][Aa][Tt][Ee].*|\.github\/workflows\/.*)$/;
  return {
    root: process.cwd(),
    branch: branch(),
    head: head(),
    dirty: !!git('status', '--porcelain'),
    files: files.length,
    signals: files.filter((f) => signals.test(f)).slice(0, 100),
    recent: git('log', '-6', '--format=%h %s').split('\n'),
  };
}

function route(level) {
  const n = levels.indexOf(level);
  requireThat(n >= 0, 'Choose ' + levels.join(', '));
  return {
    skills: [
      'context-engineering',
      'git-workflow-and-versioning',
      ...(n > 0 ? ['test-driven-development', 'incremental-implementation'] : []),
      ...(n > 1 ? ['planning-and-task-breakdown'] : []),
      ...(n > 2 ? ['spec-driven-development', 'doubt-driven-development'] : []),
      ...(n > 3 ? ['security-and-hardening', 'shipping-and-launch'] : []),
      'code-review-and-quality',
    ],
    maxReviewers: [0, 1, 1, 2, 3][n],
    maxRepairs: [1, 2, 3, 3, 3][n],
  };
}

function snapshot(s) {
  const sha = head();
  const baseSha = git('rev-parse', '--verify', 'refs/heads/' + s.base);
  const files = git('diff', '--no-renames', '--name-only', '-z', baseSha + '...' + sha)
    .split('\0')
    .filter(Boolean);
  const outside = files.filter((f) => !s.scope.some((p) => f === p || f.startsWith(p + '/')));
  const dirty = !!git('status', '--porcelain');
  const current = branch() === s.branch && !dirty && files.length > 0 && !outside.length;
  const verified = !!(current && s.pass === sha && s.baseSha === baseSha);
  return {
    sha,
    baseSha,
    files,
    outside,
    dirty,
    verified,
    ready: verified && s.review?.sha === sha,
  };
}

function nextAction(s, snap) {
  if (s.closed) return 'complete';
  if (branch() !== s.branch) return 'switch-branch';
  if (s.remote?.state === 'stale') return 'inspect-remote-head';
  if (s.remote?.state === 'closed') return 'stop';
  if (s.remote?.state === 'merged') return 'verify-deployment';
  if (snap.outside.length) return 'resolve-scope';
  if (snap.dirty) return 'inspect-uncommitted';
  if (!snap.files.length) return 'implement';
  if (!snap.verified) return 'check';
  if (!snap.ready) return 'review';
  if (!s.pr) return 'await-publish-authorization';
  if (s.pr.sha !== snap.sha) return 'update-pr';
  if (s.remote?.sha !== snap.sha) return 'sync';
  const actions = {
    failed: s.attempts >= s.maxRepairs ? 'escalate' : 'diagnose-ci',
    feedback: 'triage-feedback',
    conflict: 'resolve-conflicts',
    pending: 'watch',
    'checks-passed': 'confirm-required-reviews',
  };
  return actions[s.remote.state] || 'inspect';
}

function main([cmd, id, ...args]) {
  if (!cmd || cmd === 'help' || cmd === '--help')
    return {
      usage: [
        'onboard',
        'route LEVEL',
        'start ID BASE LEVEL PATH...',
        'worktree ID BASE DEST',
        'note ID TEXT',
        'resume ID',
        'check ID PROGRAM [ARG...]',
        'check ID --suite FILE',
        'check ID (repeat pinned checks)',
        'review ID SUMMARY',
        'issue NUMBER',
        'inspect PR_NUMBER',
        'publish ID TITLE BODY_FILE --push-draft',
        'sync ID',
        'watch ID [POLLS]',
        'retry ID REASON',
        'feedback ID CATEGORY DECISION',
        'post-merge ID EVIDENCE',
        'metrics',
      ],
      levels,
    };
  process.chdir(git('rev-parse', '--show-toplevel'));
  if (cmd === 'onboard') return inventory();
  if (cmd === 'route') return route(id);
  const dir = path.join(
    git('rev-parse', '--path-format=absolute', '--git-common-dir'),
    'engineering-flow'
  );
  const readonly = ['metrics', 'issue', 'inspect', 'resume'].includes(cmd);
  if (!readonly) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  if (cmd === 'metrics') {
    const all = (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
      .filter((f) => f.endsWith('.json'))
      .map(read);
    const events = all.flatMap((s) => s.events);
    const count = (type) => events.filter((e) => e.type === type).length;
    const categories = events.filter((e) => e.type === 'feedback').map((e) => e.category);
    return {
      tasks: all.length,
      merged: all.filter((s) => s.closed).length,
      checks: count('pass') + count('fail'),
      failures: count('fail'),
      repairs: count('retry'),
      firstCheckPass: all.filter(
        (s) => s.events.find((e) => ['pass', 'fail'].includes(e.type))?.type === 'pass'
      ).length,
      recurringFeedback: unique(categories).filter(
        (c) => categories.filter((x) => x === c).length >= 2
      ),
    };
  }
  requireThat(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id || ''), 'Invalid task ID');
  const gh = github(run, git, requireThat);
  if (cmd === 'issue' || cmd === 'inspect') return gh.inspect(cmd, id);
  const name = id + '.json';
  const file = path.join(dir, name);
  const lock = file + '.lock';
  if (!readonly) fs.closeSync(fs.openSync(lock, 'wx', 0o600));
  try {
    const [first, second, ...scope] = args;
    const topic = 'task/' + id;
    let s;
    if (cmd === 'start' || cmd === 'worktree') {
      requireThat(!fs.existsSync(file), 'Task exists. Use resume');
      requireThat(first && !first.startsWith('-'), 'Expected local base branch');
      git('check-ref-format', 'refs/heads/' + first);
      const base = git('rev-parse', '--verify', 'refs/heads/' + first);
      if (cmd === 'worktree') {
        const dest = path.resolve(second);
        git('worktree', 'add', '-b', topic, dest, base);
        return { dest, branch: topic, next: 'Run start inside this worktree' };
      }
      const routing = route(second);
      requireThat(
        scope.length &&
          scope.every(
            (p) =>
              p &&
              p !== '.' &&
              !path.isAbsolute(p) &&
              path.normalize(p) === p &&
              !p.startsWith('../') &&
              p !== '..' &&
              !p.endsWith('/')
          ),
        'Expected repository-relative scope paths'
      );
      clean();
      requireThat(first !== topic, 'Base cannot be the topic branch');
      if (branch() !== topic) git('switch', '-c', topic, base);
      requireThat(head() === base, 'Start before implementing changes');
      s = {
        id,
        base: first,
        branch: topic,
        level: second,
        scope,
        ...routing,
        events: [],
        attempts: 0,
      };
    } else s = read(name);
    const save = (type, data = {}) => {
      s.events.push({ type, at: now(), sha: head(), ...data });
      const tmp = file + '.' + process.pid;
      fs.writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, file);
    };
    if (cmd === 'start') save('start');
    const status = () => {
      const snap = snapshot(s);
      return { ...s, ...snap, next: nextAction(s, snap) };
    };
    if (['start', 'resume'].includes(cmd)) return status();
    requireThat(!s.closed, 'Task already closed');
    requireThat(branch() === s.branch, 'Switch to ' + s.branch);
    if (cmd === 'note' || cmd === 'feedback') {
      requireThat(first && (cmd === 'note' || second), 'Provide a note or category and decision');
      save(cmd, cmd === 'note' ? { text: first } : { category: first, decision: second });
    } else if (cmd === 'check') {
      const before = snapshot(s);
      clean();
      requireThat(before.files.length, 'Commit task changes before checking');
      requireThat(!before.outside.length, 'Outside scope: ' + before.outside.join(', '));
      const checks =
        first === '--suite'
          ? JSON.parse(fs.readFileSync(second, 'utf8'))
          : first
            ? [args]
            : s.checks;
      requireThat(
        Array.isArray(checks) &&
          checks.length &&
          checks.every(
            (c) => Array.isArray(c) && c[0] && c.every((arg) => typeof arg === 'string')
          ),
        'Supply a program or JSON array of argument arrays'
      );
      requireThat(
        !s.checks || JSON.stringify(s.checks) === JSON.stringify(checks),
        'Cannot replace pinned checks'
      );
      s.checks = checks;
      s.pass = null;
      s.review = null;
      save('checking');
      let after;
      for (const [program, ...argv] of checks) {
        const result = spawnSync(program, argv, { stdio: ['ignore', 2, 2], timeout: 1800000 });
        after = snapshot(s);
        if (
          result.status !== 0 ||
          after.sha !== before.sha ||
          after.baseSha !== before.baseSha ||
          branch() !== s.branch ||
          git('status', '--porcelain')
        ) {
          save('fail', { program, exit: result.status });
          throw Error('Verification failed or tree changed: ' + program);
        }
      }
      s.pass = after.sha;
      s.baseSha = after.baseSha;
      save('pass');
    } else if (cmd === 'review') {
      requireThat(
        first?.trim() && snapshot(s).verified,
        'Verify current change and supply review evidence'
      );
      s.review = { sha: head(), summary: first };
      save('review', { summary: first });
    } else if (cmd === 'publish') {
      const snap = snapshot(s);
      if (s.remote?.state === 'failed' && s.remote.sha !== snap.sha)
        requireThat(
          s.events.some((e) => e.type === 'retry' && e.sha === s.remote.sha),
          'Record the CI diagnosis before publishing a correction'
        );
      requireThat(
        snap.ready && args[2] === '--push-draft' && first && second,
        'Require passing checks, review and --push-draft'
      );
      s.pr = gh.publish(s, snap, first, second);
      delete s.remote;
      save('publish', { pr: s.pr });
    } else if (cmd === 'sync' || cmd === 'watch' || cmd === 'post-merge') {
      requireThat(s.pr, 'Publish first');
      const polls = cmd === 'watch' ? Number(first || 10) : 1;
      requireThat(Number.isInteger(polls) && polls >= 1 && polls <= 60, 'Use 1–60 polls');
      for (let i = 0; i < polls; i++) {
        s.remote = gh.status(s);
        save('sync', { state: s.remote.state });
        if (s.remote.state !== 'pending' || i + 1 === polls) break;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);
      }
      if (cmd === 'post-merge') {
        requireThat(
          s.remote.state === 'merged' && s.remote.merge && first?.trim(),
          'Confirm merge and supply deployment evidence'
        );
        s.closed = true;
        save('post-merge', { evidence: first });
      }
    } else if (cmd === 'retry') {
      requireThat(
        first && s.pr?.sha === head() && s.remote?.state === 'failed' && s.remote.sha === head(),
        'Sync a failed head and describe a new repair'
      );
      requireThat(
        s.attempts < s.maxRepairs &&
          !s.events.some((e) => e.type === 'retry' && e.reason === first),
        'Repeated or exhausted repair'
      );
      s.attempts++;
      save('retry', { reason: first });
    } else throw Error('Unknown command. See help');
    return status();
  } finally {
    if (!readonly) fs.unlinkSync(lock);
  }
}
try {
  console.log(JSON.stringify(main(process.argv.slice(2)), null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
