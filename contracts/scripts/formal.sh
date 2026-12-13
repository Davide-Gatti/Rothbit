#!/usr/bin/env bash
set -euo pipefail
trap 'exit 130' INT
trap 'exit 143' TERM
cd "$(dirname "$0")/.."
export PATH="$HOME/.foundry/bin:$HOME/.nix-profile/bin:/nix/var/nix/profiles/default/bin:$PATH"
export FOUNDRY_PROFILE=formal
export NO_COLOR=1
command -v kontrol >/dev/null || { echo 'Kontrol missing: run scripts/install-kontrol.sh' >&2; exit 127; }
kontrol version | grep -Fx 'Kontrol version: 1.0.255' >/dev/null || { echo 'Expected Kontrol 1.0.255' >&2; exit 1; }
forge --version | grep -Fx 'forge Version: 1.5.1-stable' >/dev/null || { echo 'Expected Foundry 1.5.1-stable' >&2; exit 1; }
formal_out=$(forge config --json | python3 -c 'import json, sys; print(json.load(sys.stdin)["out"])')
mkdir -p verification/runs
# Prevent concurrent writers to the proof database, even across invocations.
exec 9>verification/runs/lock
flock -n 9 || { echo 'Another formal command is running' >&2; exit 1; }
run_dir=$(mktemp -d verification/runs/run-XXXXXXXX)
python3 scripts/formal-manifest.py "$run_dir/manifest.json"
if [[ ${1:-help} == prove || ${1:-help} == resume || ${1:-help} == resume-pair || ${1:-help} == all || ${1:-help} == suites ]]; then
    python3 - <<'PY'
import hashlib, json
from pathlib import Path
marker = Path('verification/runs/smoke-cancun-validated.json')
if not marker.exists():
    raise SystemExit('Run scripts/formal.sh smoke successfully before project proofs.')
for path, digest in json.loads(marker.read_text())['sha256'].items():
    if hashlib.sha256(Path(path).read_bytes()).hexdigest() != digest:
        raise SystemExit('Smoke inputs changed; run scripts/formal.sh smoke again.')
PY
fi
if [[ ${1:-help} == prove || ${1:-help} == resume || ${1:-help} == resume-pair ]]; then
    python3 scripts/formal-check-inputs.py "$formal_out/proof-inputs.json" "$run_dir/manifest.json"
fi
run() {
    local label=$1
    shift
    local limit=()
    if [[ ${1:-} == kontrol && ${2:-} == prove ]]; then
        limit=(timeout --signal=INT --kill-after=30s "${FORMAL_PROOF_TIMEOUT:-20m}")
    fi
    printf '%q ' "${limit[@]}" "$@" > "$run_dir/$label.command"
    printf '\n' >> "$run_dir/$label.command"
    /usr/bin/time -v -o "$run_dir/$label.resources" "${limit[@]}" "$@" 2>&1 | tee "$run_dir/$label.log"
}
case "${1:-help}" in
    build)
        run build kontrol build "${@:2}"
        python3 scripts/formal-manifest.py "$run_dir/manifest.json"
        cp "$run_dir/manifest.json" "$formal_out/proof-inputs.json"
        ;;
    resume-pair)
        run proof kontrol prove --match-test "${2:?Specify first proof}" --match-test "${3:?Specify second proof}" --workers 2 --max-frontier-parallel 1 "${@:4}"
        ;;
    prove|resume)
        test_id=${2:?Specify Contract.testName (one proof)}
        options=()
        [[ $1 == prove ]] && options+=(--reinit)
        run proof kontrol prove --match-test "$test_id" --workers 1 --max-frontier-parallel 1 "${options[@]}" "${@:3}"
        ;;
    list) run list kontrol list ;;
    show) run show kontrol show "${2:?Specify proof ID}" "${@:3}" ;;
    smoke)
        cd scripts/formal-smoke
        export FOUNDRY_PROFILE=default
        # Absolute log directory because this is an independent Foundry project.
        run_dir="../../$run_dir"
        run build kontrol build
        run valid kontrol prove --match-test 'Smoke.test_valid' --reinit
        set +e
        run invalid kontrol prove --match-test 'Smoke.test_invalid' --reinit
        invalid_status=$?
        set -e
        run list kontrol list
        if [[ $invalid_status != 1 ]] || ! grep -q 'PROOF FAILED' "$run_dir/invalid.log"; then
            echo 'Negative control not recognized; inspect logs, do not start project proofs.' >&2
            exit 1
        fi
        python3 ../../scripts/formal-check-smoke.py "$run_dir"
        ;;
    all|suites)
        # Run only after both smoke outcomes have been inspected.
        forge test --list --json > "$run_dir/tests.json"
        python3 - "$run_dir/tests.json" > "$run_dir/tests.txt" <<'PY'
import json, sys
selected = []
for path, contracts in json.load(open(sys.argv[1])).items():
    if path.startswith('test/formal/'):
        for contract, tests in contracts.items():
            for test in tests:
                selected.append((contract, test))
order = {'PropertyFormal': 0, 'TAGFormal': 1, 'TAGDeployFormal': 2, 'TokenFailuresFormal': 3, 'PoolFormal': 4, 'DepletionFormal': 5, 'ProxyFormal': 6}
for contract, test in sorted(selected, key=lambda x: (order.get(x[0], 99), x)):
    print(contract + '.' + test)
PY
        # Kontrol needs AST-rich artifacts. forge test can overwrite them, so
        # collect the test inventory BEFORE the Kontrol build, never after it.
        run build kontrol build
        python3 scripts/formal-manifest.py "$run_dir/manifest.json"
        cp "$run_dir/manifest.json" "$formal_out/proof-inputs.json"
        failed=0
        workers=${FORMAL_WORKERS:-1}
        [[ $workers == 1 || $workers == 2 ]] || { echo 'FORMAL_WORKERS must be 1 or 2' >&2; exit 2; }
        mapfile -t proof_ids < "$run_dir/tests.txt"
        if [[ $1 == suites ]]; then
            mapfile -t contracts < <(cut -d. -f1 "$run_dir/tests.txt" | uniq)
            for contract in "${contracts[@]}"; do
                if ! run "suite-$contract" kontrol prove --match-test "$contract.test" --workers "$workers" --max-frontier-parallel 1 "${@:2}"; then
                    failed=1
                fi
            done
            run list kontrol list
            exit "$failed"
        fi
        for ((index=0; index<${#proof_ids[@]}; index+=workers)); do
            matches=()
            for ((offset=0; offset<workers && index+offset<${#proof_ids[@]}; offset++)); do
                matches+=(--match-test "${proof_ids[index+offset]}(")
            done
            if ! run "batch-$index" kontrol prove "${matches[@]}" --workers "$workers" --max-frontier-parallel 1 "${@:2}"; then
                failed=1
            fi
        done
        run list kontrol list
        exit "$failed"
        ;;
    *) echo 'Usage: scripts/formal.sh {smoke|build|prove ID|resume ID|resume-pair ID1 ID2|list|show ID|all|suites} [Kontrol flags]'; exit 2 ;;
esac
