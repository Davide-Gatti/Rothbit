#!/usr/bin/env python3
"""Reject proof runs when sources differ from the recorded Kontrol build."""
import json
from pathlib import Path
import sys


def inputs(manifest):
    return {
        path: digest for path, digest in manifest['sha256'].items()
        if path.startswith(('src/', 'test/', 'lib/'))
        or path in ('foundry.toml', 'foundry.lock', 'kontrol.toml', 'remappings.txt')
    }


baseline = Path(sys.argv[1])
if not baseline.exists():
    raise SystemExit('Missing build manifest: run scripts/formal.sh build first.')
old = inputs(json.loads(baseline.read_text()))
current = inputs(json.loads(Path(sys.argv[2]).read_text()))
changed = sorted(path for path in old.keys() | current.keys() if old.get(path) != current.get(path))
if changed:
    raise SystemExit('Proof inputs changed since build: ' + ', '.join(changed)
                     + '\nPreserve historical evidence, then run build and all --reinit.')
print('Proof source/configuration hashes match the recorded Kontrol build.')
