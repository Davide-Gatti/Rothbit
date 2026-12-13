#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export KPROFILE_TELEMETRY_DISABLED=true
export FORMAL_PROOF_TIMEOUT=${FORMAL_PROOF_TIMEOUT:-90m}

if [[ $# == 0 ]]; then
    action=prove
    mkdir -p verification/runs
    project=$(mktemp -d verification/runs/history-XXXXXXXX)
    echo "Campagna isolata in $project"
    mkdir -p "$project/verification/runs" "$project/.tools"
    cp -a foundry.toml foundry.lock kontrol.toml remappings.txt src test lib script scripts "$project/"
    cp .tools/solc-evm-0.8.31 "$project/.tools/"
    cp verification/runs/smoke-cancun-validated.json "$project/verification/runs/"
    cd "$project"

    FOUNDRY_PROFILE=formal forge test --offline --match-path test/formal/History.t.sol --list --json > tests.json
    python3 - <<'PY' > properties.txt
import json
from pathlib import Path
suites = json.loads(Path('tests.json').read_text())['test/formal/History.t.sol']
if set(suites) != {'BalanceHistoryFormal', 'HistoryAverageFormal', 'TokenFeeHistoryFormal'} or not all(suites.values()):
    raise SystemExit('Suite mancanti o vuote')
for suite, tests in suites.items():
    for name in tests:
        print(suite + '.' + name)
PY
    scripts/formal.sh build
elif [[ $# == 2 && $1 == resume && $2 =~ ^verification/runs/history-[a-zA-Z0-9]+$ ]]; then
    action=resume
    cd "$2"
else
    echo 'Uso: scripts/formal-history.sh [resume verification/runs/history-XXXXXXXX]' >&2
    exit 2
fi

failed=0
scripts/formal.sh "$action" 'BalanceHistoryFormal.test_' --match-test 'HistoryAverageFormal.test_' \
    --match-test 'TokenFeeHistoryFormal.test_' --workers "${FORMAL_WORKERS:-6}" \
    --max-depth 4000 --smt-timeout 1200 --smt-retry-limit 1 || failed=1
scripts/formal.sh list | tee list.log
printf '%s\n' proprieta,stato,evidenza > results.csv
cat properties.txt >> results.csv
python3 scripts/formal-results.py list.log results.csv
[[ $(grep -c ',dimostrata,' results.csv) == "$(wc -l < properties.txt)" ]] || failed=1
exit "$failed"
