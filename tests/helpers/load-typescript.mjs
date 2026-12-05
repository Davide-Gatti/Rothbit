import { readFile } from 'node:fs/promises'
import ts from 'typescript'


// Carica i moduli puri e risolve i loro import locali senza importare React Native.
export async function typescriptUrl(path, replacements = {}) {

    const source = await readFile(path, 'utf8')
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
    })
    const resolved = { ...replacements }
    for (const match of outputText.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)) {
        const name = match[1]
        if (name in resolved) continue
        if (name.startsWith('.')) {
            const target = new URL(name.endsWith('.ts') ? name : name + '.ts', path)
            resolved[name] = await typescriptUrl(target)
        } else resolved[name] = import.meta.resolve(name)
    }
    const linked = outputText.replace(/(['"])([^'"]+)\1/g, (match, quote, name) => name in resolved ? JSON.stringify(resolved[name]) : match)
    return 'data:text/javascript;base64,' + Buffer.from(linked).toString('base64')
}


export async function loadTypescript(path, replacements = {}) {

    return import(await typescriptUrl(path, replacements))
}
