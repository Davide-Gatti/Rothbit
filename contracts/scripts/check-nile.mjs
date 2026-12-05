const endpoint = 'https://nile.trongrid.io';


async function request(path, body) {

    const response = await fetch(`${endpoint}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000)
    });

    if(!response.ok) throw new Error(`Nile: HTTP ${response.status}`);
    return response.json();
}

const [parameters, chain] = await Promise.all([
    request('/wallet/getchainparameters', {}),
    request('/jsonrpc', { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] })
]);

if(chain.error || BigInt(chain.result) !== 3448148188n) {
    throw new Error('Il nodo non restituisce il chain ID di Nile.');
}

const values = new Map(parameters.chainParameter?.map(parameter => [parameter.key, parameter.value]));
for(const gate of ['getAllowTvmConstantinople', 'getAllowTvmIstanbul']) {
    if(values.get(gate) !== 1) throw new Error(`Nile: ${gate} non abilitato.`);
}

console.log(JSON.stringify({ endpoint, chainId: 3448148188,
    constantinople: values.get('getAllowTvmConstantinople'),
    istanbul: values.get('getAllowTvmIstanbul'),
    energyFee: values.get('getEnergyFee'),
    maxFeeLimit: values.get('getMaxFeeLimit'),
    maxCpuTime: values.get('getMaxCpuTimeOfOneTx')
}, null, 4));
