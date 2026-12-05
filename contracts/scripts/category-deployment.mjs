import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';


export function deploymentDirectory(environment = process.env, deploying = false) {

    const directory = environment.NILE_DEPLOYMENT_DIR ?? 'deployments/nile';
    const historical = resolve('deployments/nile');
    const selected = resolve(directory);
    if(selected !== historical && !selected.startsWith(historical + '/')) {
        throw new Error('NILE_DEPLOYMENT_DIR deve essere una sottocartella di deployments/nile.');
    }
    if(deploying && selected === historical) {
        throw new Error('Journal Nile storico protetto: impostare NILE_DEPLOYMENT_DIR a una nuova sottocartella.');
    }
    return directory;
}


export function categoryCode(environment = process.env) {

    const code = environment.TAG_CODE;
    if(typeof code !== 'string' || code.length === 0) {
        throw new Error('TAG_CODE obbligatorio e non vuoto; il codice viene usato esattamente come configurato.');
    }
    return code;
}


export async function preserveArtifact(path, artifact) {

    const content = JSON.stringify(artifact, null, 4) + '\n';
    try {
        await writeFile(path, content, { flag: 'wx' });
    } catch(error) {
        if(error.code !== 'EEXIST') throw error;
        if(await readFile(path, 'utf8') !== content) {
            throw new Error(`Artefatto storico protetto: ${path}`);
        }
    }
}


export function initializerCall(abi, usdt, tag, owner, tagCode) {

    const initializer = abi.find(entry => entry.name === 'initialize');
    if(!initializer) throw new Error('Initializer assente nella ABI archiviata.');
    const types = initializer.inputs.map(input => input.type);
    const categoryAware = types.join(',') === 'address,address,address,string';
    if(!categoryAware && types.join(',') !== 'address,address,address') {
        throw new Error('Initializer archiviato non supportato.');
    }
    if(categoryAware && (typeof tagCode !== 'string' || tagCode.length === 0)) {
        throw new Error('Categoria assente nel journal del deployment.');
    }
    return { initializer, selector: `initialize(${types.join(',')})`,
        parameters: categoryAware ? [usdt, tag, owner, tagCode] : [usdt, tag, owner] };
}
