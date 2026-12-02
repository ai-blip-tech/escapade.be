"""Import supplied Escapade photographs and reconcile them with the CEE workbook."""
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile

import openpyxl

root = Path(__file__).resolve().parents[1]
archive, price_list = map(Path, sys.argv[1:3])
fabric = sys.argv[3] if len(sys.argv) > 3 else 'Avela'
assert fabric in ['Avela', 'Eloa']
slug = fabric.lower()
model = sys.argv[4] if len(sys.argv) > 4 else 'Axis'
assert model in ['Axis', 'Arc']
model_slug = model.lower()
assets = root / f'dist/assets/{model_slug}-{slug}'
assets.mkdir(parents=True, exist_ok=True)
catalog = json.loads((root / 'dist/catalog-data.js').read_text().split(' = ', 1)[1].rstrip(';\n'))
axis = [row for row in catalog if row['sourceModel'] == model]
sheet = openpyxl.load_workbook(price_list, data_only=True)[model]
for row in axis:
    source = list(sheet.values)[row['sourceRow'] - 1]
    assert source[2] == row['code'], row['code']
    assert row['prices'] == {category: round(source[6 + n], 2) for n, category in enumerate('ABC')}, row['code']

filenames = {}
with zipfile.ZipFile(archive) as z:
    for entry in z.infolist():
        if not entry.filename.lower().endswith('.jpg'):
            continue
        name = Path(entry.filename).name
        assert re.fullmatch(r'[a-z0-9_-]+\.jpg', name), name
        data = z.read(entry)
        digest = hashlib.sha256(data).hexdigest()
        assert name not in filenames or filenames[name] == digest, f'Conflicting photo: {name}'
        if name not in filenames:
            (assets / name).write_bytes(data)
            filenames[name] = digest

prefixes = {'sofa': 's', 'chaise-left': 'sll', 'chaise-right': 'slr', 'corner': 'c', 'corner-left': 'col', 'corner-right': 'cor', 'ottoman': 'p', 'cushion':'k'}
colours = ['Brown', 'Cognac', 'Forest', 'Marine', 'Naturel'] if fabric == 'Avela' else ['Brown', 'Cognac', 'Fjord', 'Naturel']
manifest = {}
for row in axis:
    kind = row['kind']
    key = row['key']
    dimensions = key.replace('/', '-')
    # COL photo names use long side first; the workbook uses left/right order.
    if kind == 'corner-left':
        dimensions = '-'.join(reversed(dimensions.split('-')))
    if kind == 'ottoman':
        dimensions = ''
    variant = manifest.setdefault(row['variant'], {})
    variant[key] = {}
    for colour in colours:
        base = f"{model_slug}_{prefixes[kind]}_{dimensions}_{slug}_{colour.lower()}" if kind != 'cushion' else f'coussin_k_50_{slug}_{colour.lower()}'
        names = [f'{base}_{view}.jpg' for view in ['pers', 'front', 'side'] if f'{base}_{view}.jpg' in filenames]
        # The source reuses one side view for sofas of identical depth/profile.
        if kind in ['sofa', 'chaise-left', 'chaise-right', 'corner-left', 'corner-right'] and not any(name.endswith('_side.jpg') for name in names):
            open_size = '295-245' if model == 'Arc' else '300-250'
            side_size = {'sofa': '220', 'chaise-left': '280', 'chaise-right': '280', 'corner-left': open_size, 'corner-right': open_size}[kind]
            names.append(f"{model_slug}_{prefixes[kind]}_{side_size}_{slug}_{colour.lower()}_side.jpg")
        if kind not in ['ottoman', 'cushion']:
            names.extend(f'{model_slug}_s_220_{slug}_{colour.lower()}_detail{number}.jpg' for number in [1, 3])
        assert len(names) == (1 if kind in ['ottoman', 'cushion'] else 5), (row['code'], names)
        assert all(name in filenames for name in names), (row['code'], names)
        variant[key][colour] = [f'assets/{model_slug}-{slug}/{name}' for name in names]

filename = 'axis-gallery-data.js' if model == 'Axis' and fabric == 'Avela' else f'{model_slug}-{slug}-gallery-data.js'
global_name = 'ESCAPADE_AXIS_GALLERIES' if model == 'Axis' and fabric == 'Avela' else f'ESCAPADE_{model.upper()}_{fabric.upper()}_GALLERIES'
(root / f'dist/{filename}').write_text(
    f'// Supplied {model} {fabric} archive; keys follow Prices_Escapade_CEE.xlsx (left/right order).\n'
    + f'window.{global_name} = ' + json.dumps(manifest, separators=(',', ':')) + ';\n'
)
print(f'{model} {fabric}: {len(axis)} priced configurations × {len(colours)} colours verified; {len(filenames)} unique photographs imported unchanged.')
