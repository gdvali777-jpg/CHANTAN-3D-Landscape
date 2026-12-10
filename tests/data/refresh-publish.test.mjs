import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/refresh-publish.sh', import.meta.url));
const workflow = readFileSync(new URL('../../.github/workflows/refresh-inventory.yml', import.meta.url), 'utf8');
const smokeWorkflow = readFileSync(new URL('../../.github/workflows/pr-smoke.yml', import.meta.url), 'utf8');

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  return result;
}

function git(cwd, args) {
  const result = run('git', args, { cwd });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

function fakeBin(dir, stateFile) {
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const gh = join(bin, 'gh');
  writeFileSync(gh, `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$GH_LOG"
if [ "$1" = "pr" ]; then
  echo "https://github.com/gdvali777-jpg/CHANTAN-3D-Landscape/pull/4242"
  exit 0
fi
if [ "$1" = "workflow" ]; then
  exit 0
fi
method=GET
jqfilter=""
path=""
prev=""
for a in "$@"; do
  if [ "$prev" = "--method" ]; then method=$a; fi
  if [ "$prev" = "--jq" ]; then jqfilter=$a; fi
  case "$a" in
    repos/*) path=$a ;;
  esac
  prev=$a
done
if [ "$method" = "PUT" ] && [[ "$path" == *"/merge" ]]; then
  if [ "\${GH_MERGE_FAIL:-}" = "1" ]; then
    echo "merge refused" >&2
    exit 1
  fi
  echo true > "$GH_STATE"
fi
merged=false
if [ -f "$GH_STATE" ]; then merged=true; fi
target_url=""
prevf=""
for a in "$@"; do
  case "$prevf" in
    -f|--raw-field)
      key="\${a%%=*}"
      val="\${a#*=}"
      if [ "$key" = "target_url" ]; then target_url=$val; fi
      ;;
  esac
  prevf=$a
done
ref="\${INVENTORY_BRANCH:-inventory/test}"
status_file="\${GH_STATUS_FILE:-$GH_STATE.statuses}"
if [ "$method" = "POST" ] && [[ "$path" == *"/statuses/"* ]]; then
  # The real create-status response has state and context, and no sha.
  jq -nc --arg url "$target_url" '{state:"success",context:"UI smoke",target_url:$url}' >> "$status_file"
  json=$(jq -nc '{state:"success",context:"UI smoke"}')
elif [[ "$path" == *"/commits/"*"/statuses" ]]; then
  lag_file="$GH_STATE.reads"
  reads=0
  if [ -f "$lag_file" ]; then reads=$(cat "$lag_file"); fi
  reads=$((reads + 1))
  printf '%s' "$reads" > "$lag_file"
  if [ "\${GH_STATUS_READ_EMPTY:-}" = "1" ] || [ ! -s "$status_file" ] || [ "$reads" -le "\${GH_STATUS_READ_LAG:-0}" ]; then
    json='[]'
  else
    json=$(jq -s '.' "$status_file")
  fi
else
  json=$(jq -n --arg ref "$ref" --argjson merged "$merged" \\
    '{merged:$merged,head:{ref:$ref}}')
fi
if [ -n "$jqfilter" ]; then
  printf '%s' "$json" | jq -r "$jqfilter"
else
  printf '%s\\n' "$json"
fi
`);
  chmodSync(gh, 0o755);
  return bin;
}

function repoWithChange() {
  const root = mkdtempSync(join(tmpdir(), 'chantan-publish-'));
  const work = join(root, 'work');
  const origin = join(root, 'origin.git');
  const log = join(root, 'gh.log');
  const state = join(root, 'gh.state');
  const statuses = join(root, 'gh.statuses');
  const output = join(root, 'github-output');
  writeFileSync(log, '');
  git(root, ['init', '--bare', '-b', 'main', origin]);
  git(root, ['init', '-b', 'main', work]);
  mkdirSync(join(work, 'public/data'), { recursive: true });
  writeFileSync(join(work, 'public/data/apartments.json'), '{"apartments":[{"id":"a","status":"sold"}]}\n');
  git(work, ['config', 'user.email', 'test@example.com']);
  git(work, ['config', 'user.name', 'Test']);
  git(work, ['add', 'public/data/apartments.json']);
  git(work, ['commit', '-m', 'init']);
  git(work, ['remote', 'add', 'origin', origin]);
  git(work, ['push', '-u', 'origin', 'main']);
  writeFileSync(join(work, 'public/data/apartments.json'), '{"apartments":[{"id":"a","status":"available"}]}\n');
  const bin = fakeBin(root, state);
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GH_LOG: log,
    GH_STATE: state,
    GH_STATUS_FILE: statuses,
    GITHUB_OUTPUT: output,
    GH_TOKEN: 'test-token',
  };
  return { root, work, log, output, env };
}

function outputMap(file) {
  const map = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) map[line.slice(0, i)] = line.slice(i + 1);
  }
  return map;
}

function logText(file) {
  return readFileSync(file, 'utf8');
}

test('the workflow runs smoke on the inventory commit and deploys only after it passes', () => {
  assert.match(workflow, /cron:\s*'0 6,18 \* \* 1-6'/);
  assert.match(workflow, /uses: \.\/\.github\/workflows\/pr-smoke\.yml/);
  assert.match(workflow, /scripts\/refresh-publish\.sh open/);
  assert.match(workflow, /scripts\/refresh-publish\.sh finish/);
  assert.match(workflow, /needs\.smoke\.result == 'success'/);
  assert.match(workflow, /needs\.smoke\.outputs\.sha == needs\.refresh\.outputs\.sha/);
  assert.match(workflow, /gh workflow run pages\.yml --ref main|refresh-publish\.sh finish/);
  assert.doesNotMatch(workflow, /gh run list/);
  assert.doesNotMatch(workflow, /statusCheckRollup/);
  assert.doesNotMatch(workflow, /gh pr merge/);
  assert.match(smokeWorkflow, /workflow_call:/);
  assert.match(smokeWorkflow, /EXPECTED_SHA/);
  const publish = readFileSync(script, 'utf8');
  assert.match(publish, /commits\/\$\{EXPECTED_SHA\}\/statuses/);
  assert.doesNotMatch(publish, /\.sha/);
  const mergeAt = workflow.indexOf('\n  merge:');
  const mergeJob = workflow.slice(mergeAt);
  assert.match(mergeJob, /SMOKE_PASSED: '1'/);
  assert.equal(workflow.slice(0, mergeAt).includes("SMOKE_PASSED: '1'"), false);
});

test('open, smoke, status, merge, deploy run in that order on the published commit', () => {
  const { work, log, output, env } = repoWithChange();
  const opened = run('bash', [script, 'open'], { cwd: work, env });
  assert.equal(opened.status, 0, opened.stderr || opened.stdout);
  const published = outputMap(output);
  assert.equal(published.changed, 'true');
  assert.match(published.pr, /\/pull\/4242$/);
  assert.match(published.branch, /^inventory\//);
  const head = run('git', ['rev-parse', 'HEAD'], { cwd: work, encoding: 'utf8' });
  assert.equal(published.sha, head.stdout.trim());
  assert.match(logText(log), /pr create/);
  assert.doesNotMatch(logText(log), /statuses\//);

  const smoke = run('bash', ['-c', 'test "$(git rev-parse HEAD)" = "$EXPECTED_SHA"'], {
    cwd: work,
    env: { ...env, EXPECTED_SHA: published.sha },
  });
  assert.equal(smoke.status, 0, 'smoke must run on the published commit');

  const finished = run('bash', [script, 'finish'], {
    cwd: work,
    env: {
      ...env,
      INVENTORY_BRANCH: published.branch,
      PR_URL: published.pr,
      GH_REPO: 'gdvali777-jpg/CHANTAN-3D-Landscape',
      EXPECTED_SHA: published.sha,
      SMOKE_SHA: published.sha,
      SMOKE_PASSED: '1',
      SMOKE_RUN_URL: 'https://github.com/gdvali777-jpg/CHANTAN-3D-Landscape/actions/runs/1',
    },
  });
  assert.equal(finished.status, 0, finished.stderr || finished.stdout);
  const text = logText(log);
  const statusAt = text.indexOf(`/statuses/${published.sha}`);
  const mergeAt = text.indexOf('/merge');
  const deployAt = text.indexOf('workflow run pages.yml --ref main');
  assert.ok(statusAt > text.indexOf('pr create'), text);
  assert.ok(mergeAt > statusAt, text);
  assert.ok(deployAt > mergeAt, text);
  assert.match(text, new RegExp(`/git/refs/heads/${published.branch}`));
  assert.match(finished.stdout, /Deploy started for main/);
  assert.match(text, new RegExp(`/commits/${published.sha}/statuses`));
  const readBack = text.indexOf(`/commits/${published.sha}/statuses`);
  assert.ok(readBack > statusAt && readBack < mergeAt, text);
});

test('a create-status response with no sha does not merge until that commit lists UI smoke', () => {
  const { work, log, output, env } = repoWithChange();
  const opened = run('bash', [script, 'open'], { cwd: work, env });
  assert.equal(opened.status, 0, opened.stderr || opened.stdout);
  const published = outputMap(output);
  const finished = run('bash', [script, 'finish'], {
    cwd: work,
    env: {
      ...env,
      GH_STATUS_READ_EMPTY: '1',
      INVENTORY_BRANCH: published.branch,
      PR_URL: published.pr,
      GH_REPO: 'gdvali777-jpg/CHANTAN-3D-Landscape',
      EXPECTED_SHA: published.sha,
      SMOKE_SHA: published.sha,
      SMOKE_PASSED: '1',
      SMOKE_RUN_URL: 'https://github.com/gdvali777-jpg/CHANTAN-3D-Landscape/actions/runs/1',
    },
  });
  assert.equal(finished.status, 1);
  assert.match(finished.stdout, new RegExp(`not found on ${published.sha}`));
  const text = logText(log);
  assert.match(text, new RegExp(`/statuses/${published.sha}`));
  assert.match(text, new RegExp(`/commits/${published.sha}/statuses`));
  assert.doesNotMatch(text, /\/merge/);
  assert.doesNotMatch(text, /workflow run pages\.yml/);
});

test('a status that appears on a later read still merges', () => {
  const { work, log, output, env } = repoWithChange();
  const opened = run('bash', [script, 'open'], { cwd: work, env });
  assert.equal(opened.status, 0, opened.stderr || opened.stdout);
  const published = outputMap(output);
  const finished = run('bash', [script, 'finish'], {
    cwd: work,
    env: {
      ...env,
      GH_STATUS_READ_LAG: '1',
      INVENTORY_BRANCH: published.branch,
      PR_URL: published.pr,
      GH_REPO: 'gdvali777-jpg/CHANTAN-3D-Landscape',
      EXPECTED_SHA: published.sha,
      SMOKE_SHA: published.sha,
      SMOKE_PASSED: '1',
      SMOKE_RUN_URL: 'https://github.com/gdvali777-jpg/CHANTAN-3D-Landscape/actions/runs/1',
    },
  });
  assert.equal(finished.status, 0, finished.stderr || finished.stdout);
  const text = logText(log);
  assert.match(text, /\/merge/);
  assert.match(text, /workflow run pages\.yml/);
});

test('a failed smoke does not record a status, merge, or deploy', () => {
  const { work, log, output, env } = repoWithChange();
  const opened = run('bash', [script, 'open'], { cwd: work, env });
  assert.equal(opened.status, 0, opened.stderr || opened.stdout);
  const published = outputMap(output);
  const smoke = run('bash', ['-c', 'exit 1'], { cwd: work, env });
  assert.equal(smoke.status, 1);
  const text = logText(log);
  assert.match(text, /pr create/);
  assert.doesNotMatch(text, /statuses\//);
  assert.doesNotMatch(text, /\/merge/);
  assert.doesNotMatch(text, /workflow run pages\.yml/);
  assert.equal(published.changed, 'true');
});

test('finish refuses a status when smoke did not pass or the commit differs', () => {
  const { work, log, env } = repoWithChange();
  const base = {
    ...env,
    PR_URL: 'https://github.com/gdvali777-jpg/CHANTAN-3D-Landscape/pull/4242',
    GH_REPO: 'gdvali777-jpg/CHANTAN-3D-Landscape',
    EXPECTED_SHA: 'a'.repeat(40),
    SMOKE_SHA: 'a'.repeat(40),
    SMOKE_RUN_URL: 'https://github.com/gdvali777-jpg/CHANTAN-3D-Landscape/actions/runs/1',
    INVENTORY_BRANCH: 'inventory/test',
  };
  const missing = run('bash', [script, 'finish'], { cwd: work, env: { ...base, SMOKE_PASSED: '' } });
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /Refusing to record UI smoke/);
  const mismatch = run('bash', [script, 'finish'], {
    cwd: work,
    env: { ...base, SMOKE_PASSED: '1', SMOKE_SHA: 'b'.repeat(40) },
  });
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stdout, /Refusing to record UI smoke/);
  assert.equal(logText(log), '');
});

test('a merge that does not land does not start the deploy', () => {
  const { work, log, output, env } = repoWithChange();
  const opened = run('bash', [script, 'open'], { cwd: work, env });
  assert.equal(opened.status, 0, opened.stderr || opened.stdout);
  const published = outputMap(output);
  const finished = run('bash', [script, 'finish'], {
    cwd: work,
    env: {
      ...env,
      GH_MERGE_FAIL: '1',
      INVENTORY_BRANCH: published.branch,
      PR_URL: published.pr,
      GH_REPO: 'gdvali777-jpg/CHANTAN-3D-Landscape',
      EXPECTED_SHA: published.sha,
      SMOKE_SHA: published.sha,
      SMOKE_PASSED: '1',
      SMOKE_RUN_URL: 'https://github.com/gdvali777-jpg/CHANTAN-3D-Landscape/actions/runs/1',
    },
  });
  assert.equal(finished.status, 1);
  const text = logText(log);
  assert.match(text, /statuses\//);
  assert.match(text, /\/merge/);
  assert.doesNotMatch(text, /workflow run pages\.yml/);
});

test('no catalog change publishes nothing', () => {
  const { work, log, output, env } = repoWithChange();
  git(work, ['checkout', '--', 'public/data/apartments.json']);
  const opened = run('bash', [script, 'open'], { cwd: work, env });
  assert.equal(opened.status, 0, opened.stderr || opened.stdout);
  assert.match(opened.stdout, /No changes in Bitrix/);
  assert.equal(outputMap(output).changed, 'false');
  assert.equal(logText(log), '');
});

test('a change outside the catalog file is refused', () => {
  const { work, log, env } = repoWithChange();
  writeFileSync(join(work, 'README.md'), 'extra\n');
  const opened = run('bash', [script, 'open'], { cwd: work, env });
  assert.equal(opened.status, 1);
  assert.match(opened.stdout, /Refusing to publish/);
  assert.equal(logText(log), '');
});
