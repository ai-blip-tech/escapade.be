import { TDSLoader } from './vendor/three/TDSLoader.js';
import { Box3, Group, Mesh, Texture, Vector3, Matrix4, Float32BufferAttribute } from './vendor/three/three.module.js';
import { orientTaylorSurfaces } from './calia-geometry.mjs';
import { mergeVertices } from './vendor/three/BufferGeometryUtils.js';

export const CALIA_PRODUCTS = {
  taylor: { label: 'Taylor', kind: 'sofa', variants: ['straight','corner'], baseMaterials: ['mat1'], specifications: 'taylor-technical.pdf' },
  elisir: { label: 'Elisir', kind: 'sofa', variants: ['elisir-sofa'], baseMaterials: ['mat1','mat2','mat3'] },
  puella: { label: 'Puella', kind: 'armchair', variants: ['puella-armchair'], baseMaterials: ['mat1','mat2','mat3'] },
};
export const CALIA_VARIANTS = {
  straight: { product: 'taylor', label: 'Straight sofa', file: 'scene.3ds', widths: [181, 192, 219], defaultWidth: 219, depth: 97, height: 93 },
  corner: { product: 'taylor', label: 'Corner sofa', file: 'corner-scene.3ds', widths: [292], defaultWidth: 292, depth: 230, height: 93 },
  'elisir-sofa': { product: 'elisir', label: '3-seater sofa', file: 'elisir-sofa.3ds', widths: [231], defaultWidth: 231, depth: 108, height: 96 },
  'puella-armchair': { product: 'puella', label: 'Armchair', file: 'puella-armchair.3ds', widths: [85], defaultWidth: 85, depth: 95, height: 90 },
};
export const CALIA_FABRICS = [
  { id: 'beige', label: 'Beige', code: 'Aston 7104', file: 'aston-beige.jpg' },
  { id: 'blue', label: 'Blue', code: 'Aston 737', file: 'aston-blue.jpg' },
  { id: 'green', label: 'Green', code: 'Aston 758', file: 'aston-green.jpg' },
  { id: 'cognac-leather', label: 'Cognac', code: 'Nature S 4010', file: 'nature-s-4010-cognac.jpg', kind: 'leather' },
];

export function prepareCaliaModel(buffer, variantId, width, mirrored = false) {
  const variant = CALIA_VARIANTS[variantId];
  if (!variant || !variant.widths.includes(width)) throw new Error('Choose an available product configuration.');
  const loader = new TDSLoader();
  // Geometry and original material groups come from the supplied 3DS. Upholstery
  // maps are selected separately, so the loader must not fetch embedded paths.
  loader.readMap = () => new Texture();
  const source = loader.parse(buffer, '');
  source.updateMatrixWorld(true);
  const rawBounds = new Box3().setFromObject(source);
  const size = rawBounds.getSize(new Vector3()), center = rawBounds.getCenter(new Vector3());
  const bake = new Matrix4().makeRotationX(-Math.PI / 2).multiply(
    new Matrix4().makeTranslation(-center.x, -center.y, -rawBounds.min.z));
  const root = new Group();
  source.traverse(node => {
    if (!node.isMesh) return;
    let geometry = node.geometry.clone().applyMatrix4(new Matrix4().multiplyMatrices(bake, node.matrixWorld));
    const positions = geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      let x = positions.getX(i) / size.x * variant.defaultWidth / 100;
      if (variantId === 'straight' && width !== variant.defaultWidth) {
        const fixedArm = .34, inner = variant.defaultWidth / 200 - fixedArm;
        const delta = (width - variant.defaultWidth) / 200;
        x = x < -inner ? x - delta : x > inner ? x + delta : x * (inner + delta) / inner;
      }
      positions.setXYZ(i, x, positions.getY(i) / size.z * variant.height / 100,
        positions.getZ(i) / size.y * variant.depth / 100);
    }
    geometry.deleteAttribute('normal'); geometry.deleteAttribute('uv');
    const welded = mergeVertices(geometry, .00001); geometry.dispose(); geometry = welded;
    geometry.computeVertexNormals();
    const uv = new Float32Array(geometry.attributes.position.count * 2);
    geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    const mesh = new Mesh(geometry, node.material);
    mesh.userData.baseMaterialSlots = (Array.isArray(node.material) ? node.material : [node.material])
      .map(material => CALIA_PRODUCTS[variant.product].baseMaterials.includes(material.name));
    mesh.name = node.name; mesh.castShadow = true; mesh.receiveShadow = true;
    root.add(mesh);
  });
  const surfaceRepair = orientTaylorSurfaces(root);
  if (mirrored) root.scale.x = -1;
  root.userData = { product: variant.product, variant: variantId, width, depth: variant.depth, height: variant.height, mirrored,
    surfaceRepair, parametric: variantId === 'straight' && width !== 219 };
  return root;
}

// Compatibility for existing geometry checks and older imports.
export { prepareCaliaModel as prepareTaylorModel };
