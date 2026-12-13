#!/usr/bin/env python3
"""Reject pending/stuck negative controls; a nonzero CLI exit is not enough."""
import hashlib
import json
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[1]
run = Path(sys.argv[1]).resolve()
listing = (run / 'list.log').read_text()
blocks = {}
for block in listing.split('APRProof: ')[1:]:
    proof_id, _, rest = block.partition('\n')
    blocks[proof_id.strip()] = dict(re.findall(r'^\s+(\w+): (.*)$', rest, re.M))
selected = {}
for name, status in [('valid', 'PASSED'), ('invalid', 'FAILED')]:
    log = (run / f'{name}.log').read_text()
    ids = re.findall(r'PROOF ' + status + r'.*?(\S*Smoke\.test_' + name + r'\(uint256\):\d+)', log)
    if not ids:
        raise SystemExit(f'Missing {status} result for {name}')
    proof_id = ids[-1]
    data = blocks[proof_id]
    if data['status'] != 'ProofStatus.' + status or any(data[k] != '0' for k in ('pending', 'stuck', 'refuted', 'bounded')):
        raise SystemExit(f'Incomplete smoke: {proof_id}')
    if data['admitted'] != 'False' or int(data['terminal']) == 0:
        raise SystemExit(f'Smoke lacks terminal evidence: {proof_id}')
    if name == 'invalid' and ('Assertion failed - assert() condition was false' not in log or int(data['failing']) == 0):
        raise SystemExit('Negative control is not a terminal assertion violation')
    selected[name] = proof_id
files = [
    'scripts/formal-smoke/test/Smoke.t.sol',
    'scripts/formal-smoke/foundry.toml',
    'scripts/formal-smoke/kontrol.toml',
    '.tools/solc-evm-0.8.31',
]
selected['sha256'] = {p: hashlib.sha256((root / p).read_bytes()).hexdigest() for p in files}
selected['evidence'] = str(run.relative_to(root))
(root / 'verification/runs/smoke-cancun-validated.json').write_text(json.dumps(selected, indent=2) + '\n')
print('Smoke validated: positive passed; negative terminal assertion failure, no pending/stuck nodes.')
