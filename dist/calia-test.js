import * as THREE from './vendor/three/three.module.js';
import { prepareContinuousSwatch } from './calia-texture.mjs';
import { OrbitControls } from './vendor/three/OrbitControls.js';
import { CALIA_PRODUCTS, CALIA_VARIANTS, CALIA_FABRICS, prepareCaliaModel } from './calia-model.mjs';

const path = 'assets/calia-test/';
const panel = document.createElement('section');
panel.id = 'calia3dPanel'; panel.className = 'mode-panel'; panel.setAttribute('role', 'tabpanel');
panel.setAttribute('aria-label', 'Calia Italia 3D test');
panel.innerHTML = `
  <div class="calia-test-heading"><span class="eyebrow">Calia Italia · 3D test</span><h2 id="caliaHeading">Taylor. In every dimension.</h2><p>Explore the collection, choose a configuration and try fabric and leather upholstery.</p></div>
  <div class="calia-test-layout">
    <div class="calia-stage" id="caliaStage" aria-busy="true">
      <span class="product-chip" id="caliaChip">Taylor · Straight sofa</span>
      <button class="expand-button" id="caliaFullscreen" type="button" aria-label="View Taylor full screen">⛶</button>
      <div class="calia-canvas" id="caliaCanvas" role="img" aria-label="Interactive 3D model of Taylor sofa"></div>
      <div class="calia-loading" id="caliaLoading" role="status">Loading your 3D product…</div>
      <span class="calia-material-chip" id="caliaMaterialChip">Aston 7104 · Beige</span>
      <div class="calia-view-actions"><button type="button" data-calia-view="front">Front</button><button type="button" data-calia-view="side">Side</button><button type="button" data-calia-view="top">Top</button><button type="button" id="caliaReset">Reset view</button></div>
    </div>
    <div class="calia-controls">
      <span class="eyebrow">Make it yours</span><h2>Your furniture. Your choice.</h2>
      <label class="calia-field">Model<select id="caliaProduct" aria-label="Calia model">${Object.entries(CALIA_PRODUCTS).map(([id,product])=>`<option value="${id}">${product.label}${product.kind === 'armchair' ? ' · Armchair' : ''}</option>`).join('')}</select></label>
      <label class="calia-field">Configuration<select id="caliaVariant" aria-label="Product configuration"></select></label>
      <label class="calia-field">Width<select id="caliaWidth" aria-label="Product width"></select></label>
      <label class="calia-field" id="caliaSideRow" hidden>Corner side<select id="caliaSide" aria-label="Corner side"><option value="original">Original layout</option><option value="mirrored">Mirrored layout</option></select></label>
      <div class="calia-fabrics"><span>Upholstery · Fabric & leather</span><div class="calia-swatches" role="group" aria-label="Upholstery samples">${CALIA_FABRICS.map((f,i) => `<button type="button" data-calia-fabric="${f.id}" aria-pressed="${i === 0}" aria-label="${f.code} ${f.label}${f.kind === 'leather' ? ' Leather' : ''}"><img src="${path+f.file}" alt=""><span>${f.label}</span></button>`).join('')}</div><p id="caliaFabricCode">Aston 7104 · Category TA</p></div>
      <div class="calia-dimensions"><span>Width × depth × height</span><strong id="caliaDimensions">219 × 97 × 93 cm</strong></div>
      <p class="calia-variant-note" id="caliaVariantNote"></p>
      <p class="calia-help">Drag to rotate · Scroll or pinch to zoom</p>
      <button class="primary-button" id="caliaSaveView" type="button" disabled>Download this view <span>↗</span></button>
      <a class="calia-spec-link" id="caliaSpecifications" href="${path}taylor-technical.pdf" target="_blank" rel="noopener">Technical specifications ↗</a>
      <p class="calia-test-note">Test collection · Material and proportion preview. No price or order is created.</p>
    </div>
  </div>`;
document.querySelector('.closing-copy').before(panel);
document.body.classList.add('calia-test-mode');
const tab = document.createElement('button');
tab.type = 'button'; tab.className = 'mode-tab'; tab.dataset.mode = 'calia3d'; tab.setAttribute('role','tab');
tab.textContent = 'Calia Italia 3D'; tab.setAttribute('aria-selected','false');
document.querySelector('.mode-tabs').append(tab);
tab.addEventListener('click', () => window.setMode('calia3d'));
const $ = selector => panel.querySelector(selector);
let state = { variant: 'straight', width: 219, mirrored: false, fabric: 'beige' };
let model, renderer, camera, controls, scene, materialVersion = 0, modelVersion = 0, failed = false;
const buffers = new Map(), textures = new Map();
const loading = $('#caliaLoading'), stage = $('#caliaStage');
function showError() {
  failed = true; loading.hidden = false; loading.textContent = 'The 3D view could not load. Please refresh or try a browser with WebGL enabled.';
  stage.setAttribute('aria-busy','false'); $('#caliaSaveView').disabled = true;
}
function render() { if (renderer && !failed) renderer.render(scene, camera); }
function resize() {
  if (!renderer) return;
  const box = $('#caliaCanvas').getBoundingClientRect();
  if (!box.width || !box.height) return;
  renderer.setSize(box.width, box.height); camera.aspect = box.width / box.height; camera.updateProjectionMatrix(); render();
}
function view(mode = 'perspective') {
  if (!model) return;
  const bounds = new THREE.Box3().setFromObject(model), size = bounds.getSize(new THREE.Vector3());
  controls.target.set(0, size.y * .44, 0);
  const maxSize = Math.max(size.x, size.z * 1.2, size.y * 1.6);
  const distance = maxSize / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * Math.max(1, 1 / camera.aspect) * 1.25;
  const direction = mode === 'front' ? new THREE.Vector3(0,.18,1) : mode === 'side' ? new THREE.Vector3(1,.22,0) : mode === 'top' ? new THREE.Vector3(0,1,.001) : new THREE.Vector3(1,.55,1.7);
  camera.position.copy(controls.target).add(direction.normalize().multiplyScalar(distance));
  controls.minDistance = maxSize * .45; controls.maxDistance = distance * 2.5;
  controls.update(); controls.saveState(); render();
}
function fabricMaterial(texture, upholstery) {
  const material = upholstery.kind === 'leather'
    ? new THREE.MeshPhysicalMaterial({ map:texture, roughness:.52, metalness:0, side:THREE.DoubleSide,
      clearcoat:.12, clearcoatRoughness:.48, ior:1.45, specularIntensity:.5 })
    : new THREE.MeshStandardMaterial({ map:texture, roughness:.94, metalness:0, side:THREE.DoubleSide });
  // One continuous coordinate field across the complete assembled product.
  // Prepared seamless swatches and soft projection blending avoid photo tiles
  // and abrupt grain changes on curved arms and cushions.
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vCaliaPosition; varying vec3 vCaliaNormal;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCaliaPosition=position;vCaliaNormal=normal;');
    shader.fragmentShader = 'varying vec3 vCaliaPosition; varying vec3 vCaliaNormal;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec3 caliaBlend=pow(abs(normalize(vCaliaNormal)),vec3(2.0));
      caliaBlend/=max(dot(caliaBlend,vec3(1.0)),0.0001);
      vec4 caliaTex=texture2D(map,vCaliaPosition.zy/.22)*caliaBlend.x
        +texture2D(map,vCaliaPosition.xz/.22)*caliaBlend.y
        +texture2D(map,vCaliaPosition.xy/.22)*caliaBlend.z;
      diffuseColor*=caliaTex;`);
  };
  material.customProgramCacheKey = () => 'calia-continuous-upholstery-2';
  return material;
}
function disposeModel(old) {
  if (!old) return;
  scene.remove(old);
  const materials = new Set();
  old.traverse(node => { if(node.isMesh) { node.geometry.dispose(); (Array.isArray(node.material)?node.material:[node.material]).forEach(m=>materials.add(m)); } });
  materials.forEach(m=>m.dispose());
}
async function applyFabric() {
  const version = ++materialVersion, fabric = CALIA_FABRICS.find(f=>f.id===state.fabric);
  $('#caliaFabricCode').textContent = `${fabric.code} · ${fabric.kind === 'leather' ? 'Leather' : 'Fabric · Category TA'}`;
  $('#caliaMaterialChip').textContent = `${fabric.code} · ${fabric.label}`;
  panel.querySelectorAll('[data-calia-fabric]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.caliaFabric===state.fabric)));
  if (!textures.has(fabric.id)) textures.set(fabric.id, new THREE.TextureLoader().loadAsync(path+fabric.file).then(texture=>{
    prepareContinuousSwatch(texture,fabric);
    texture.colorSpace=THREE.SRGBColorSpace; texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    texture.anisotropy=renderer.capabilities.getMaxAnisotropy(); return texture;
  }));
  const texture = await textures.get(fabric.id);
  if (version !== materialVersion || !model) return;
  const upholstery = fabricMaterial(texture, fabric), base = new THREE.MeshStandardMaterial({color:0x272522,roughness:.65,side:THREE.DoubleSide});
  const oldMaterials = new Set();
  model.traverse(node=>{
    if (!node.isMesh) return;
    const list=Array.isArray(node.material)?node.material:[node.material]; list.forEach(m=>oldMaterials.add(m));
    const mapped = list.map((m,index)=>node.userData.baseMaterialSlots[index]?base:upholstery);
    node.material=Array.isArray(node.material)?mapped:mapped[0];
  });
  base.userData.caliaBase=true;
  oldMaterials.forEach(m=>m.dispose()); render();
}
function updateFields() {
  const variant=CALIA_VARIANTS[state.variant], product=CALIA_PRODUCTS[variant.product];
  $('#caliaProduct').value=variant.product;
  $('#caliaVariant').innerHTML=product.variants.map(id=>`<option value="${id}">${CALIA_VARIANTS[id].label}</option>`).join('');
  $('#caliaVariant').value=state.variant;
  $('#caliaHeading').textContent=`${product.label}. In every dimension.`;
  $('#caliaFullscreen').setAttribute('aria-label',`View ${product.label} full screen`);
  $('#caliaCanvas').setAttribute('aria-label',`Interactive 3D model of ${product.label} ${product.kind}`);
  $('#caliaSpecifications').hidden=!product.specifications;
  if(product.specifications) $('#caliaSpecifications').href=path+product.specifications;
  $('#caliaWidth').innerHTML=variant.widths.map(w=>`<option value="${w}">${w} cm</option>`).join('');
  $('#caliaWidth').value=String(state.width); $('#caliaWidth').disabled=variant.widths.length===1;
  $('#caliaSideRow').hidden=state.variant!=='corner';
  $('#caliaChip').textContent=`${product.label} · ${variant.label}`;
  $('#caliaDimensions').textContent=`${state.width} × ${variant.depth} × ${variant.height} cm`;
  $('#caliaVariantNote').textContent=state.variant==='straight'&&state.width!==219
    ? 'Parametric size preview based on the supplied 3-seater model. Armrest width, depth and height are preserved.'
    : state.mirrored ? 'Mirrored preview of the supplied corner model.' : 'Original manufacturer 3D geometry.';
}
async function updateModel() {
  const version=++modelVersion;
  failed=false; loading.hidden=false; loading.textContent='Loading your 3D product…'; stage.setAttribute('aria-busy','true'); $('#caliaSaveView').disabled=true;
  updateFields();
  try {
    const file=CALIA_VARIANTS[state.variant].file;
    if(!buffers.has(file)) buffers.set(file,fetch(path+file).then(response=>{if(!response.ok)throw Error('Model unavailable');return response.arrayBuffer();}));
    const buffer=await buffers.get(file);
    if(version!==modelVersion)return;
    const next=prepareCaliaModel(buffer,state.variant,state.width,state.mirrored);
    disposeModel(model); model=next; scene.add(model);
    await applyFabric();
    if(version!==modelVersion)return;
    resize();view();loading.hidden=true;stage.setAttribute('aria-busy','false');$('#caliaSaveView').disabled=false;
  } catch(error) { console.error('Calia 3D model failed',error);if(version===modelVersion)showError(); }
}
window.setMode('calia3d');
try {
  renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0xefede7);
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  $('#caliaCanvas').append(renderer.domElement);renderer.domElement.style.touchAction='none';
  renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();showError();});
  scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(36,1,.01,80);
  controls=new OrbitControls(camera,renderer.domElement);controls.enablePan=false;controls.maxPolarAngle=Math.PI*.49;controls.minPolarAngle=.001;controls.addEventListener('change',render);
  scene.add(new THREE.HemisphereLight(0xffffff,0x77766d,2.3));
  const key=new THREE.DirectionalLight(0xfff6e8,3.5);key.position.set(-3,5,4);key.castShadow=true;
  key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-4,right:4,top:4,bottom:-4,near:.1,far:20});key.shadow.bias=-.0003;key.shadow.normalBias=.018;scene.add(key);
  const fill=new THREE.DirectionalLight(0xe4edff,1.3);fill.position.set(4,2,-3);scene.add(fill);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(30,30),new THREE.ShadowMaterial({color:0x3b3a31,opacity:.15}));ground.rotation.x=-Math.PI/2;ground.position.y=-.004;ground.receiveShadow=true;scene.add(ground);
  new ResizeObserver(resize).observe($('#caliaCanvas'));
  $('#caliaProduct').addEventListener('change',event=>{state.variant=CALIA_PRODUCTS[event.target.value].variants[0];state.width=CALIA_VARIANTS[state.variant].defaultWidth;state.mirrored=false;$('#caliaSide').value='original';updateModel();});
  $('#caliaVariant').addEventListener('change',event=>{state.variant=event.target.value;state.width=CALIA_VARIANTS[state.variant].defaultWidth;state.mirrored=false;$('#caliaSide').value='original';updateModel();});
  $('#caliaWidth').addEventListener('change',event=>{state.width=Number(event.target.value);updateModel();});
  $('#caliaSide').addEventListener('change',event=>{state.mirrored=event.target.value==='mirrored';updateModel();});
  panel.querySelectorAll('[data-calia-fabric]').forEach(button=>button.addEventListener('click',()=>{state.fabric=button.dataset.caliaFabric;applyFabric().catch(showError);}));
  panel.querySelectorAll('[data-calia-view]').forEach(button=>button.addEventListener('click',()=>view(button.dataset.caliaView)));
  $('#caliaReset').addEventListener('click',()=>view());
  $('#caliaFullscreen').addEventListener('click',async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.requestFullscreen();resize();}catch{loading.hidden=false;loading.textContent='Full screen is unavailable in this browser. You can still rotate and zoom the sofa.';}
  });
  $('#caliaSaveView').addEventListener('click',()=>{render();renderer.domElement.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`calia-${CALIA_VARIANTS[state.variant].product}-${state.variant}-${state.width}cm-${state.fabric}.png`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');});
  await updateModel();
} catch(error){console.error('Calia 3D unavailable',error);showError();}
