#!/usr/bin/env node
/**
 * Safe push: type-check -> push -> verify the remote actually has our commit.
 *
 * Usage:
 *   npm run safe-push            # push current branch to origin
 *   npm run safe-push -- --skip-typecheck
 *
 * Exit code 0 = push verified on remote. Non-zero = something failed (see banner + push-status.log).
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const args = new Set(process.argv.slice(2));
const LOG_FILE = 'push-status.log';
const remote = 'origin';

const run = (cmd, cmdArgs, opts = {}) =>
  spawnSync(cmd, cmdArgs, { encoding: 'utf8', shell: process.platform === 'win32', ...opts });

const git = (...gitArgs) => run('git', gitArgs);
const out = (result) => `${result.stdout || ''}${result.stderr || ''}`.trim();

const log = (line) => {
  const stamped = `[${new Date().toISOString()}] ${line}`;
  try {
    appendFileSync(LOG_FILE, `${stamped}\n`);
  } catch {
    // logging is best-effort
  }
};

const banner = (ok, title, details = []) => {
  const bar = '='.repeat(64);
  const mark = ok ? 'PUSH OK' : 'PUSH FAILED';
  console.log(`\n${bar}\n  ${mark}: ${title}`);
  for (const line of details) console.log(`  ${line}`);
  console.log(`${bar}\n`);
  if (!ok) process.stdout.write('\u0007'); // terminal bell on failure
  log(`${mark}: ${title}${details.length ? ` | ${details.join(' | ')}` : ''}`);
};

const fail = (title, details = []) => {
  banner(false, title, details);
  process.exit(1);
};

// 1) Branch + remote sanity
const branch = out(git('rev-parse', '--abbrev-ref', 'HEAD'));
if (!branch || branch === 'HEAD') fail('Detached HEAD', ['Check out a branch before pushing.']);

const dirty = out(git('status', '--porcelain', '--untracked-files=no'));
if (dirty) {
  console.log('Warning: uncommitted tracked changes will NOT be pushed:\n' + dirty + '\n');
  log(`Uncommitted tracked changes present at push time:\n${dirty}`);
}

const fetchResult = git('fetch', remote, branch);
if (fetchResult.status !== 0) {
  fail('Could not reach remote', [out(fetchResult).split('\n')[0] || 'git fetch failed', 'Check network / GitHub credentials.']);
}

const behind = Number(out(git('rev-list', '--count', `HEAD..${remote}/${branch}`)) || '0');
if (behind > 0) {
  fail(`Local ${branch} is behind ${remote}/${branch} by ${behind} commit(s)`, [
    `Run: git pull --rebase ${remote} ${branch}`,
    'Then re-run: npm run safe-push',
  ]);
}

const localHead = out(git('rev-parse', 'HEAD'));
const ahead = Number(out(git('rev-list', '--count', `${remote}/${branch}..HEAD`)) || '0');
if (ahead === 0) {
  banner(true, `Nothing to push; ${branch} already matches ${remote}`, [`HEAD ${localHead.slice(0, 8)}`]);
  process.exit(0);
}

// 2) Type-check (the same check that failed the App Hosting rollout)
if (!args.has('--skip-typecheck')) {
  console.log('Type-checking (tsc --noEmit)...');
  const tsc = run('npx', ['tsc', '--noEmit', '-p', '.'], { stdio: 'inherit', encoding: undefined });
  if (tsc.status !== 0) {
    fail('Type check failed - push aborted', [
      'Fix the TypeScript errors above (they would fail the App Hosting build).',
      'Override only if you must: npm run safe-push -- --skip-typecheck',
    ]);
  }
}

// 2b) Optional full production build (isolated dir, safe while `npm run dev` is running)
if (args.has('--build')) {
  console.log('Running production build check (npm run build:check)...');
  const build = run('npm', ['run', 'build:check'], { stdio: 'inherit', encoding: undefined });
  if (build.status !== 0) {
    fail('Production build failed - push aborted', ['Fix the build errors above before pushing.']);
  }
}

// 3) Push
console.log(`Pushing ${ahead} commit(s) to ${remote}/${branch}...`);
// Type-check already ran above, so skip the pre-push hook's duplicate run (when we did check).
const push = args.has('--skip-typecheck') ? git('push', remote, branch) : git('push', '--no-verify', remote, branch);
if (push.status !== 0) {
  fail('git push was rejected or errored', out(push).split('\n').slice(-6));
}

// 4) Verify the remote really has our commit
const lsRemote = out(git('ls-remote', remote, `refs/heads/${branch}`));
const remoteHead = lsRemote.split(/\s+/)[0] || '';
if (remoteHead !== localHead) {
  fail('Push reported success but remote HEAD does not match', [
    `local  ${localHead.slice(0, 8)}`,
    `remote ${remoteHead ? remoteHead.slice(0, 8) : '(unknown)'}`,
  ]);
}

banner(true, `${remote}/${branch} is now at ${localHead.slice(0, 8)}`, [
  `${ahead} commit(s) pushed and verified on remote.`,
  'Check the App Hosting / GitHub Actions rollout for the build result.',
]);
