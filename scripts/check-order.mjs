import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
const saved = new Map();
const context = vm.createContext({ window: { open: () => ({ location: { replace() {} } }) }, crypto: webcrypto, structuredClone, console, setTimeout, clearTimeout,
  location: { href: 'http://localhost/' }, localStorage: { getItem: () => null, setItem() {} },
  ProjectStore: { put: async (key,value) => { saved.set(key,structuredClone(value)); } } });
vm.runInContext(readFileSync('dist/catalog-data.js','utf8'),context);
const app = readFileSync('dist/app.js','utf8').replace(/startWorkspace\(\);\s*$/, '');
vm.runInContext(app,context);
const verifiedCategories = JSON.parse(readFileSync('docs/fabric-price-categories.json','utf8')).categories;
assert.equal(vm.runInContext('JSON.stringify(Object.fromEntries(Object.entries(fabrics).map(([name,fabric])=>[name,fabric.category])))',context), JSON.stringify(verifiedCategories));
const result = await vm.runInContext(`(async () => {
  const selections = [];
  for (let model=0; model<compositions.length; model++) {
    const composition=compositions[model];
    for (const row of composition.entries) {
      const selection={...state,model,width:row.width/10,widthRight:row.depth/10};
      for (const [fabric,category] of Object.entries(fabrics).map(([name,fabric])=>[name,fabric.category])) {
        selection.fabric=fabric;
        if (priceForSelection(selection)!==row.prices[category]) throw Error('Wrong price: '+row.family+' '+row.code);
      }
      const dim=arcDimensionsForSelection(selection);
      if(dim.width!==row.width || dim.depth!==row.depth) throw Error('Wrong dimensions');
    }
    selections.push({ family:composition.family, label:composition.label });
  }
  const first={...state,model:0,width:200,colour:'Brown'};
  const second={...state,model:3,width:255,widthRight:275,colour:'Forest'};
  const items=[{...createProposalSnapshot('',first),quantity:1},{...createProposalSnapshot('',second),quantity:1},
    {family:'Rug',model:'Rug',price:null,quantity:1,size:'200 × 140 cm',dimensions:{width:2000,depth:1400}}];
  const proposal=await openCommercialProposal({selection:second,items,configurationImage:'data:image/webp;base64,AA=='});
  state.width=280; state.colour='Cognac';
  return { selections, proposal, firstPrice:priceForSelection(first), secondPrice:priceForSelection(second) };
})()`,context);
assert.equal(result.selections.filter(x=>x.family==='Contour').length,8);
assert.equal(result.proposal.items.length,3);
assert.equal(result.proposal.items[0].width,200);
assert.equal(result.proposal.items[1].colour,'Forest');
assert.equal(result.proposal.total,null);
assert.equal(result.firstPrice,891.03);
assert.equal(result.secondPrice,1826.05);
const durable=saved.get(`proposal:${result.proposal.id}`);
assert.equal(durable.items.length,3);
assert.equal(durable.configurationImage,'data:image/webp;base64,AA==');
const historyNames = vm.runInContext(`(() => {
  const axis = compositions.findIndex(item => item.family === 'Axis');
  const render = {id:'saved', label:'Arc · replaced sofa', selection:{...state,model:axis}};
  state.model=0;
  const first=roomHistoryLabel(render);
  selectFamily(state,'Contour');
  return {first,after:roomHistoryLabel(render),filename:roomRenderFilename(render),unknown:roomHistoryLabel({id:'legacy'})};
})()`,context);
assert.equal(historyNames.first,'Axis · replaced in room');
assert.equal(historyNames.after,historyNames.first);
assert.equal(historyNames.filename,'escapade-axis-saved.webp');
assert.equal(historyNames.unknown,'Product · added to room');
const replacementOrders = vm.runInContext(`(() => {
  const items = [{family:'Arc',model:'Sofa',price:891}, {family:'Armchair',model:'Armchair',price:300}];
  const configured = {family:'Arc',model:'Sofa + chaise left',price:1200,quantity:1};
  const replace = target => roomOrderAfterEdit(items, configured, 'replace', target);
  return {
    automatic: replace(''), invalid: replace('9'), explicit: replace('1'),
    existing: replace('existing'), add: roomOrderAfterEdit(items, configured, 'add', ''),
    empty: roomOrderAfterEdit([], configured, 'replace', ''), original: items,
    fallback: defaultRoomOrderTarget(items,'Axis'),
    matching: defaultRoomOrderTarget(items,'Arc'),
  };
})()`,context);
assert.equal(replacementOrders.automatic.length,2);
assert.equal(replacementOrders.automatic[0].model,'Sofa + chaise left');
assert.equal(replacementOrders.automatic[1].family,'Armchair');
assert.equal(replacementOrders.invalid[0].price,1200);
assert.equal(replacementOrders.explicit[1].price,1200);
assert.equal(replacementOrders.existing.length,3);
assert.equal(replacementOrders.add.length,3);
assert.equal(replacementOrders.empty.length,1);
assert.equal(replacementOrders.original[0].model,'Sofa');
assert.equal(replacementOrders.fallback,'1');
assert.equal(replacementOrders.matching,'0');
console.log('PASS: Replace never requires an extra order choice; default family match, explicit choice, existing furniture, Add and immutable order snapshots.');
console.log('PASS: 300 catalog configurations and dimensions, independent items, exact EUR prices, complete order snapshot, unknown price handling and durable proposal.');
