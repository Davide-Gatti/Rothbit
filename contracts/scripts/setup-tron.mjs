import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';


process.chdir(fileURLToPath(new URL('..', import.meta.url)));

if(process.platform !== 'linux' || process.arch !== 'x64') {
    throw new Error('I binari fissati richiedono Linux x64; usare WSL o un ambiente Linux x64.');
}

const compilers = JSON.parse(await readFile('tron-compilers.json', 'utf8'));

await mkdir('.tools', { recursive: true });

for(const compiler of Object.values(compilers)) {

    let binary;
    try {
        binary = await readFile(compiler.file);
    } catch(error) {
        if(error.code !== 'ENOENT') throw error;
    }

    if(binary) {
        if(createHash('sha256').update(binary).digest('hex') !== compiler.sha256) {
            throw new Error(`Hash non valido: ${compiler.file}. Rimuovere il binario e ripetere il setup.`);
        }
        continue;
    }

    const response = await fetch(compiler.url, { signal: AbortSignal.timeout(60000) });
    if(!response.ok) throw new Error(`Download compilatore: HTTP ${response.status}`);

    binary = Buffer.from(await response.arrayBuffer());
    if(createHash('sha256').update(binary).digest('hex') !== compiler.sha256) {
        throw new Error(`Hash non valido dal download: ${compiler.file}`);
    }

    const temporary = `${compiler.file}.${process.pid}.tmp`;
    await writeFile(temporary, binary, { mode: 0o755 });
    await rename(temporary, compiler.file);
}

console.log('Compilatori TRON ed EVM 0.8.31 verificati.');
