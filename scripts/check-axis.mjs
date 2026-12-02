import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const context = vm.createContext({ window: {}, crypto: webcrypto });
for (const path of ['dist/catalog-data.js', 'dist/axis-gallery-data.js', 'dist/axis-eloa-gallery-data.js']) vm.runInContext(readFileSync(path, 'utf8'), context);
vm.runInContext(readFileSync('dist/app.js', 'utf8').replace(/startWorkspace\(\);\s*$/, ''), context);
const assets = vm.runInContext(`(() => {
  if (families[0] !== 'Arc' || families[1] !== 'Axis') throw Error('AXIS must follow Arc');
  const sources = [];
  let count = 0;
  for (const [model, composition] of compositions.entries()) {
    if (composition.sourceModel !== 'Axis') continue;
    if (!composition.hasReference) throw Error('Missing AXIS reference');
    for (const entry of composition.entries) {
      count++;
      for (const fabric of ['Avela', 'Eloa']) for (const colour of fabrics[fabric].colors) {
        const selection = {...state, model, width:entry.width/10, widthRight:entry.depth/10, fabric, colour};
        const gallery = availableGallery(selection);
        const photos = gallery.filter(photo => !photo.technical);
        const drawings = gallery.filter(photo => photo.technical);
        if (photos.length !== (composition.id === 'ottoman' ? 1 : 5)) throw Error('Missing views: '+entry.code);
        if (drawings.length !== (composition.id === 'ottoman' ? 0 : 1)) throw Error('Missing drawing: '+entry.code);
        if (drawings.length && !drawings[0].src.endsWith('_'+entry.key.replace('/','-')+'.jpg')) throw Error('Wrong drawing size: '+entry.code);
        if (!photos.every(photo => photo.src.includes('_'+fabric.toLowerCase()+'_'+colour.toLowerCase()+'_'))) throw Error('Wrong fabric or colour');
        if (arcImageForSelection(selection) !== photos[0].src || productImageFor(composition,selection) !== photos[0].src) throw Error('Mismatched editor reference');
        const proposal = createProposalSnapshot('', selection);
        if (proposal.primaryImage !== photos[0].src || proposal.price !== entry.prices.B || !proposal.hasReference) throw Error('Wrong proposal');
        if (proposal.dimensionDrawing !== (drawings[0]?.src || '')) throw Error('Wrong proposal drawing');
        if (proposal.fabric !== fabric || proposal.colour !== colour || proposal.priceCategory !== 'B') throw Error('Wrong fabric in proposal');
        sources.push(proposal.fabricTexture);
        for (const photo of gallery) sources.push(photo.src);
      }
    }
  }
  if (count !== 73) throw Error('Missing configurations: '+count);
  const index = compositions.findIndex(item => item.family === 'Axis' && item.id === 'sofa');
  const selection = {...state, model:index, width:200, colour:'Cognac'};
  if (priceForSelection(selection) !== 1033.71) throw Error('Axis S 200 Fabric B must match workbook H4');
  if (priceForSelection({...selection, fabric:'Wesley'}) !== 949.10) throw Error('Axis S 200 Fabric A must match workbook G4');
  if (priceForSelection({...selection, fabric:'Eloa'}) !== 1033.71) throw Error('Eloa is category B, same as Avela');
  if (!productImageFor(compositions[index], {...selection,width:240}).includes('s_240_')) throw Error('Size image did not change');
  const col = compositions.findIndex(item => item.family === 'Axis' && item.id === 'corner-left');
  if (!arcImageForSelection({...selection, model:col,width:230,widthRight:300}).includes('col_300-230_')) throw Error('COL dimensions reversed incorrectly');
  Object.assign(state, selection, {model:col,width:230,widthRight:300});
  if (!dimensionsDetailMarkup().includes('axis_col_230-300.jpg')) throw Error('Missing drawer drawing');
  return sources;
})()`, context);
for (const asset of assets) assert.ok(existsSync(`dist/${asset}`), `Missing asset: ${asset}`);
console.log('PASS: 73 AXIS configurations in Avela (5 colours) and Eloa (4 colours), gallery assets and swatches, drawings, editor references, fabric-category prices and proposal snapshots.');
