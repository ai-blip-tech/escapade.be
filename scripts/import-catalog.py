"""Read the supplied CEE workbook; emit storefront records, not packaging sizes."""
import json, re, sys
import openpyxl

book = openpyxl.load_workbook(sys.argv[1], data_only=True)
catalog = []
mapping = {'S': 'sofa', 'SLL': 'chaise-left', 'SLR': 'chaise-right', 'SFL': 'freechair-left', 'SFR': 'freechair-right', 'C': 'corner', 'COL': 'corner-left', 'COR': 'corner-right', 'P': 'ottoman', 'K50': 'cushion'}
for sheet in book:
    rows = list(sheet.values)
    # Element dimensions describe finished modules. "Big. package" is not a product dimension.
    dimensions = {}
    for row in rows:
        code, size = str(row[2] or '').replace(' ', ''), row[10]
        if code and isinstance(size, str):
            nums = re.findall(r'\d+(?:\.\d+)?', size)
            if len(nums) >= 2:
                dimensions[code] = [round(float(x)*10) for x in nums[:3]]
    for n, row in enumerate(rows, 1):
        if row[2] == 'Elements': break
        code = str(row[2] or '')
        match = re.fullmatch(r'(SLL|SLR|SFL|SFR|COL|COR|S|C) (\d+(?:/\d+)?)', code)
        kind = mapping.get(match[1] if match else code)
        if not kind or not all(isinstance(v, (float, int)) for v in row[6:9]): continue
        size = match[2] if match else 'one'
        family = sheet.title
        if sheet.title == 'Ronda' and kind == 'sofa': kind = 'armchair'
        if kind == 'ottoman': family = 'Ottoman'
        if kind == 'cushion':
            if sheet.title != 'Arc': continue
            family = 'Scatter cushion'
        variant = sheet.title if kind == 'ottoman' else kind
        dims = dimensions.get(code.replace(' ', ''), [])
        if match and '/' in size:
            width, depth = [int(x)*10 for x in size.split('/')]
        elif match:
            width = int(size)*10
            module = dimensions.get(('FL130' if kind.startswith('freechair') else 'LL120' if kind.startswith('chaise') else 'S180'), [])
            depth = (module[1] if len(module)>1 else (880 if kind == 'armchair' else 1070))
        else:
            width, depth = dims[:2]
        catalog.append(dict(family=family, sourceModel=sheet.title, variant=variant, kind=kind, key=size,
            code=code, label=row[3], width=width, depth=depth,
            height=dims[2] if len(dims)>2 else None,
            prices={c:round(row[6+i],2) for i,c in enumerate('ABC')}, sourceRow=n))
print(json.dumps(catalog, ensure_ascii=False))
