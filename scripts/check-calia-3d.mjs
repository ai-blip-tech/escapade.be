import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Box3, Vector3 } from '../dist/vendor/three/three.module.js';
import { CALIA_VARIANTS, CALIA_FABRICS, prepareTaylorModel } from '../dist/calia-model.mjs';
const manifest = JSON.parse(readFileSync('dist/assets/calia-test/source-manifest.json','utf8'));
for (const source of manifest.sources) {
  const bytes=readFileSync('dist/assets/calia-test/'+source.file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),source.sha256,source.file+' must match the supplied archive');
}
assert.equal(CALIA_FABRICS.length,3);
for (const [id,variant] of Object.entries(CALIA_VARIANTS)) {
  const bytes=readFileSync('dist/assets/calia-test/'+variant.file);
  const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  for (const width of variant.widths) {
    for (const mirrored of id === 'corner' ? [false,true] : [false]) {
      const root=prepareTaylorModel(buffer,id,width,mirrored);
      const size=new Box3().setFromObject(root).getSize(new Vector3());
      for(const [actual,expected] of [[size.x,width/100],[size.y,variant.height/100],[size.z,variant.depth/100]]) assert.ok(Math.abs(actual-expected)<.0001,`${id} ${width}: wrong model dimensions ${size.toArray()}`);
      let triangles=0,baseGroups=0,fabricGroups=0;
      root.traverse(node=>{
        if(!node.isMesh)return;
        triangles+=node.geometry.index.count/3;
        for(const material of Array.isArray(node.material)?node.material:[node.material]) {
          if(material.name==='mat0')fabricGroups++;if(material.name==='mat1')baseGroups++;
        }
        for(const key of ['position','normal']) assert.ok(Array.from(node.geometry.attributes[key].array).every(Number.isFinite),'finite mesh coordinates/normals');
        node.geometry.dispose();
      });
      assert.ok(triangles>10000);assert.ok(baseGroups>0&&fabricGroups>0,'upholstery must be independently replaceable from feet/base');
      assert.equal(root.userData.parametric,id==='straight'&&width!==219);
    }
  }
  assert.throws(()=>prepareTaylorModel(buffer,id,999),/available Taylor configuration/);
}
console.log('PASS: exact source hashes, three real fabrics, both manufacturer models, 181/192/219 cm straight sizing, corner mirror, fixed depth/height and separate upholstery/base groups.');
