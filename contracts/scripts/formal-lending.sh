#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

export KPROFILE_TELEMETRY_DISABLED=true
solver=${Z3:-z3}
if [[ -z ${Z3:-} ]] && ! command -v z3 >/dev/null; then
    candidates=(/nix/store/*-z3-*/bin/z3)
    [[ ${#candidates[@]} == 1 && -x ${candidates[0]} ]] || { echo 'Indicare Z3 con il percorso del solver.' >&2; exit 1; }
    solver=${candidates[0]}
fi
solver=$(realpath "$(command -v "$solver")")

if [[ $# == 0 || ( $# == 1 && ( $1 == rounding || $1 == repayment ) ) ]]; then
    action=prove
    mkdir -p verification/runs
    project=$(mktemp -d verification/runs/arithmetic-XXXXXXXX)
    echo "Campagna isolata in $project"
    mkdir -p "$project/verification/runs" "$project/.tools"
    cp -a foundry.toml foundry.lock kontrol.toml remappings.txt src test lib script scripts "$project/"
    cp .tools/solc-evm-0.8.31 "$project/.tools/"
    cp -a verification/lemmas "$project/verification/"
    cp verification/runs/smoke-cancun-validated.json "$project/verification/runs/"
    cd "$project"

    sha256sum verification/lemmas/lending.{k,smt2} > lemmas.sha256

    "$solver" -version > z3.version
    "$solver" -T:30 verification/lemmas/lending.smt2 | tee z3.log
    diff -u <(printf '%s\n' unsat unsat sat unsat sat unsat unsat) z3.log
    if [[ $# == 1 ]]; then
        printf '%s\n' "$1" > campaign
    fi
    imports=(--module-import LendingFormal:LENDING-ARITHMETIC)
    if [[ ${1:-} == repayment ]]; then
        imports=(
            --module-import LendingTAGRepaymentFormal:LENDING-ARITHMETIC
            --module-import LendingUSDTRepaymentFormal:LENDING-ARITHMETIC
        )
    fi
    scripts/formal.sh build --regen --require verification/lemmas/lending.k "${imports[@]}"
elif [[ $# == 2 && $1 == resume && $2 =~ ^verification/runs/arithmetic-[a-zA-Z0-9]+$ ]]; then
    action=resume
    cd "$2"
else
    echo 'Uso: scripts/formal-lending.sh [rounding | repayment | resume verification/runs/arithmetic-XXXXXXXX]' >&2
    exit 2
fi
cmp verification/lemmas/lending.k out-kontrol/kompiled/requires/lending.k
grep -Fq 'imports public LENDING-ARITHMETIC' out-kontrol/kompiled/foundry.k

options=(--max-depth 12000)
properties=(
    LendingFormal.test_badDebtBlocksRiskAndCoverageRestoresCreditProRata
    LendingFormal.test_liquidationCloseFactorAndShareConservation
    LendingFormal.test_repaymentRoundsWithoutExceedingMaximum
    LendingFormal.test_supplyAndWithdrawalRoundConservatively
)
if [[ -f campaign ]] && grep -qx rounding campaign; then
    properties=("${properties[@]:2}")
    export FORMAL_PROOF_TIMEOUT=${FORMAL_PROOF_TIMEOUT:-3h}
elif [[ -f campaign ]] && grep -qx repayment campaign; then
    # Limita i tentativi SMT sul resto simbolico prima della semplificazione in K.
    options=(--max-depth 4000 --smt-timeout 1200 --smt-retry-limit 1)
    properties=(
        LendingTAGRepaymentFormal.test_partialRepaymentReducesDebt
        LendingUSDTRepaymentFormal.test_partialRepaymentReducesDebt
    )
fi
matches=()
for property in "${properties[@]:1}"; do
    matches+=(--match-test "$property")
done
sha256sum -c lemmas.sha256
failed=0
scripts/formal.sh "$action" "${properties[0]}" "${matches[@]}" --workers "${#properties[@]}" "${options[@]}" || failed=1
scripts/formal.sh list | tee list.log
printf '%s\n' proprieta,stato,evidenza "${properties[@]}" > results.csv
python3 scripts/formal-results.py list.log results.csv
[[ $(grep -c ',dimostrata,' results.csv) == "${#properties[@]}" ]] || failed=1
exit "$failed"
