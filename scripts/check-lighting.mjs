import assert from 'node:assert/strict';
import { applyRoomLighting, normaliseLighting } from '../lighting-scenario.mjs';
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
console.log('PASS: day/night and Kelvin prompt composition, lighting-preservation conflicts, fabric identity, bounds and legacy requests.');
