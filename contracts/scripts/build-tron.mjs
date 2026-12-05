import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';


process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const compiler = JSON.parse(await readFile('tron-compilers.json', 'utf8')).tron;
const digest = createHash('sha256').update(await readFile(compiler.file)).digest('hex');
if(digest !== compiler.sha256) throw new Error('Compilatore TRON non verificato. Eseguire npm run setup:tron.');

const build = spawnSync('forge', ['build', 'src', '--force', '--sizes'], {
    env: { ...process.env, FOUNDRY_PROFILE: 'tron' },
    stdio: 'inherit'
});

if(build.error) throw build.error;
if(build.status !== 0) process.exit(build.status ?? 1);

const contracts = ['TAG', 'Property', 'LiquidityPool', 'TransparentUpgradeableProxy', 'ProxyAdmin'];
const sources = ['TAG.sol', 'Property.sol', 'liquidityPool.sol', 'TransparentUpgradeableProxy.sol', 'ProxyAdmin.sol'];
const manifest = { compiler, evmVersion: 'paris', contracts: {} };

await mkdir('out-tron/deploy', { recursive: true });

for(let i = 0; i < contracts.length; i++) {

    const name = contracts[i];
    const artifact = JSON.parse(await readFile(`out-tron/${sources[i]}/${name}.json`, 'utf8'));

    if(artifact.metadata.compiler.version !== compiler.version
        || artifact.metadata.settings.evmVersion !== 'paris'
        || artifact.metadata.settings.optimizer.enabled !== true
        || artifact.metadata.settings.optimizer.runs !== 200
        || artifact.metadata.settings.viaIR === true) {
        throw new Error(`Compilazione inattesa: ${name}`);
    }

    // Il source map delimita le istruzioni: costanti e CBOR finali sono dati.
    const runtime = Buffer.from(artifact.deployedBytecode.object.replace(/^0x/, ''), 'hex');
    const instructions = artifact.deployedBytecode.sourceMap.split(';').length;
    let offset = 0;

    for(let instruction = 0; instruction < instructions; instruction++) {
        const opcode = runtime[offset++];
        if(opcode === undefined) throw new Error(`Source map non valido: ${name}`);
        if([0x1e, 0x49, 0x4a, 0x5c, 0x5d, 0x5e, 0x5f].includes(opcode)) {
            throw new Error(`Opcode successivo a Paris in ${name}: 0x${opcode.toString(16)}`);
        }
        if(opcode >= 0x60 && opcode <= 0x7f) offset += opcode - 0x5f;
    }
    if(runtime[offset] !== 0xfe) throw new Error(`Separatore dati inatteso: ${name}`);

    const bytecode = artifact.bytecode.object.replace(/^0x/, '');
    const deploy = { contractName: name, abi: artifact.abi, bytecode, compiler: compiler.version,
        evmVersion: 'paris', storageLayout: artifact.storageLayout };

    await writeFile(`out-tron/deploy/${name}.json`, JSON.stringify(deploy, null, 4) + '\n');
    manifest.contracts[name] = {
        creationBytes: bytecode.length / 2,
        runtimeBytes: runtime.length,
        sha256: createHash('sha256').update(Buffer.from(bytecode, 'hex')).digest('hex')
    };
}

await writeFile('out-tron/deploy/manifest.json', JSON.stringify(manifest, null, 4) + '\n');
console.log('ABI, bytecode TVM e manifesto disponibili in out-tron/deploy.');
