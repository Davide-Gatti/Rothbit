import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { validateUpgradeSafety } from '@openzeppelin/upgrades-core';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const { values } = parseArgs({ options: {
  tron: { type: 'boolean', default: false },
  contract: { type: 'string' },
  reference: { type: 'string' },
  'reference-dir': { type: 'string' },
} });
if ((values.contract || values.reference || values['reference-dir']) && (!values.contract || !values.reference || !values['reference-dir'])) {
  throw new Error('Per un upgrade reale servono --contract, --reference e --reference-dir.');
}

// --force elimina gli artefatti obsoleti soltanto dal profilo dedicato.
const build = spawnSync('forge', ['build', '--force'], {
  env: { ...process.env, FOUNDRY_PROFILE: values.tron ? 'tron-upgrades' : 'upgrades' },
  stdio: 'inherit',
});
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

const directory = values.tron ? 'out-upgrades-tron/build-info' : 'out-upgrades/build-info';
const reference = 'verification/legacy/liquidityPool.sol:LiquidityPool';
const candidate = 'test/helpers/LiquidityPoolV2.sol:LiquidityPoolV2';
const incompatible = 'test/helpers/LiquidityPoolIncompatible.sol:LiquidityPoolIncompatible';

// Non nascondere nuovi costruttori: accettare soltanto quello del guard OZ.
// Scrive nel namespace dell'implementazione; nel proxy zero è già non-entered.
async function validate(contract, previous, referenceDirectories) {
  const options = { requireReference: previous !== undefined };
  const strict = await validateUpgradeSafety(directory, contract, previous, options, referenceDirectories);
  const errors = strict.upgradeableContractReports.flatMap(report => report.standaloneReport.errors);
  if (errors.length === 0) return strict;
  if (!errors.every(error => error.kind === 'constructor'
      && error.contract === 'ReentrancyGuard'
      && /^lib\/openzeppelin-contracts\/contracts\/utils\/ReentrancyGuard.sol:\d+$/.test(error.src))) {
    return strict;
  }
  return validateUpgradeSafety(directory, contract, previous, {
    ...options, unsafeAllow: ['constructor'],
  }, referenceDirectories);
}

if (values.contract) {
  const result = await validate(values.contract, values.reference, [values['reference-dir']]);
  console.log(result.explain());
  process.exit(result.ok ? 0 : 1);
}

const conversion = await validate('src/ConversionPool.sol:ConversionPool');
console.log(conversion.explain());
if (!conversion.ok) process.exit(1);

const initial = await validate(reference);
console.log(initial.explain());
if (!initial.ok) process.exit(1);

const compatible = await validate(candidate, reference);
console.log(compatible.explain());
if (!compatible.ok) process.exit(1);

const rejected = await validate(incompatible, reference);
const explanation = rejected.explain(false);
console.log(explanation);
if (rejected.ok || !explanation.includes('Upgraded `USDT` to an incompatible type')) {
  throw new Error('La fixture con USDT incompatibile deve fallire il controllo del layout.');
}
console.log('V1 e V2 valide; modifica incompatibile dello storage respinta.');
