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

configs = {p: json.loads(run('forge', 'config', '--json', profile=p)['stdout'])
           for p in ('default', 'formal', 'security')}
formal_out = Path(configs['formal']['out'])
files = set()
for directory in ('src', 'test', 'script', 'scripts'):
    for path in Path(directory).rglob('*'):
        if path.is_file() and path.suffix in ('.sol', '.py', '.sh', '.toml') and not {'out', 'cache', 'out-kontrol', 'cache-kontrol'} & set(path.parts):
            files.add(path)
for path in ('foundry.toml', 'foundry.lock', 'remappings.txt', 'kontrol.toml'):
    files.add(Path(path))
# Imported dependency sources recorded by the compiler, including local modifications.
for artifact in formal_out.glob('*/*.json'):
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
    'configs': configs,
    'dependencies': {p: run('git', '-C', p, 'rev-parse', 'HEAD')['stdout'] for p in
                     ('lib/openzeppelin-contracts', 'lib/openzeppelin-contracts/lib/forge-std')},
    'sha256': {str(p): sha(p) for p in sorted(files)},
    'openzeppelin_upgradeable_pin': json.loads(Path('foundry.lock').read_text())['lib/openzeppelin-contracts-upgradeable'],
    'production_artifacts': {},
    'compiler_versions': {},
}
production_sources = {
    'Property': 'src/Tokens/Property.sol',
    'TAG': 'src/Tokens/TAG.sol',
    'ConversionPool': 'src/ConversionPool.sol',
    'LendingPool': 'src/Lending/LendingPool.sol',
    'TransparentUpgradeableProxy': 'lib/openzeppelin-contracts/contracts/proxy/transparent/TransparentUpgradeableProxy.sol',
    'ProxyAdmin': 'lib/openzeppelin-contracts/contracts/proxy/transparent/ProxyAdmin.sol',
}
for name, source in production_sources.items():
    artifacts = {}
    for out in (Path(configs['default']['out']), formal_out):
        path = out / Path(source).name / f'{name}.json'
        if not path.is_file():
            continue
        artifact = json.loads(path.read_text())
        metadata = artifact.get('metadata', {})
        if isinstance(metadata, str):
            metadata = json.loads(metadata)
        if metadata.get('settings', {}).get('compilationTarget') != {source: name}:
            continue
        result['compiler_versions'][name] = metadata.get('compiler', {})
        artifacts[str(out)] = {k: hashlib.sha256(artifact[k]['object'].encode()).hexdigest()
                               for k in ('bytecode', 'deployedBytecode')}
    result['production_artifacts'][name] = artifacts
output = Path(sys.argv[1])
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(result, indent=2) + '\n')
