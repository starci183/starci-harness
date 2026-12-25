#!/usr/bin/env bash
# Runs the promtool cases of ci/alert-cases.yaml against the chart's own rules, in the chart's Prometheus image. Needs docker.
#   charts/monitor/ci/alerts.test.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
here="$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
if command -v cygpath >/dev/null 2>&1; then work="$(cygpath -m "$work")"; fi
sed 's/__MEMORY_PERCENT__/90/g; s/__DISK_PERCENT__/85/g' "$here/../files/alerts.yml" > "$work/rules.yml"
cp "$here/alert-cases.yaml" "$work/cases.yaml"
image="$(sed -n 's/.*repository: prom\/prometheus, tag: \([^,]*\),.*/prom\/prometheus:\1/p' "$here/../values.yaml")"
docker run --rm -v "$work:/work:ro" -w /work --entrypoint /bin/promtool "$image" test rules cases.yaml
