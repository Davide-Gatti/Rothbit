#!/usr/bin/env python3
"""Update the property inventory from Kontrol list, never from forge results.
Failures remain incomplete until a concrete counterexample has been reproduced.
"""
import csv
import json
from pathlib import Path
import re
import sys

listing = Path(sys.argv[1])
catalog = Path(sys.argv[2])
latest = {}
for block in listing.read_text().split('APRProof: ')[1:]:
    proof_id, _, body = block.partition('\n')
    proof_id = proof_id.strip()
    name, _, version = proof_id.rpartition(':')
    key = name.split('%')[-1].split('(')[0]
    values = dict(re.findall(r'^\s+(\w+): (.*)$', body, re.M))
    if key not in latest or int(version) > latest[key][0]:
        latest[key] = (int(version), proof_id, values)
rows = list(csv.DictReader(catalog.open()))
limits_path = Path(__file__).resolve().parents[1] / 'verification/limitations.json'
limits = json.loads(limits_path.read_text()) if limits_path.exists() else {}
for row in rows:
    match = latest.get(row['proprieta'])
    if match is None:
        row['stato'] = 'incompleta'
        row['evidenza'] = 'nessuna prova nel list fornito; ' + str(listing)
        continue
    _, proof_id, result = match
    proved = (result.get('status') == 'ProofStatus.PASSED'
              and result.get('admitted') == 'False'
              and all(result.get(k) == '0' for k in ('pending', 'failing', 'stuck', 'refuted', 'bounded'))
              and int(result.get('terminal', '0')) > 0)
    row['stato'] = 'dimostrata' if proved else 'incompleta'
    row['evidenza'] = f'{listing}; {proof_id}; {result.get("status", "unknown")}'
    if not proved:
        row['evidenza'] += '; richiede analisi, non un controesempio confermato'
        if row['proprieta'] in limits:
            row['stato'] = limits[row['proprieta']]['status']
            row['evidenza'] += '; limitations.json'
with catalog.open('w') as output:
    writer = csv.DictWriter(output, fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerows(rows)
counts = {s: sum(r['stato'] == s for r in rows) for s in ('dimostrata', 'incompleta', 'non supportata')}
print(counts)
