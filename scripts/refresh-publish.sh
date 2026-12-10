#!/usr/bin/env bash
# Open the inventory pull request, and, after UI smoke has passed on that
# exact commit, record the status, squash-merge, and start the Pages deploy.
# A success status is posted only when SMOKE_PASSED=1 and SMOKE_SHA is the
# commit that was published. This script never posts a status on its own.
set -euo pipefail

write_out() {
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    printf '%s\n' "$1" >> "$GITHUB_OUTPUT"
  else
    printf '%s\n' "$1"
  fi
}

open_pr() {
  if git diff --quiet -- public/data/apartments.json; then
    echo "No changes in Bitrix."
    write_out "changed=false"
    exit 0
  fi
  extra=$(git status --porcelain | grep -v 'public/data/apartments.json$' || true)
  if [ -n "$extra" ]; then
    echo "Refusing to publish because files other than public/data/apartments.json changed:"
    echo "$extra"
    exit 1
  fi
  stamp=$(TZ=Asia/Tbilisi date +%Y-%m-%d-%H%M%S)
  branch="inventory/${stamp}"
  git config user.name "github-actions[bot]"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git checkout -b "$branch"
  git add public/data/apartments.json
  git commit -m "Refresh Chantan inventory from Bitrix (${stamp:0:10})"
  git push -u origin "$branch"
  url=$(gh pr create --base main --head "$branch" \
    --title "Refresh Chantan inventory from Bitrix" \
    --body "Automated inventory refresh. The only file in this pull request is \`public/data/apartments.json\`. UI smoke runs in this workflow on this commit before merge.")
  echo "Opened $url"
  sha=$(git rev-parse HEAD)
  write_out "changed=true"
  write_out "branch=$branch"
  write_out "pr=$url"
  write_out "sha=$sha"
}

finish_pr() {
  # Guards run before any GitHub write. A matching SHA alone is not enough:
  # the smoke job has to have passed, and the status has to point at that run.
  if [ "${SMOKE_PASSED:-}" != "1" ] \
    || [ -z "${SMOKE_SHA:-}" ] \
    || [ -z "${EXPECTED_SHA:-}" ] \
    || [ "$SMOKE_SHA" != "$EXPECTED_SHA" ] \
    || [ -z "${SMOKE_RUN_URL:-}" ]; then
    echo "Refusing to record UI smoke. passed=${SMOKE_PASSED:-} smoke=${SMOKE_SHA:-} expected=${EXPECTED_SHA:-} url=${SMOKE_RUN_URL:-}"
    exit 1
  fi
  : "${PR_URL:?}"
  : "${GH_REPO:?}"
  # The create-status response has state and context, and no commit SHA.
  # A trailing empty field is what made the old SHA check fail after a real post.
  posted=$(gh api --method POST "repos/${GH_REPO}/statuses/${EXPECTED_SHA}" \
    -f state=success \
    -f context='UI smoke' \
    -f target_url="$SMOKE_RUN_URL" \
    -f description="UI smoke passed on ${EXPECTED_SHA}" \
    --jq '.state + " " + .context')
  echo "Recorded commit status: $posted"
  case "$posted" in
    "success UI smoke") ;;
    *)
      echo "Commit status was not recorded as UI smoke success for $EXPECTED_SHA"
      exit 1
      ;;
  esac
  # Read the status back from this commit. Merge only when this run's UI smoke
  # success is on EXPECTED_SHA. The create response cannot prove that.
  # The list can lag the create by a moment, so try a few times before refusing.
  recorded=0
  for _ in 1 2 3 4 5; do
    recorded=$(gh api "repos/${GH_REPO}/commits/${EXPECTED_SHA}/statuses" \
      --jq "[.[] | select(.context == \"UI smoke\" and .state == \"success\" and .target_url == \"$SMOKE_RUN_URL\")] | length")
    if [ "${recorded:-0}" -ge 1 ]; then
      break
    fi
    sleep 2
  done
  if [ "${recorded:-0}" -lt 1 ]; then
    echo "UI smoke success for this run was not found on $EXPECTED_SHA"
    exit 1
  fi
  number="${PR_URL##*/}"
  merged=$(gh api "repos/${GH_REPO}/pulls/${number}" --jq .merged)
  if [ "$merged" != "true" ]; then
    gh api --method PUT "repos/${GH_REPO}/pulls/${number}/merge" \
      -f merge_method=squash \
      -f commit_title="Refresh Chantan inventory from Bitrix" \
      -f commit_message="Automated inventory refresh. The only file is public/data/apartments.json."
  fi
  merged="false"
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    merged=$(gh api "repos/${GH_REPO}/pulls/${number}" --jq .merged)
    if [ "$merged" = "true" ]; then
      break
    fi
    sleep 2
  done
  if [ "$merged" != "true" ]; then
    echo "Pull request $PR_URL did not merge. Not starting the deploy."
    exit 1
  fi
  branch=$(gh api "repos/${GH_REPO}/pulls/${number}" --jq .head.ref)
  gh api --method DELETE "repos/${GH_REPO}/git/refs/heads/${branch}" || true
  # A merge made with the workflow token does not start other workflows.
  gh workflow run pages.yml --ref main
  echo "Deploy started for main"
}

cmd="${1:-}"
case "$cmd" in
  open) open_pr ;;
  finish) finish_pr ;;
  *)
    echo "usage: refresh-publish.sh open|finish" >&2
    exit 2
    ;;
esac
