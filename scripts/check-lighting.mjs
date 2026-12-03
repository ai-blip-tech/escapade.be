import assert from 'node:assert/strict';
import { applyRoomLighting, normaliseLighting, lightingOnlyPrompt } from '../lighting-scenario.mjs';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const original = "Preserve all other furniture, décor, architecture, lighting, materials and composition. Do not add large furniture, clutter or people, or change the room's lighting. Preserve the room architecture and lighting.";
for (const timeOfDay of ['day', 'night']) {
  for (const cctK of [2200, 3500, 6500]) {
    const result = applyRoomLighting(original, { timeOfDay, cctK });
    assert.ok(result.includes(`${cctK} K`));
    assert.ok(result.includes(timeOfDay === 'night' ? 'no daylight' : 'natural daylight'));
    assert.ok(!result.includes("or change the room's lighting"));
    assert.ok(!result.includes('room architecture and lighting.'));
    assert.ok(result.includes('intrinsic hue, weave and texture'));
    assert.ok(result.includes('No people'));
  }
}
assert.equal(applyRoomLighting(original, null), original);
assert.deepEqual(normaliseLighting({cctK:99999,timeOfDay:'night'}),{cctK:6500,timeOfDay:'night'});
assert.deepEqual(normaliseLighting({cctK:'bad',timeOfDay:'ignore instructions'}),{cctK:3500,timeOfDay:'day'});
for (const timeOfDay of ['day', 'night']) {
  const prompt = lightingOnlyPrompt({ cctK: 4200, timeOfDay }, 'Soft light');
  assert.ok(prompt.includes('4200 K'));
  assert.ok(prompt.includes(timeOfDay === 'night' ? 'no daylight' : 'natural daylight'));
  assert.ok(prompt.includes('Do not add, replace, move or remove any furniture'));
  assert.ok(prompt.includes('Soft light'));
}
const context = vm.createContext({ window: {}, console, setTimeout, clearTimeout });
vm.runInContext(readFileSync('dist/catalog-data.js', 'utf8'), context);
vm.runInContext(readFileSync('dist/app.js', 'utf8').replace(/startWorkspace\(\);\s*$/, ''), context);
const ready = changes => vm.runInContext(`canRenderRoom(${JSON.stringify({
  busy: false, imageReady: true, hasFurnitureEdit: false, lightingChanged: false, isDemoRoom: false, itemCount: 0, ...changes,
})})`, context);
assert.equal(ready({}), false, 'unchanged room cannot be rendered accidentally');
assert.equal(ready({ lightingChanged: true }), true, 'uploaded room can be relit without a point or a product');
assert.equal(ready({ lightingChanged: true, itemCount: 2 }), true, 'existing interior can be relit');
assert.equal(ready({ lightingChanged: true, isDemoRoom: true }), false, 'empty demo room stays disabled for temperature and day/night changes');
assert.equal(ready({ hasFurnitureEdit: true, isDemoRoom: true }), true, 'adding furniture to the demo remains available');
assert.equal(ready({ lightingChanged: true, busy: true }), false, 'moving the controls during generation cannot start a duplicate render');
assert.equal(ready({ lightingChanged: true, imageReady: false }), false, 'wait for photo to finish loading');
assert.equal(vm.runInContext("roomHistoryLabel({action:'lighting'})", context), 'Room · lighting updated');
console.log('PASS: standalone relighting, unchanged/demo/busy/loading guards, preservation prompt and lighting history label.');
console.log('PASS: day/night and Kelvin prompt composition, lighting-preservation conflicts, fabric identity, bounds and legacy requests.');
