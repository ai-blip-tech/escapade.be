import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Box3, Vector3 } from '../dist/vendor/three/three.module.js';
import { CALIA_PRODUCTS, CALIA_VARIANTS, CALIA_FABRICS, prepareTaylorModel } from '../dist/calia-model.mjs';
import { orientTaylorSurfaces } from '../dist/calia-geometry.mjs';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from '../dist/vendor/three/three.module.js';

// Regression: inward winding is invisible with front-face culling, and merely
// enabling DoubleSide leaves shadow normal offsets pointing inside the sofa.
const fixture = new Group();
const box = new BoxGeometry(1,1,1).toNonIndexed();
const positions = box.attributes.position;
for (let i=0;i<positions.count;i+=3) {
  const second=[positions.getX(i+1),positions.getY(i+1),positions.getZ(i+1)];
  positions.setXYZ(i+1,positions.getX(i+2),positions.getY(i+2),positions.getZ(i+2));
  positions.setXYZ(i+2,...second);
}
// Split a single closed surface across two meshes, as in the supplied 3DS.
for (const [start,count] of [[0,18],[18,18]]) {
  const geometry=box.clone();
  geometry.setIndex(Array.from({length:count},(_,i)=>i+start));
  fixture.add(new Mesh(geometry,new MeshStandardMaterial()));
}
const repair=orientTaylorSurfaces(fixture);
assert.equal(repair.repairedFaces,12);
for (const mesh of fixture.children) {
  const p=mesh.geometry.attributes.position,n=mesh.geometry.attributes.normal;
  for (const id of mesh.geometry.index.array) {
    assert.ok(p.getX(id)*n.getX(id)+p.getY(id)*n.getY(id)+p.getZ(id)*n.getZ(id)>0,'normals must face outwards across split mesh boundaries');
  }
}
const manifest = JSON.parse(readFileSync('dist/assets/calia-test/source-manifest.json','utf8'));
for (const source of manifest.sources) {
  const bytes=readFileSync('dist/assets/calia-test/'+source.file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),source.sha256,source.file+' must match the supplied archive');
}
assert.equal(CALIA_FABRICS.length,4);
assert.deepEqual(Object.keys(CALIA_PRODUCTS),['taylor','elisir','puella']);
assert.equal(CALIA_FABRICS.find(material=>material.id==='cognac-leather').kind,'leather');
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
      if(variant.product==='taylor') assert.ok(root.userData.surfaceRepair.repairedFaces>0,'repair inverted export surfaces');
      if(id==='corner') {
        const cushion=root.getObjectByName('FTE20_7');
        const p=cushion.geometry.attributes.position,n=cushion.geometry.attributes.normal;
        let upward=0,downward=0;
        for(let i=0;i<p.count;i++) if(p.getY(i)>.4&&p.getY(i)<.5) {
          if(n.getY(i)>.7)upward++;
          if(n.getY(i)<-.7)downward++;
        }
        assert.ok(upward>400&&downward===0,'corner seat tops must receive studio light like the straight module');
      }
    }
  }
  assert.throws(()=>prepareTaylorModel(buffer,id,999),/available product configuration/);
}
console.log('PASS: exact source hashes, three fabrics and cognac leather, Taylor/Elisir/Puella models, sizes/mirror, fixed depth/height, upholstery/base groups and outward lighting normals across export fragments.');
