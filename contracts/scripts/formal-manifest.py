#!/usr/bin/env python3
"""Capture inputs and compiler settings; never infer proof success from test success."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)

def run(*args, profile=None):
    env = dict(os.environ, FOUNDRY_PROFILE=profile or 'default')
    result = subprocess.run(args, text=True, capture_output=True, env=env)
    return {'exit_code': result.returncode, 'stdout': result.stdout.strip(), 'stderr': result.stderr.strip()}

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

files = set()
for directory in ('src', 'test', 'script', 'scripts', 'verification/smoke'):
    for path in Path(directory).rglob('*'):
        if path.is_file() and path.suffix in ('.sol', '.py', '.sh', '.toml') and not {'out', 'cache'} & set(path.parts):
            files.add(path)
for path in ('foundry.toml', 'foundry.lock', 'remappings.txt', 'kontrol.toml'):
    files.add(Path(path))
# Imported dependency sources recorded by the compiler, including local modifications.
for artifact in Path('out-formal').glob('*/*.json'):
    data = json.loads(artifact.read_text())
    metadata = data.get('metadata', {})
    if isinstance(metadata, str):
        metadata = json.loads(metadata)
    for source in metadata.get('sources', {}):
        if Path(source).is_file():
            files.add(Path(source))
versions = {}
for name, args in {'forge': ['forge', '--version'], 'kontrol': ['kontrol', 'version'], 'nix': ['nix', '--version']}.items():
    try:
        versions[name] = run(*args)
    except FileNotFoundError:
        versions[name] = {'unavailable': True}
result = {
    'recorded_at': datetime.now(timezone.utc).isoformat(),
    'versions': versions,
    'configs': {p: json.loads(run('forge', 'config', '--json', profile=p)['stdout']) for p in ('default', 'formal', 'security')},
    'dependencies': {p: run('git', '-C', p, 'rev-parse', 'HEAD')['stdout'] for p in
                     ('lib/openzeppelin-contracts', 'lib/openzeppelin-contracts/lib/forge-std')},
    'sha256': {str(p): sha(p) for p in sorted(files)},
    'openzeppelin_upgradeable_pin': json.loads(Path('foundry.lock').read_text())['lib/openzeppelin-contracts-upgradeable'],
    'production_artifacts': {},
    'compiler_versions': {},
}
for name in ('Property', 'TAG', 'LiquidityPool', 'TransparentUpgradeableProxy', 'ProxyAdmin'):
    artifacts = {}
    for out in ('out', 'out-formal'):
        candidates = list(Path(out).glob(f'*/{name}.json'))
        if len(candidates) == 1:
            artifact = json.loads(candidates[0].read_text())
            metadata = artifact.get('metadata', {})
            if isinstance(metadata, str):
                metadata = json.loads(metadata)
            result['compiler_versions'][name] = metadata.get('compiler', {})
            artifacts[out] = {k: hashlib.sha256(artifact[k]['object'].encode()).hexdigest()
                              for k in ('bytecode', 'deployedBytecode')}
    result['production_artifacts'][name] = artifacts
output = Path(sys.argv[1])
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(result, indent=2) + '\n')
