#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

solver=${Z3:-z3}
if [[ -z ${Z3:-} ]] && ! command -v z3 >/dev/null; then
    candidates=(/nix/store/*-z3-*/bin/z3)
    [[ ${#candidates[@]} == 1 && -x ${candidates[0]} ]] || { echo 'Indicare il percorso di Z3.' >&2; exit 1; }
    solver=${candidates[0]}
fi

"$solver" -version
results=$("$solver" verification/lemmas/history.smt2)
diff -u <(for ((i=0; i<11; i++)); do printf 'sat\nunsat\n'; done) <(printf '%s\n' "$results")
echo '11 verifiche aritmetiche dello storico completate.'

results=$("$solver" verification/lemmas/history-induction.smt2)
diff -u <(for ((i=0; i<14; i++)); do printf 'sat\nunsat\n'; done) <(printf '%s\n' "$results")
echo '14 verifiche per induzione e ricerca completate.'
python3 scripts/check-history-bytecode.py "$solver"

results=$("$solver" verification/lemmas/history-custody.smt2)
diff -u <(for ((i=0; i<7; i++)); do printf 'sat\nunsat\n'; done) <(printf '%s\n' "$results")
echo '7 verifiche della custodia completate.'
python3 scripts/check-history-steps.py "$solver"
