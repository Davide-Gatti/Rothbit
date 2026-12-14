import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { validateUpgradeSafety } from '@openzeppelin/upgrades-core';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const { values } = parseArgs({ options: {
  contract: { type: 'string' },
  reference: { type: 'string' },
  'reference-dir': { type: 'string' },
} });
if ((values.contract || values.reference || values['reference-dir']) && (!values.contract || !values.reference || !values['reference-dir'])) {
  throw new Error('Per un upgrade reale servono --contract, --reference e --reference-dir.');
}

// --force elimina gli artefatti obsoleti soltanto dal profilo dedicato.
const build = spawnSync('forge', ['build', '--force'], {
  env: { ...process.env, FOUNDRY_PROFILE: 'upgrades' },
  stdio: 'inherit',
});
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

const directory = 'out-upgrades/build-info';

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

for (const contract of [
  'src/ConversionPool.sol:ConversionPool',
  'src/Lending/LendingPool.sol:LendingPool',
  'src/PropertyFees.sol:PropertyFees',
  'src/Governance.sol:Governance',
]) {
  const result = await validate(contract);
  console.log(result.explain());
  if (!result.ok) process.exitCode = 1;
}
