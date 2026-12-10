#!/usr/bin/env bash
# For a scheduled run, skip when this morning or evening slot already succeeded.
# A manual workflow_dispatch does not call this script.
# Prints skip=true or skip=false to GITHUB_OUTPUT when that file is set.
set -euo pipefail

now="${SLOT_NOW:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"
epoch=$(date -u -d "$now" +%s)
hour=$(date -u -d "$now" +%-H)
minute=$(date -u -d "$now" +%-M)
now_m=$((hour * 60 + minute))
day=$(date -u -d "$now" +%Y-%m-%d)

# Morning window opens 05:45 UTC (09:45 Tbilisi). Evening opens 17:45 UTC (21:45 Tbilisi).
if [ "$now_m" -ge 1065 ]; then
  slot="evening"
  open="${day}T17:45:00Z"
elif [ "$now_m" -ge 345 ]; then
  slot="morning"
  open="${day}T05:45:00Z"
else
  slot="evening"
  open="$(date -u -d "${day}T00:00:00Z -1 day" +%Y-%m-%d)T17:45:00Z"
fi

self="${GITHUB_RUN_ID:-0}"
if ! found=$(gh run list --workflow=refresh-inventory.yml --status=success --limit 30 \
  --json databaseId,createdAt,event \
  --jq "[.[] | select(.databaseId != ${self} and (.event == \"schedule\" or .event == \"workflow_dispatch\") and .createdAt >= \"${open}\")] | length"); then
  echo "Could not list earlier refresh runs. Reading Bitrix anyway."
  found=0
fi

skip=false
if [ "${found:-0}" -ge 1 ]; then
  skip=true
  echo "Slot ${slot} already has a successful refresh since ${open}. Nothing to do."
else
  echo "Slot ${slot} has no successful refresh since ${open}. Reading Bitrix."
fi

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "skip=${skip}" >> "$GITHUB_OUTPUT"
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ] && [ "$skip" = "true" ]; then
  echo "Scheduled backup: the ${slot} slot already refreshed successfully since ${open}." >> "$GITHUB_STEP_SUMMARY"
fi
