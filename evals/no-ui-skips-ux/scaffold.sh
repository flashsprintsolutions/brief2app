#!/usr/bin/env bash
# Seeds the run this case starts from (see evals/scaffold.mjs). Never builds from scratch.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
PLUGIN=$(cd "$HERE/../.." && pwd)
[ -f "$PLUGIN/evals/scaffold.mjs" ] || { echo "scaffold: plugin not found from $HERE" >&2; exit 1; }
export EVAL_GAPS="$HERE/gap-report.json"
node "$PLUGIN/evals/scaffold.mjs" discovery-done "$HERE/brief.md"
