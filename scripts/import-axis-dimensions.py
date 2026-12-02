"""Import supplied AXIS drawings; verify every sofa size against the catalog."""
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
target = root / 'dist/assets/axis-dimensions'
catalog = json.loads((root / 'dist/catalog-data.js').read_text().split(' = ', 1)[1].rstrip(';\n'))
prefixes = {'sofa': 's', 'chaise-left': 'sll', 'chaise-right': 'slr', 'corner': 'c', 'corner-left': 'col', 'corner-right': 'cor'}
expected = {
    f"axis_{prefixes[row['kind']]}_{row['key'].replace('/', '-')}.jpg"
    for row in catalog if row['family'] == 'Axis'
}
with ZipFile(sys.argv[1]) as archive:
    drawings = {Path(name).name: name for name in archive.namelist() if name.lower().endswith('.jpg')}
    assert set(drawings) == expected, {'missing': expected - set(drawings), 'extra': set(drawings) - expected}
    target.mkdir(parents=True, exist_ok=True)
    for name, source in drawings.items():
        assert re.fullmatch(r'axis_[a-z]+_[0-9-]+\.jpg', name), name
        (target / name).write_bytes(archive.read(source))
print(f'Imported {len(drawings)} AXIS drawings; exact catalog configuration and size coverage verified.')
