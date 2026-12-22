const fs = require('node:fs');

function classify(pr, sha) {
  if (pr.headRefOid !== sha) return 'stale';
  if (pr.state === 'MERGED') return 'merged';
  if (pr.state !== 'OPEN') return 'closed';
  if (pr.mergeable === 'CONFLICTING') return 'conflict';
  const checks = pr.statusCheckRollup || [];
  const outcomes = checks.map(
    (c) => c.state || (c.status === 'COMPLETED' ? c.conclusion : 'PENDING')
  );
  if (
    outcomes.some((v) =>
      [
        'FAILED',
        'FAILURE',
        'ERROR',
        'CANCELLED',
        'TIMED_OUT',
        'ACTION_REQUIRED',
        'STARTUP_FAILURE',
        'STALE',
      ].includes(v)
    )
  )
    return 'failed';
  if (
    pr.reviewDecision === 'CHANGES_REQUESTED' ||
    pr.threads.some((t) => !t.isResolved && !t.isOutdated)
  )
    return 'feedback';
  if (
    !outcomes.includes('SUCCESS') ||
    outcomes.some((v) => !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(v))
  )
    return 'pending';
  return 'checks-passed';
}

function github(run, git, ensure) {
  function origin() {
    const url = git('remote', 'get-url', 'origin');
    const match =
      /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(
        url
      );
    ensure(match, 'Expected GitHub.com origin');
    return match[1];
  }
  const gh = (...args) => run('gh', ...args);
  const json = (...args) => JSON.parse(gh(...args));
  function threads(repo, id) {
    const [owner, name] = repo.split('/');
    const query = `query($owner:String!,$name:String!,$number:Int!,$endCursor:String){
      repository(owner:$owner,name:$name){pullRequest(number:$number){
        reviewThreads(first:50,after:$endCursor){pageInfo{hasNextPage endCursor}
          nodes{id isResolved isOutdated path line comments(last:5){totalCount nodes{body url}}}
        }
      }}
    }`;
    const pages = json(
      'api',
      'graphql',
      '--hostname',
      'github.com',
      '--paginate',
      '--slurp',
      '-f',
      'query=' + query,
      '-f',
      'owner=' + owner,
      '-f',
      'name=' + name,
      '-F',
      'number=' + id
    );
    return pages.flatMap((p) => p.data.repository.pullRequest.reviewThreads.nodes);
  }
  function inspect(kind, id) {
    ensure(/^[1-9]\d*$/.test(id), 'Expected GitHub number');
    const repo = origin();
    if (kind === 'issue')
      return json(
        'issue',
        'view',
        id,
        '-R',
        repo,
        '--json',
        'number,url,state,title,body,labels,comments'
      );
    const pr = json(
      'pr',
      'view',
      id,
      '-R',
      repo,
      '--json',
      'number,url,title,body,state,headRefOid,headRefName,baseRefName,isCrossRepository,isDraft,mergeable,reviewDecision,statusCheckRollup,reviews,comments,mergeCommit'
    );
    return { ...pr, threads: threads(repo, id) };
  }
  function publish(s, snap, title, body) {
    const repo = origin();
    ensure(
      git('remote', 'get-url', '--push', '--all', 'origin') === git('remote', 'get-url', 'origin'),
      'Unexpected push target'
    );
    ensure(!s.pr || s.pr.repo === repo, 'Origin changed');
    ensure(
      fs.statSync(body).isFile() && body !== '-' && fs.readFileSync(body, 'utf8').trim(),
      'Provide a nonempty PR description'
    );
    const baseRef = 'refs/heads/' + s.base;
    const topicRef = 'refs/heads/' + s.branch;
    const remote = git('ls-remote', 'origin', baseRef, topicRef)
      .split('\n')
      .map((row) => row.split('\t'));
    ensure(
      remote.find((r) => r[1] === baseRef)?.[0] === snap.baseSha,
      'Update local base and reverify'
    );
    const previous = remote.find((r) => r[1] === topicRef)?.[0];
    const matches = json(
      'pr',
      'list',
      '-R',
      repo,
      '--head',
      s.branch,
      '--state',
      'all',
      '--json',
      'number,url,state,baseRefName,isCrossRepository,headRefOid,isDraft'
    ).filter((p) => !p.isCrossRepository);
    const existing = matches.find((p) => p.state === 'OPEN');
    ensure(!existing || existing.isDraft === true, 'Existing PR is not a draft');
    ensure(!matches.length || existing, 'Branch already closed or merged');
    ensure(
      !existing || (existing.baseRefName === s.base && existing.headRefOid === previous),
      'PR target changed'
    );
    ensure(!s.pr || existing?.number === s.pr.number, 'PR identity changed');
    ensure(
      !previous || previous === snap.sha || (s.pr && previous === s.pr.sha),
      'Remote branch changed. Inspect manually'
    );
    if (previous !== snap.sha) git('push', 'origin', snap.sha + ':' + topicRef);
    const url =
      existing?.url ||
      gh(
        'pr',
        'create',
        '-R',
        repo,
        '--head',
        s.branch,
        '--base',
        s.base,
        '--title',
        title,
        '--body-file',
        body,
        '--draft'
      );
    const number = Number(url.split('/').pop());
    ensure(
      url.toLowerCase() === 'https://github.com/' + repo.toLowerCase() + '/pull/' + number &&
        number > 0,
      'Verify PR URL manually'
    );
    return { repo, number, url, sha: snap.sha };
  }
  function status(s) {
    ensure(origin() === s.pr.repo, 'Origin changed');
    const pr = inspect('inspect', String(s.pr.number));
    ensure(
      pr.headRefName === s.branch && !pr.isCrossRepository && pr.baseRefName === s.base,
      'PR identity changed'
    );
    const state = classify(pr, git('rev-parse', 'HEAD'));
    return {
      state,
      sha: pr.headRefOid,
      merge: pr.mergeCommit?.oid,
      reviewDecision: pr.reviewDecision,
      draft: pr.isDraft,
      threads: pr.threads
        .filter((t) => !t.isResolved)
        .map((t) => ({ id: t.id, outdated: t.isOutdated })),
      checks: (pr.statusCheckRollup || []).map((c) => ({
        name: c.name || c.context,
        result: c.conclusion || c.state || c.status,
      })),
    };
  }
  return { inspect, publish, status };
}
module.exports = { classify, github };
