import { readFileSync, writeFileSync, chmodSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('../', import.meta.url));
process.loadEnvFile(fileURLToPath(new URL('../../.env.ethereum', import.meta.url)));
const account = JSON.parse(readFileSync(`${directory}.deploy/sepolia/account.json`, 'utf8'));
if (process.env.ETHEREUM_CHAIN_ID !== '11155111' || account.chainId !== 11155111) {
    throw new Error('Sepolia required');
}

async function rpc(method, params) {

    const response = await fetch(process.env.ETHEREUM_RPC_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (!response.ok || result.error) throw new Error('RPC request failed');
    return result.result;
}

if (BigInt(await rpc('eth_chainId', [])) !== 11155111n) throw new Error('RPC network mismatch');
const balance = BigInt(await rpc('eth_getBalance', [account.address, 'latest']));
console.log(`Sepolia owner: ${account.address}; balance: ${balance} wei`);

const result = spawnSync('forge', [
    'script', 'script/DeploySepoliaCategory.s.sol:DeploySepoliaCategory',
    '--rpc-url', process.env.ETHEREUM_RPC_URL, '--sender', account.address,
], {
    cwd: directory,
    env: {
        ...process.env,
        SEPOLIA_DEPLOY_USDT: process.env.ETHEREUM_TEST_USDT_ADDRESS,
        SEPOLIA_DEPLOY_OWNER: account.address,
        SEPOLIA_DEPLOY_CATEGORY: account.category,
    },
    encoding: 'utf8',
    timeout: 180000,
});

let output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
for (const name of ['ETHEREUM_RPC_URL', 'PIMLICO_API_KEY', 'ETHEREUM_PROXY_TOKEN']) {
    if (process.env[name]) output = output.replaceAll(process.env[name], '[redacted]');
}
const log = `${directory}.deploy/sepolia/simulation.log`;
writeFileSync(log, output, { mode: 0o600 });
chmodSync(log, 0o600);

function protectCache(path) {

    if (!existsSync(path)) return;
    chmodSync(path, 0o700);
    for (const entry of readdirSync(path, { withFileTypes: true })) {
        const child = `${path}/${entry.name}`;
        if (entry.isDirectory()) protectCache(child);
        else chmodSync(child, 0o600);
    }
}

protectCache(`${directory}cache/DeploySepoliaCategory.s.sol`);
console.log(output);
if (result.error) console.error('Simulation process failed or timed out');
process.exitCode = result.status ?? 1;
