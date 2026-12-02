import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';

const context = vm.createContext({window:{}, crypto:webcrypto});
for (const path of ['dist/catalog-data.js','dist/arc-eloa-gallery-data.js']) vm.runInContext(readFileSync(path,'utf8'),context);
vm.runInContext(readFileSync('dist/app.js','utf8').replace(/startWorkspace\(\);\s*$/, ''),context);
const assets = vm.runInContext(`(() => {
  const assets=[];
  let configurations=0;
  for (const [model,composition] of compositions.entries()) {
    if (composition.sourceModel!=='Arc') continue;
    for (const row of composition.entries) {
      configurations++;
      for (const colour of fabrics.Eloa.colors) {
        const selection={...state,model,fabric:'Eloa',colour,width:row.width/10,widthRight:row.depth/10};
        const gallery=availableGallery(selection);
        const photos=gallery.filter(item=>!item.technical);
        if (photos.length!==(composition.mode==='none'?1:5)) throw Error('Missing Arc Eloa views: '+row.code);
        if (!photos.every(photo=>photo.src.includes('_eloa_'+colour.toLowerCase()+'_'))) throw Error('Wrong Arc Eloa colour');
        if (productImageFor(composition,selection)!==photos[0].src || arcImageForSelection(selection)!==photos[0].src) throw Error('Wrong editor reference');
        const proposal=createProposalSnapshot('',selection);
        if (proposal.primaryImage!==photos[0].src || proposal.price!==row.prices.B || proposal.fabric!=='Eloa') throw Error('Wrong Eloa proposal');
        if (composition.mode!=='none' && !proposal.dimensionDrawing.startsWith('assets/arc-dimensions/')) throw Error('Missing Arc drawing');
        assets.push(...gallery.map(item=>item.src),proposal.fabricTexture);
      }
    }
  }
  if (configurations!==74) throw Error('Missing Arc configurations: '+configurations);
  return assets;
})()`,context);
for (const asset of assets) assert.ok(existsSync('dist/'+asset),asset);
console.log('PASS: 74 Arc configurations × 4 Eloa colours, exact photos, shared technical drawings, category B prices, editor references and proposal snapshots.');
