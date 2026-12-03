const compositions = [
  { id: "sofa", label: "Sofa", product: "assets/arc-model-sofa.png", asset: "01_arc_sofa_main.png", mode: "single", widths: [180, 200, 220, 240, 260, 280], base: 200, defaultWidth: 200 },
  { id: "chaise-left", label: "Sofa + chaise left", product: "assets/arc-model-chaise-left.png", asset: "05_arc_sofa_chaise_left.png", mode: "single", widths: [220, 240, 260, 280, 300], base: 220, defaultWidth: 220 },
  { id: "chaise-right", label: "Sofa + chaise right", product: "assets/arc-model-chaise-right.png", asset: "06_arc_sofa_chaise_right.png", mode: "single", widths: [220, 240, 260, 280, 300], base: 220, defaultWidth: 220 },
  { id: "corner", label: "Corner sofa", product: "assets/arc-model-corner.png", asset: "07_arc_corner_sofa.png", mode: "dual", left: [255, 275, 295, 315], right: [255, 275, 295, 315], base: 510 },
  { id: "corner-left", label: "Open corner left", product: "assets/arc-model-open-left.png", asset: "08_arc_open_corner_left.png", mode: "dual", left: [205, 225, 245, 265, 285], right: [255, 275, 295, 315], base: 460 },
  { id: "corner-right", label: "Open corner right", product: "assets/arc-model-open-right.png", asset: "09_arc_open_corner_right.png", mode: "dual", left: [255, 275, 295, 315], right: [205, 225, 245, 265, 285], base: 460 },
  { id: "ottoman", label: "Ottoman", product: "assets/arc-model-ottoman.png", asset: "10_arc_ottoman.png", mode: "none" },
  { id: "cushion", label: "Scatter cushion", product: "assets/arc-model-cushion.png", asset: "11_arc_scatter_cushion.png", mode: "none" },
];

const catalog = window.ESCAPADE_CATALOG || [];
compositions.forEach(item => { item.family = item.id === 'ottoman' ? 'Ottoman' : item.id === 'cushion' ? 'Scatter cushion' : 'Arc'; item.sourceModel = 'Arc'; item.variant = item.id === 'ottoman' ? 'Arc' : item.id; });
for (const record of catalog) {
  if (compositions.some(item => item.family === record.family && item.variant === record.variant)) continue;
  const template = compositions.find(item => item.id === record.kind) || compositions[0];
  compositions.push({ ...template, id: record.kind, family: record.family, sourceModel: record.sourceModel,
    variant: record.variant, label: record.kind === 'ottoman' ? record.sourceModel : record.kind === 'armchair' ? 'Armchair' : record.kind.startsWith('freechair') ? `Sofa + freechair ${record.kind.endsWith('left') ? 'left' : 'right'}` : template.label,
    mode: record.kind === 'armchair' ? 'single' : template.mode,
    product: 'assets/product-reference-pending.svg', asset: '', hasReference: false });
}
compositions.forEach(item => {
  item.entries = catalog.filter(row => row.family === item.family && row.variant === item.variant);
  item.hasReference = item.hasReference !== false;
  if (item.sourceModel === 'Axis' && window.ESCAPADE_AXIS_GALLERIES?.[item.variant]) {
    item.hasReference = true;
    item.photoCard = true;
  }
  if (item.mode === 'single') {
    item.widths = [...new Set(item.entries.map(row => row.width / 10))].sort((a,b) => a-b);
    item.defaultWidth = item.widths.includes(200) ? 200 : item.widths[0];
    item.base = item.defaultWidth;
  } else if (item.mode === 'dual') {
    item.left = [...new Set(item.entries.map(row => row.width / 10))].sort((a,b) => a-b);
    item.right = [...new Set(item.entries.map(row => row.depth / 10))].sort((a,b) => a-b);
  }
});
const families = ['Arc', 'Axis', 'Contour', 'Frame', 'Ronda', 'Ottoman', 'Scatter cushion'];
const familyName = (selection = state) => compositions[selection.model].family;
const productName = (selection = state) => `${familyName(selection)} · ${compositions[selection.model].label}`;
function catalogRecord(selection = state) {
  const item = compositions[selection.model];
  return item.entries.find(row => row.key === priceKey(item, selection));
}
function familyOptions(select, selection, configurationSelect) {
  select.innerHTML = families.map(name => `<option>${name}</option>`).join('');
  select.value = familyName(selection);
  configurationSelect.innerHTML = compositions.map((item,index) => item.family === familyName(selection) ? `<option value="${index}">${item.label}</option>` : '').join('');
  configurationSelect.value = selection.model;
}
function selectFamily(selection, family) {
  selection.model = compositions.findIndex(item => item.family === family);
  const item = compositions[selection.model];
  selection.width = item.defaultWidth || item.left?.[0] || 0;
  selection.widthRight = item.right?.[0] || 0;
  selection.gallery = 0;
}
function catalogFabric(prefix, selection) {
  const fabric = fabrics[selection.fabric] || fabrics.Avela;
  const select = $(`#${prefix}Fabric`);
  select.innerHTML = Object.keys(fabrics).map(name => `<option>${name}</option>`).join('');
  select.value = selection.fabric;
  $(`#${prefix}Colours`).previousElementSibling.textContent = `${selection.fabric} colour`;
  $(`#${prefix}Colours`).innerHTML = fabric.colors.map(colour => `<button class="plan-catalog-swatch${colour === selection.colour ? ' active' : ''}" data-${prefix === 'roomCatalog' ? 'room' : 'plan'}-colour="${colour}" style="--swatch:${colourHex[colour]};--texture:url('${fabric.swatchTextures?.[colour] || fabric.texture}')" type="button" aria-label="${colour}" title="${colour}"></button>`).join('');
}
let workspaceData = {};
let saveWorkspaceTimer;
function persistWorkspace() {
  clearTimeout(saveWorkspaceTimer);
  saveWorkspaceTimer = setTimeout(() => {
    workspaceData.configuration = { ...state };
    ProjectStore.put('workspace', structuredClone(workspaceData)).catch(error => {
      console.error('Unable to save workspace', error);
      toast('Project could not be saved on this device. Keep this page open.');
    });
  }, 250);
}

const fabrics = {
  Avela: {
    category: "B",
    texture: "assets/fabric-avela.png",
    colors: ["Brown", "Cognac", "Forest", "Marine", "Naturel"],
    swatchTextures: {
      Brown: "assets/fabric-avela.png",
      Cognac: "assets/fabric-avela-cognac.png",
      Forest: "assets/fabric-avela-forest.png",
      Marine: "assets/fabric-avela-marine.png",
      Naturel: "assets/fabric-avela-naturel.png",
    },
  },
  Eloa: { category: "B", texture: "assets/fabric-eloa-brown.png", colors: ["Brown", "Cognac", "Fjord", "Naturel"],
    swatchTextures: { Brown: 'assets/fabric-eloa-brown.png', Cognac: 'assets/fabric-eloa-cognac.png', Fjord: 'assets/fabric-eloa-fjord.png', Naturel: 'assets/fabric-eloa-naturel.png' } },
  Lumo: { category: "B", texture: "assets/fabric-lumo.png", colors: ["Brown", "Forest", "Mahagony", "Naturel"] },
  Noa: { category: "B", texture: "assets/fabric-noa.png", colors: ["Brown", "Khaki", "Mahagony", "Naturel"] },
  Pluma: { category: "B", texture: "assets/fabric-pluma.png", colors: ["Canyon", "Fjord", "Grege", "Khaki", "Marine", "Naturel"] },
  Savio: { category: "B", texture: "assets/fabric-savio.png", colors: ["Canyon", "Grege", "Naturel", "Offwhite"] },
  Symphonie: { category: "B", texture: "assets/fabric-symphonie.png", colors: ["Cognac", "Forest", "Marine", "Naturel"] },
  Wesley: { category: "A", texture: "assets/fabric-wesley.png", colors: ["Anthracite", "Brown", "Chocolat", "Cognac", "Grege", "Grey", "Naturel", "Olive", "Sand", "Smoke"] },
  Wiona: { category: "A", texture: "assets/fabric-wiona.png", colors: ["Anthracite", "Carbon", "Cognac", "Forest", "Grege", "Marine", "Naturel", "Silver", "Smoke", "White"] },
};

const colourHex = {
  Anthracite: "#353432", Brown: "#49342a", Carbon: "#252625", Canyon: "#a9694d",
  Chocolat: "#3c241d", Cognac: "#a76b3f", Fjord: "#5f7d7d", Forest: "#405a45",
  Grege: "#a69888", Grey: "#8e8b86", Khaki: "#807b5b", Mahagony: "#714138",
  Marine: "#354b60", Naturel: "#c9baa3", Offwhite: "#e6e0d5", Olive: "#72724e",
  Sand: "#c8b18e", Silver: "#b1b2af", Smoke: "#756f68", White: "#eeeae2",
};

const avelaAssetFolders = {
  Brown: "brown",
  Cognac: "cognac",
  Forest: "forest",
  Marine: "marine",
  Naturel: "naturel",
};

const gallery = [
  { asset: "01_arc_sofa_main.png", fallback: "assets/arc-model-sofa.png", alt: "Configured Escapade Arc", tint: true },
  { asset: "02_arc_sofa_front.png", fallback: "assets/arc-front.png", alt: "Escapade Arc sofa, front view" },
  { asset: "03_arc_sofa_side.png", fallback: "assets/arc-side.png", alt: "Escapade Arc sofa, side view" },
  { asset: "04_arc_sofa_detail.png", fallback: "assets/arc-detail-1.png", alt: "Arc sofa upholstery detail" },
];

function hasRealAvelaAsset(selection = state) {
  const composition = compositions[selection.model];
  return composition.hasReference && composition.sourceModel === 'Arc' && selection.fabric === "Avela" && Boolean(avelaAssetFolders[selection.colour]);
}

function avelaAssetPath(filename, selection = state) {
  return `assets/arc-colors/${avelaAssetFolders[selection.colour]}/${filename}`;
}

function productImageFor(composition = compositions[state.model], selection = state) {
  const arcEloaPhotos = arcEloaGalleryForSelection(composition, selection);
  if (arcEloaPhotos.length) return arcEloaPhotos[0].src;
  const axisPhotos = axisGalleryForSelection(composition, selection);
  if (axisPhotos.length) return axisPhotos[0].src;
  return hasRealAvelaAsset(selection) ? avelaAssetPath(composition.asset, selection) : composition.product;
}

function arcEloaGalleryForSelection(composition, selection) {
  if (composition.sourceModel !== 'Arc' || selection.fabric !== 'Eloa') return [];
  const photos = window.ESCAPADE_ARC_ELOA_GALLERIES?.[composition.variant]?.[priceKey(composition, selection)]?.[selection.colour] || [];
  return photos.map(src => ({ src, alt: `Escapade Arc ${composition.label}, ${sizeLabel(composition, selection)}, Eloa ${selection.colour}`, detail: /_detail\d+\.jpg$/.test(src) }));
}

function axisGalleryForSelection(composition, selection) {
  if (composition.sourceModel !== 'Axis') return [];
  const fabric = selection.fabric === 'Eloa' ? 'Eloa' : 'Avela';
  const galleries = fabric === 'Eloa' ? window.ESCAPADE_AXIS_ELOA_GALLERIES : window.ESCAPADE_AXIS_GALLERIES;
  const colours = galleries?.[composition.variant]?.[priceKey(composition, selection)];
  // Fabric collections without product photographs retain the Avela Brown reference.
  const colour = selection.fabric === fabric && colours?.[selection.colour] ? selection.colour : 'Brown';
  return (colours?.[colour] || []).map(src => ({
    src, alt: `Escapade Axis ${composition.label}, ${sizeLabel(composition, selection)}, ${fabric} ${colour}`,
    detail: /_detail\d+\.jpg$/.test(src),
  }));
}

const variantGalleryPrefixes = {
  "chaise-left": "chaise-left",
  "chaise-right": "chaise-right",
  corner: "corner",
  "corner-left": "open-left",
  "corner-right": "open-right",
};

function configuredArcGallery(composition = compositions[state.model], selection = state) {
  const arcEloaPhotos = arcEloaGalleryForSelection(composition, selection);
  if (arcEloaPhotos.length) return arcEloaPhotos;
  const axisPhotos = axisGalleryForSelection(composition, selection);
  if (axisPhotos.length) return axisPhotos;
  if (!composition.hasReference) return [{ src: composition.product, alt: `${composition.family}: product photography coming soon` }];
  const colourFolder = avelaAssetFolders[selection.colour];
  const prefix = variantGalleryPrefixes[composition.id];
  if (selection.fabric !== "Avela" || !colourFolder || !prefix) {
    return [{ src: productImageFor(composition, selection), alt: `Escapade Arc ${composition.label}`, tint: false }];
  }
  const root = `assets/arc-galleries/${colourFolder}`;
  return [
    { src: `${root}/${prefix}-pers.png`, alt: `Escapade Arc ${composition.label}, perspective view` },
    { src: `${root}/${prefix}-front.png`, alt: `Escapade Arc ${composition.label}, front view` },
    { src: `${root}/${prefix}-side.png`, alt: `Escapade Arc ${composition.label}, side view` },
    { src: `${root}/detail1.png`, alt: `Avela ${selection.colour} upholstery detail`, detail: true },
    { src: `${root}/detail2.png`, alt: `Avela ${selection.colour} upholstery detail`, detail: true },
    { src: `${root}/detail3.png`, alt: `Avela ${selection.colour} upholstery detail`, detail: true },
  ];
}

function dimensionDrawingForSelection(selection = state) {
  const composition = compositions[Number(selection.model)];
  if (!composition.hasReference || !['Arc', 'Axis'].includes(composition.family)) return '';
  const model = composition.family.toLowerCase();
  const prefix = { sofa: 's', 'chaise-left': 'sll', 'chaise-right': 'slr', corner: 'c', 'corner-left': 'col', 'corner-right': 'cor' }[composition.id];
  const size = composition.mode === 'dual' ? `${selection.width}-${selection.widthRight}` : selection.width;
  return prefix ? `assets/${model}-dimensions/${model}_${prefix}_${size}.jpg` : '';
}

function availableGallery(selection = state) {
  const composition = compositions[selection.model];
  const base = selection.model === 0 && selection.fabric !== 'Eloa'
    ? gallery
    : configuredArcGallery(composition, selection);
  const drawing = dimensionDrawingForSelection(selection);
  return drawing ? [...base, { src: drawing, alt: `${composition.family} ${composition.label} · ${sizeLabel(composition, selection)} · technical dimensions`, technical: true }] : base;
}

const state = { model: 0, width: 200, widthRight: 255, fabric: "Avela", colour: "Brown", pocket: "None", embroidery: true, embroideryText: "escapade", gallery: 0 };
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function renderProductCopy(root = document, selection = state) {
  const name = familyName(selection);
  const text = template => template.replaceAll('{product}', name);
  $$('[data-product-copy]', root).forEach(node => {
    const value = text(node.dataset.productCopy);
    if (node.firstChild?.nodeType === 3) node.firstChild.textContent = value;
    else node.textContent = value;
    node.classList.toggle('long-product-name', name.length > 9);
  });
  for (const [attribute, property] of [['label', 'aria-label'], ['alt', 'alt'], ['placeholder', 'placeholder']]) {
    $$(`[data-product-${attribute}]`, root).forEach(node => node.setAttribute(property, text(node.getAttribute(`data-product-${attribute}`))));
  }
}

function historyProductName(item) {
  const model = item.selection?.model;
  return Number.isInteger(model) && compositions[model] ? familyName(item.selection) : item.items?.at(-1)?.family || 'Product';
}
function roomHistoryLabel(item) {
  if (item.action === 'lighting') return 'Room · lighting updated';
  const replacing = item.action === 'replace' || /replac/i.test(item.label || '');
  return `${historyProductName(item)} · ${replacing ? 'replaced in room' : 'added to room'}`;
}
function roomRenderFilename(item) {
  const product = historyProductName(item).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `escapade-${product}-${item.id}.webp`;
}

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("show"), 2200);
}

function renderSelects() {
  const model = $("#modelSelect");
  familyOptions($('#familySelect'), state, model);
  const composition = compositions[state.model];
  const widthRow = $("#widthRow");
  const secondWidthRow = $("#secondWidthRow");
  widthRow.hidden = composition.mode === "none";
  secondWidthRow.hidden = composition.mode !== "dual";
  if (composition.mode === "single") {
    if (!composition.widths.includes(state.width)) state.width = composition.defaultWidth;
    $("#widthLabel").textContent = "Width";
    $("#widthSelect").setAttribute("aria-label", "Width");
    $("#widthSelect").innerHTML = composition.widths.map(width => `<option value="${width}">${width} cm</option>`).join("");
    $("#widthSelect").value = String(state.width);
  } else if (composition.mode === "dual") {
    if (!composition.left.includes(state.width)) state.width = composition.left[0];
    const rightOptions = composition.entries.filter(row => row.width === state.width * 10).map(row => row.depth / 10);
    if (!rightOptions.includes(state.widthRight)) state.widthRight = rightOptions[0];
    $("#widthLabel").textContent = "Left side";
    $("#secondWidthLabel").textContent = "Right side";
    $("#widthSelect").setAttribute("aria-label", "Left side width");
    $("#widthSelect").innerHTML = composition.left.map(width => `<option value="${width}">${width} cm</option>`).join("");
    $("#secondWidthSelect").innerHTML = rightOptions.map(width => `<option value="${width}">${width} cm</option>`).join("");
    $("#widthSelect").value = String(state.width);
    $("#secondWidthSelect").value = String(state.widthRight);
  }
  const hasPocket = composition.mode !== "none";
  $("#pocketRow").hidden = !hasPocket;
  if (!hasPocket) state.pocket = "None";
  $("#pocketSelect").value = state.pocket;
  $("#pocketPersonalisation").hidden = !hasPocket || state.pocket === "None";
  $("#fabricSelect").innerHTML = Object.keys(fabrics).map(name => `<option value="${name}">${name}</option>`).join("");
  $("#fabricSelect").value = state.fabric;
}

function renderSwatches() {
  const fabric = fabrics[state.fabric];
  if (!fabric.colors.includes(state.colour)) state.colour = fabric.colors[0];
  $("#swatches").innerHTML = fabric.colors.map(colour => {
    const swatchTexture = fabric.swatchTextures?.[colour] || fabric.texture;
    const swatchBlend = fabric.swatchTextures?.[colour] ? "normal" : "color";
    return `<button class="swatch${colour === state.colour ? " active" : ""}" style="--swatch:${colourHex[colour]};--texture:url('${swatchTexture}');--swatch-blend:${swatchBlend}" data-colour="${colour}" type="button" aria-label="${colour}" title="${colour}"></button>`;
  }).join("");
  $("#colorName").textContent = state.colour;
  $("#priceCategory").textContent = fabric.category;
}

function renderGallery() {
  const items = availableGallery();
  if (state.gallery >= items.length) state.gallery = 0;
  const item = items[state.gallery];
  const composition = compositions[state.model];
  const image = $("#productImage");
  const realAsset = hasRealAvelaAsset();
  const imageSource = item.src || (state.model === 0
    ? realAsset ? avelaAssetPath(item.asset) : item.fallback
    : productImageFor(composition));
  image.src = imageSource;
  image.alt = item.alt || `Escapade ${productName()}`;
  image.classList.toggle("scene", Boolean(item.scene));
  image.classList.toggle("technical", Boolean(item.technical));
  image.style.setProperty("--product-scale", item.technical || item.detail ? 1 : state.gallery === 0 || state.model !== 0 ? productScale(composition) : 1);
  const tint = $("#productTint");
  tint.style.display = item.tint && !item.technical && !composition.photoCard && !realAsset ? "block" : "none";
  tint.style.setProperty("--product-scale", productScale(composition));
  tint.style.webkitMask = `url('${imageSource}') center / contain no-repeat`;
  tint.style.mask = `url('${imageSource}') center / contain no-repeat`;
  const galleryArrows = $("#galleryArrows");
  galleryArrows.hidden = items.length < 2;
  galleryArrows.style.display = items.length < 2 ? "none" : "flex";
}

function productScale(composition = compositions[state.model]) {
  if (!composition.hasReference || composition.sourceModel === 'Axis' || composition.sourceModel === 'Arc' && state.fabric === 'Eloa') return 1;
  if (composition.mode === "single") return Math.max(.88, Math.min(1.18, state.width / composition.base));
  if (composition.mode === "dual") return Math.max(.9, Math.min(1.16, (state.width + state.widthRight) / composition.base));
  return 1;
}

function sizeLabel(composition = compositions[state.model], selection = state) {
  if (composition.mode === "single") return `${selection.width} cm`;
  if (composition.mode === "dual") return `${selection.width} cm left · ${selection.widthRight} cm right`;
  return "One size";
}

function priceKey(composition = compositions[state.model], selection = state) {
  if (composition.mode === "single") return String(selection.width);
  if (composition.mode === "dual") return `${selection.width}/${selection.widthRight}`;
  return "one";
}

function priceForSelection(selection = state) {
  const composition = compositions[selection.model];
  const fabric = fabrics[selection.fabric] || fabrics.Avela;
  return catalogRecord(selection)?.prices[fabric.category] ?? null;
}

function currentPrice() {
  return priceForSelection(state);
}

function formatPrice(value, cents = false) {
  if (value === null) return "Price unavailable";
  return new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  }).format(value);
}

function renderPrice() {
  const composition = compositions[state.model];
  const category = fabrics[state.fabric].category;
  const price = currentPrice();
  $("#configurationPrice").textContent = formatPrice(price);
  $("#priceBreakdown").innerHTML = [
    ["Configuration", `${productName()} · ${sizeLabel(composition)}`],
    ["Upholstery", `${state.fabric} ${state.colour} · Fabric ${category}`],
    ["Side pocket", state.pocket === "None" ? "None" : `${state.pocket} armrest · included`],
    ["Total", formatPrice(price, true)],
  ].map(([label, value]) => `<div class="price-breakdown-row"><span>${label}</span><span>${value}</span></div>`).join("");
}

function updateConfiguration() {
  const model = compositions[state.model];
  const productImage = productImageFor(model);
  const label = `${state.fabric} ${state.colour}`;
  const size = sizeLabel(model);
  const family = familyName();
  $('.hero .eyebrow').textContent = `The ${family} collection`;
  $('.hero h1').textContent = `Your ${family}. Your space.`;
  $('.hero h1').classList.toggle('long-product-name', family.length > 9);
  document.title = `Your ${family}. Your space. — Escapade`;
  $('.mode-tabs').setAttribute('aria-label', `${family} tools`);
  $('#configurationRoomHint').textContent = `See how your chosen ${family} will look at home in the “In my room” tab.`;
  renderProductCopy();
  $("#productChip").textContent = productName();
  $$('[data-detail="designer"], [data-detail="quality"]').forEach(button => { button.hidden = !['Arc', 'Axis'].includes(model.family); });
  $('#changeRoomConfiguration strong').textContent = familyName();
  $("#selectionChip").textContent = `${label} · ${size}`;
  $("#roomProductSummary").textContent = `${model.label} · ${size}`;
  $("#roomFabricSummary").textContent = label;
  $("#roomProductImage").src = productImage;
  $("#placedSofa").src = productImage;
  $("#placedSofa").style.transform = `translate(-50%,-50%) scaleX(${productScale(model)})`;
  const tint = $("#productTint");
  tint.style.backgroundImage = `url('${fabrics[state.fabric].texture}')`;
  tint.style.backgroundColor = colourHex[state.colour];
  tint.style.backgroundBlendMode = "color";
  const selectedHex = colourHex[state.colour].slice(1);
  const rgb = [0, 2, 4].map(index => parseInt(selectedHex.slice(index, index + 2), 16));
  const luminance = (rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722) / 255;
  tint.style.mixBlendMode = "normal";
  tint.style.filter = `brightness(${(.65 + luminance * 1.05).toFixed(2)}) saturate(1.05)`;
  tint.style.opacity = hasRealAvelaAsset() || state.fabric === "Avela" && state.colour === "Brown" ? "0" : ".48";
  const showEmbroidery = model.mode !== "none" && state.pocket !== "None" && state.embroidery && state.embroideryText.trim();
  const pocketBadge = $("#pocketBadge");
  pocketBadge.hidden = !showEmbroidery;
  $("#pocketBadgeText").textContent = state.embroideryText.trim();
  $("#pocketSideIndicator").textContent = state.pocket === "Right" ? "R" : "L";
  pocketBadge.classList.toggle("right", state.pocket === "Right");
  window.__refreshPlanArc?.();
  renderGallery();
  renderPrice();
  persistWorkspace();
}

function setMode(mode) {
  if (mode !== 'calia3d') { workspaceData.mode = mode; persistWorkspace(); }
  const names = { configuration: "configurationPanel", room: "roomPanel", interior: "interiorPanel" };
  if (document.querySelector("#calia3dPanel")) names.calia3d = "calia3dPanel";
  document.body.classList.toggle("calia-test-active", mode === "calia3d");
  $$('[data-mode]').forEach(button => {
    const active = button.dataset.mode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  Object.entries(names).forEach(([name, id]) => {
    const panel = $(`#${id}`);
    panel.hidden = name !== mode;
    panel.classList.toggle("active", name === mode);
  });
  window.scrollTo({ top: $(".mode-tabs").offsetTop - 18, behavior: "smooth" });
}

function setupConfigurator() {
  renderSelects();
  renderSwatches();
  renderGallery();
  updateConfiguration();

  $$('[data-mode]').forEach(button => button.addEventListener("click", () => setMode(button.dataset.mode)));
  $('#familySelect').addEventListener('change', event => { selectFamily(state, event.target.value); renderSelects(); renderSwatches(); updateConfiguration(); });
  $("#modelSelect").addEventListener("change", event => {
    state.model = Number(event.target.value);
    const composition = compositions[state.model];
    state.width = composition.mode === "single" ? composition.defaultWidth : composition.mode === "dual" ? composition.left[0] : 0;
    state.widthRight = composition.mode === "dual" ? composition.right[0] : 0;
    state.gallery = 0;
    renderSelects(); updateConfiguration();
  });
  $("#widthSelect").addEventListener("change", event => { state.width = Number(event.target.value); renderSelects(); updateConfiguration(); });
  $("#secondWidthSelect").addEventListener("change", event => { state.widthRight = Number(event.target.value); updateConfiguration(); });
  $("#fabricSelect").addEventListener("change", event => { state.fabric = event.target.value; renderSwatches(); updateConfiguration(); });
  $("#swatches").addEventListener("click", event => {
    const button = event.target.closest("[data-colour]");
    if (!button) return;
    state.colour = button.dataset.colour;
    renderSwatches();
    updateConfiguration();
  });
  $("#pocketSelect").addEventListener("change", event => {
    state.pocket = event.target.value;
    $("#pocketPersonalisation").hidden = state.pocket === "None";
    updateConfiguration();
  });
  $("#embroideryEnabled").addEventListener("change", event => {
    state.embroidery = event.target.checked;
    $("#embroideryField").classList.toggle("disabled", !state.embroidery);
    updateConfiguration();
  });
  $("#embroideryText").addEventListener("input", event => {
    state.embroideryText = event.target.value;
    $("#embroideryCount").textContent = `${state.embroideryText.length}/25`;
    updateConfiguration();
  });
  $("#galleryPrev").addEventListener("click", () => { const items = availableGallery(); state.gallery = (state.gallery - 1 + items.length) % items.length; renderGallery(); });
  $("#galleryNext").addEventListener("click", () => { const items = availableGallery(); state.gallery = (state.gallery + 1) % items.length; renderGallery(); });
  $("#expandProduct").addEventListener("click", () => {
    const visual = $("#productVisual");
    const zoomed = visual.classList.toggle("zoomed");
    $("#expandProduct").setAttribute("aria-label", zoomed ? "Restore product size" : "Enlarge product");
  });
  $("#priceDetailsToggle").addEventListener("click", event => {
    const expanded = event.currentTarget.getAttribute("aria-expanded") === "true";
    event.currentTarget.setAttribute("aria-expanded", String(!expanded));
    $("#priceBreakdown").hidden = expanded;
  });
}

function dimensionsDetailMarkup() {
  const selection = copyArcSelection();
  const composition = compositions[selection.model];
  const dimensions = arcDimensionsForSelection(selection);
  const drawing = dimensionDrawingForSelection(selection);
  const image = drawing || productImageFor(composition);
  if (composition.family !== 'Arc') return `<span class="eyebrow">Technical information</span><h2>Dimensions</h2>${drawing ? `<img src="${drawing}" alt="${productName(selection)} · ${sizeLabel(composition, selection)} · technical dimensions">` : ''}<div class="spec-list"><div><small>Model</small><strong>${productName(selection)}</strong></div><div><small>Plan size</small><strong>${dimensions.width / 10} × ${dimensions.depth / 10} cm</strong></div>${dimensions.height ? `<div><small>Height</small><strong>${dimensions.height / 10} cm</strong></div>` : ''}</div><p>Dimensions for the current configuration, from the Escapade CEE price list.</p>`;
  const dimensionSizeLabel = composition.mode === "dual"
    ? `${selection.width} cm left × ${selection.widthRight} cm right`
    : `${dimensions.width / 10} × ${dimensions.depth / 10} cm`;
  return `<span class="eyebrow">Technical information</span><h2>Dimensions &amp; weight</h2><img src="${image}" alt="${composition.label} ${dimensionSizeLabel} dimensions"><div class="spec-list"><div><small>Configuration</small><strong>${composition.label}</strong></div><div><small>Plan size</small><strong>${dimensionSizeLabel}</strong></div><div><small>Height</small><strong>72.5–77.5 cm</strong></div><div><small>Seat height</small><strong>39.5–44.5 cm</strong></div></div><p>This drawing belongs to the exact Arc configuration and size currently selected.</p>`;
}

const details = {
  dimensions: dimensionsDetailMarkup,
  quality: `<span class="eyebrow">Made to last</span><h2>Quality &amp; warranty</h2><img src="assets/arc-detail-2.png" alt="Arc craftsmanship detail"><p>A solid beech and engineered-wood frame carries steel wave springs and resilient 40 kg/m³ cold foam. The construction balances soft comfort with lasting support.</p><ul><li>Adjustable seat depth, height and firmness</li><li>Selected compositions convert into a guest bed</li><li>Replaceable upholstery components</li><li>Manufacturer warranty and responsible material selection</li></ul>`,
  designer: `<span class="eyebrow">The mind behind Arc</span><h2>Jean-Marc Jacquemin</h2><img src="assets/designer.jpg" alt="Designer Jean-Marc Jacquemin"><p>Belgian designer Jean-Marc Jacquemin shaped Arc around a simple idea: generous comfort should still feel visually calm. Deep volumes, subtle stitching and configurable support let the sofa adapt to the person using it.</p>`,
};

const modelDetails = window.ESCAPADE_MODEL_DETAILS || {};

function setupDrawers() {
  const drawer = $("#detailDrawer");
  $$('[data-detail]').forEach(button => button.addEventListener("click", () => {
    const detail = modelDetails[familyName()]?.[button.dataset.detail] || details[button.dataset.detail];
    $("#drawerContent").innerHTML = typeof detail === "function" ? detail() : detail;
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
  }));
  $$('[data-close-drawer]').forEach(button => button.addEventListener("click", () => {
    drawer.classList.remove("open"); drawer.setAttribute("aria-hidden", "true");
  }));
  $$('[data-close-projects]').forEach(button => button.addEventListener("click", closeProjects));
  $("#projectsButton").addEventListener("click", openProjects);
  $("#loginButton").addEventListener("click", () => toast("Personal account sign-in will be available soon"));
}

function readProjects() {
  try { return JSON.parse(localStorage.getItem("escapadeArcProjects") || "[]"); }
  catch { return []; }
}

function openProjects() {
  const projects = readProjects();
  $("#projectsList").innerHTML = projects.length ? projects.map(project =>
    `<article class="project-card"><span>${project.date}</span><strong>${project.family || 'Arc'} · ${project.model} · ${project.size || `${project.width} cm`}</strong><small>${project.fabric} ${project.colour} · Pocket: ${project.pocket}${project.embroidery ? ` · “${project.embroidery}”` : ""}${project.price ? ` · ${formatPrice(project.price)}` : ""}</small></article>`
  ).join("") : `<div class="empty-projects">No saved projects yet.<br>Configure your product and save it here.</div>`;
  $("#projectsDrawer").classList.add("open");
  $("#projectsDrawer").setAttribute("aria-hidden", "false");
}

function closeProjects() {
  $("#projectsDrawer").classList.remove("open");
  $("#projectsDrawer").setAttribute("aria-hidden", "true");
}

function proposalImageSource(source) {
  if (!String(source || "").startsWith("data:")) return source;
  const match = source.match(/^data:([^;,]+);base64,(.+)$/s);
  if (!match) return source;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return URL.createObjectURL(new Blob([bytes], { type: match[1] }));
}

function createProposalSnapshot(configurationImage = "", selectionOverride = null) {
  const created = new Date();
  const selection = { ...state, ...(selectionOverride || {}) };
  if (!compositions[selection.model]) selection.model = state.model;
  if (!fabrics[selection.fabric]) selection.fabric = "Avela";
  const composition = compositions[selection.model];
  const dimensions = arcDimensionsForSelection(selection);
  const images = availableGallery(selection).filter(item => !item.technical).map(item => {
    if (item.src) return item.src;
    if (selection.model === 0 && hasRealAvelaAsset(selection) && item.asset) return avelaAssetPath(item.asset, selection);
    return item.fallback || productImageFor(composition, selection);
  }).filter(Boolean);
  const proposalId = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return {
    id: proposalId,
    createdAt: created.toISOString(),
    date: created.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
    modelId: composition.id,
    family: composition.family,
    sourceModel: composition.sourceModel,
    selection: copyArcSelection(selection),
    hasReference: composition.hasReference,
    model: composition.label,
    mode: composition.mode,
    width: selection.width,
    widthRight: selection.widthRight,
    size: sizeLabel(composition, selection),
    dimensions,
    fabric: selection.fabric,
    colour: selection.colour,
    priceCategory: fabrics[selection.fabric].category,
    fabricColours: fabrics[selection.fabric].colors,
    fabricTexture: fabrics[selection.fabric].swatchTextures?.[selection.colour] || fabrics[selection.fabric].texture,
    colourHex: colourHex[selection.colour],
    pocket: selection.pocket || "None",
    embroidery: selection.pocket !== "None" && selection.embroidery ? String(selection.embroideryText || "").trim() : "",
    price: priceForSelection(selection),
    currency: "EUR",
    primaryImage: images[0] || productImageFor(composition, selection),
    configurationImage,
    images,
    dimensionDrawing: dimensionDrawingForSelection(selection),
  };
}

async function openCommercialProposal({ configurationImage = "", saveToProjects = false, selection = null, items = null } = {}) {
  // Reserve the new tab while the click still has direct user activation.
  // Otherwise browsers can classify the proposal as a blocked popup.
  const proposalWindow = window.open("about:blank", "_blank");
  try {
    const proposal = createProposalSnapshot(configurationImage, selection);
    proposal.items = structuredClone(items?.length ? items : [{ ...createProposalSnapshot('', selection), quantity: 1 }]);
    if (items?.length) {
      const lead = items.find(item => item.selection && JSON.stringify(copyArcSelection(item.selection)) === JSON.stringify(proposal.selection)) || items[0];
      const identity = { id: proposal.id, createdAt: proposal.createdAt, date: proposal.date, configurationImage, items: proposal.items };
      Object.assign(proposal, lead, identity);
    }
    proposal.total = proposal.items.every(item => Number.isFinite(item.price))
      ? proposal.items.reduce((sum,item) => sum + Math.round(item.price * 100) * (item.quantity || 1), 0) / 100 : null;
    await ProjectStore.put(`proposal:${proposal.id}`, proposal);
    await ProjectStore.put('latestProposal', proposal);
    if (saveToProjects) {
      const projects = readProjects();
      projects.unshift({ ...proposal, images: [], configurationImage: '', items: undefined, date: new Date(proposal.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) });
      localStorage.setItem("escapadeArcProjects", JSON.stringify(projects));
    }
    const proposalUrl = `proposal.html?id=${encodeURIComponent(proposal.id)}`;
    if (proposalWindow) {
      proposalWindow.opener = null;
      proposalWindow.location.replace(proposalUrl);
    } else {
      window.location.assign(proposalUrl);
    }
    return proposal;
  } catch (error) {
    proposalWindow?.close();
    console.error("Unable to open commercial proposal", error);
    toast("Unable to open the proposal. Please try again.");
    return null;
  }
}

function setupSaving() {
  $("#saveConfiguration").addEventListener("click", () => {
    openCommercialProposal({ saveToProjects: true });
    toast("Configuration saved to My projects");
  });
  $("#shareButton").addEventListener("click", async () => {
    const data = { title: `My Escapade ${familyName()}`, text: `${productName()}, ${sizeLabel()}, ${state.fabric} ${state.colour}`, url: location.href };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(`${data.text} — ${data.url}`); toast("Link copied"); }
    } catch (error) { if (error.name !== "AbortError") toast("Ready to share"); }
  });
}

function filePreview(input, image, label) {
  const file = input.files?.[0];
  if (!file) return Promise.resolve("");
  label.textContent = file.name;
  if (!image) return Promise.resolve("");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = event => {
      const source = String(event.target.result || "");
      resolve(source);
    };
    reader.onerror = () => reject(new Error("Unable to read the selected room photo."));
    reader.readAsDataURL(file);
  });
}

async function imageSourceAsDataUrl(source) {
  if (source.startsWith("data:")) return source;
  const response = await fetch(source);
  if (!response.ok) throw new Error("Unable to read an image used for the render.");
  return blobAsDataUrl(await response.blob());
}

function blobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Unable to prepare the image."));
    reader.readAsDataURL(blob);
  });
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Unable to load the room photo."));
    image.src = source;
  });
}

async function createPointMarkerImage(source, point) {
  const image = await loadImage(source);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const x = canvas.width * point.x / 100;
  const y = canvas.height * point.y / 100;
  const radius = Math.max(18, Math.min(canvas.width, canvas.height) * .027);
  const line = Math.max(4, radius * .16);
  context.save();
  context.lineCap = "round";
  context.strokeStyle = "rgba(255,255,255,.96)";
  context.lineWidth = line * 2.5;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.moveTo(x - radius * 1.55, y);
  context.lineTo(x + radius * 1.55, y);
  context.moveTo(x, y - radius * 1.55);
  context.lineTo(x, y + radius * 1.55);
  context.stroke();
  context.strokeStyle = "#4b5e43";
  context.lineWidth = line;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.moveTo(x - radius * 1.55, y);
  context.lineTo(x + radius * 1.55, y);
  context.moveTo(x, y - radius * 1.55);
  context.lineTo(x, y + radius * 1.55);
  context.stroke();
  context.restore();
  return canvas.toDataURL("image/png");
}

function outputSizeForImage(image) {
  const ratio = image.naturalWidth / image.naturalHeight;
  if (ratio > 1.12) return "1536x1024";
  if (ratio < .89) return "1024x1536";
  return "1024x1024";
}

function defaultRoomOrderTarget(items, family) {
  // This is only the editable order selection; the marker determines what the
  // image model replaces. Prefer the selected product family, then the last item.
  const matching = items.findLastIndex(item => item.family === family);
  return String(matching >= 0 ? matching : items.length - 1);
}

function roomOrderAfterEdit(items, configuredItem, action, target) {
  const result = structuredClone(items);
  if (action === 'replace' && result.length) {
    const resolved = target === 'existing' || /^\d+$/.test(String(target)) && Number(target) < result.length
      ? target : defaultRoomOrderTarget(result, configuredItem.family);
    if (resolved !== 'existing') {
      result[Number(resolved)] = structuredClone(configuredItem);
      return result;
    }
  }
  result.push(structuredClone(configuredItem));
  return result;
}

function canRenderRoom({ busy, imageReady, hasFurnitureEdit, lightingChanged, isDemoRoom, itemCount }) {
  return !busy && imageReady && (hasFurnitureEdit || lightingChanged && (!isDemoRoom || itemCount > 0));
}

function setupRoomTool() {
  const canvas = $("#roomCanvas");
  const sofa = $("#placedSofa");
  const point = $("#placementPoint");
  const background = $("#roomBackground");
  const generateButton = $("#generateRoom");
  const workspace = $("#roomWorkspace");
  const emptyState = $("#roomEmptyState");
  const promptInput = $("#roomPrompt");
  const demoRoomSource = 'assets/room-demo-scene-1.jpg';
  const startHint = $('#roomStartHint');
  let isDemoRoom = !workspaceData.room?.source || /assets\/(ai-empty-room\.png|room-demo-scene-1\.jpg)$/.test(workspaceData.room.source);
  const history = workspaceData.room?.history || [];
  let lighting = { cctK: 3500, timeOfDay: 'day', ...(workspaceData.room?.lighting || {}) };
  let appliedLighting = { ...(workspaceData.room?.appliedLighting || lighting) };
  let roomRenderBusy = false;
  const temperatureInput = $('#roomLightTemperature');
  const renderLightingControls = () => {
    temperatureInput.value = lighting.cctK;
    temperatureInput.setAttribute('aria-valuetext', `${lighting.cctK} Kelvin`);
    $('#roomLightTemperatureValue').value = `${lighting.cctK} K`;
    $$('[data-room-time]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.roomTime === lighting.timeOfDay)));
  };
  let roomItems = workspaceData.room?.items || [];
  const saveRoom = () => {
    workspaceData.room = { history, items: roomItems, source: background.getAttribute('src') || '', brief: promptInput.value, lighting: { ...lighting }, appliedLighting: { ...appliedLighting }, uploadLabel: $('#roomUploadLabel').textContent };
    persistWorkspace();
  };
  let roomAction = null;
  let placement = null;
  let roomCatalogSelection = null;
  let roomSessionVersion = 0;
  const updateRoomRenderAvailability = () => {
    generateButton.disabled = !canRenderRoom({
      busy: roomRenderBusy, imageReady: !background.hidden && background.complete && background.naturalWidth > 0,
      hasFurnitureEdit: Boolean(placement && roomAction),
      lightingChanged: lighting.cctK !== appliedLighting.cctK || lighting.timeOfDay !== appliedLighting.timeOfDay,
      isDemoRoom, itemCount: roomItems.length,
    });
  };
  const lightingChanged = () => {
    renderLightingControls(); updateRoomRenderAvailability(); saveRoom();
    if (!roomAction && !roomRenderBusy) {
      $('#roomPointStatus').textContent = isDemoRoom && !roomItems.length
        ? 'Add your product to the demo room before rendering its lighting.'
        : generateButton.disabled ? 'Click the image to add or replace a product, or change the lighting.'
        : 'Lighting updated. Click Create Render to apply it to this room.';
    }
  };
  background.addEventListener('load', updateRoomRenderAvailability);
  temperatureInput.addEventListener('input', () => { lighting.cctK = Number(temperatureInput.value); lightingChanged(); });
  $$('[data-room-time]').forEach(button => button.addEventListener('click', () => { lighting.timeOfDay = button.dataset.roomTime; lightingChanged(); }));
  renderLightingControls();

  const normaliseRoomCatalogSelection = selection => {
    const composition = compositions[selection.model];
    if (composition.mode === "single" && !composition.widths.includes(selection.width)) selection.width = composition.defaultWidth;
    if (composition.mode === "dual") {
      if (!composition.left.includes(selection.width)) selection.width = composition.left[0];
      if (!composition.right.includes(selection.widthRight)) selection.widthRight = composition.right[0];
    }
    if (!fabrics[selection.fabric].colors.includes(selection.colour)) selection.colour = fabrics[selection.fabric].colors[0];
    return selection;
  };
  const renderRoomCatalog = () => {
    const selection = normaliseRoomCatalogSelection(roomCatalogSelection);
    const composition = compositions[selection.model];
    renderProductCopy($('#roomCatalog'), selection);
    const modelSelect = $("#roomCatalogModel"), widthSelect = $("#roomCatalogWidth"), rightSelect = $("#roomCatalogSecondWidth"), rightRow = $("#roomCatalogSecondWidthRow");
    familyOptions($('#roomCatalogFamily'), selection, modelSelect);
    widthSelect.closest("label").hidden = composition.mode === "none";
    rightRow.hidden = composition.mode !== "dual";
    if (composition.mode === "single") widthSelect.innerHTML = composition.widths.map(width => `<option value="${width}">${width} cm</option>`).join("");
    if (composition.mode === "dual") {
      widthSelect.innerHTML = composition.left.map(width => `<option value="${width}">${width} cm left</option>`).join("");
      rightSelect.innerHTML = composition.right.map(width => `<option value="${width}">${width} cm right</option>`).join("");
      rightSelect.value = String(selection.widthRight);
    }
    widthSelect.value = String(selection.width);
    $("#roomCatalogColours").innerHTML = fabrics.Avela.colors.map(colour => `<button class="plan-catalog-swatch${colour === selection.colour ? " active" : ""}" data-room-colour="${colour}" style="--swatch:${colourHex[colour]};--texture:url('${fabrics.Avela.swatchTextures[colour]}')" type="button" aria-label="${colour}" title="${colour}"></button>`).join("");
    const dimensions = arcDimensionsForSelection(selection);
    $("#roomCatalogDimensions").textContent = `${dimensions.width} × ${dimensions.depth} mm`;
    $("#roomCatalogLabel").textContent = `${productName(selection)} · ${selection.colour}`;
    $("#roomCatalogImage").src = arcImageForSelection(selection);
    catalogFabric('roomCatalog', selection);
  };
  const closeRoomCatalog = () => {
    const catalog = $("#roomCatalog");
    catalog.hidden = true; catalog.setAttribute("aria-hidden", "true");
  };
  const openRoomCatalog = () => {
    roomCatalogSelection = normaliseRoomCatalogSelection(copyArcSelection(state));
    renderRoomCatalog();
    const catalog = $("#roomCatalog");
    catalog.hidden = false; catalog.setAttribute("aria-hidden", "false");
  };
  const renderHistory = () => {
    $("#renderHistoryCount").textContent = `${history.length} render${history.length === 1 ? "" : "s"}`;
    $("#renderHistoryEmpty").hidden = history.length > 0;
    $("#renderHistoryList").innerHTML = history.map(item => `
      <article class="render-history-card">
        <button class="render-history-thumb" data-render-open="${item.id}" type="button" aria-label="Open ${roomHistoryLabel(item)} full screen">
          <img src="${item.source}" alt="${roomHistoryLabel(item)}">
        </button>
        <div class="render-history-card-foot">
          <time datetime="${item.iso || ""}">${item.createdAt || item.time}</time>
          <span class="render-history-actions"><button data-render-edit="${item.id}" type="button">Edit</button><a href="${item.source}" download="${roomRenderFilename(item)}">Download</a><button data-render-order="${item.id}" type="button">To Order</button></span>
        </div>
      </article>
    `).join("");
  };
  const openHistoryRender = id => {
    const item = history.find(render => render.id === id);
    if (!item) return;
    $("#renderLightboxImage").src = item.source;
    $("#renderLightboxTitle").textContent = roomHistoryLabel(item);
    $("#renderLightboxImage").alt = roomHistoryLabel(item);
    $("#renderLightboxDownload").href = item.source;
    $("#renderLightboxDownload").download = roomRenderFilename(item);
    const lightbox = $("#renderLightbox");
    lightbox.hidden = false;
    lightbox.setAttribute("aria-hidden", "false");
  };
  const closeHistoryRender = () => {
    const lightbox = $("#renderLightbox");
    lightbox.hidden = true;
    lightbox.setAttribute("aria-hidden", "true");
  };
  const addHistoryRender = (source, action, selection, items, renderLighting) => {
    const created = new Date();
    history.unshift({
      id: crypto.randomUUID().slice(0, 8),
      source,
      selection,
      action,
      items,
      lighting: renderLighting,
      label: action === 'lighting' ? 'Room · lighting updated' : `${familyName(selection)} · ${action === 'replace' ? 'replaced in room' : 'added to room'}`,
      iso: created.toISOString(),
      createdAt: created.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }),
    });
    renderHistory();
    saveRoom();
  };
  const pointDescription = current => `The marker centre is at ${Math.round(current.x)}% from the left and ${Math.round(current.y)}% from the top.`;
  const roomDesignPrompt = (action, current) => action === "replace" ? [
    "Use image 1 as the clean finished interior to preserve.",
    "Image 2 is the same interior with a temporary crosshair marker. Identify the complete semantic object containing the marker centre; the marker must not appear in the result.",
    "Replace only that selected object: sofa under the marker.",
    "Image 3 is the exact furniture reference to place instead of the selected object.",
    "Reproduce the furniture from image 3 faithfully: preserve its exact number of modules, silhouette, proportions, upholstery, seams, legs, colour, and distinctive details.",
    pointDescription(current),
    "Do not add a second item. The reference furniture must occupy the position of the selected existing object only, with believable scale, perspective, contact shadows, and lighting.",
    "Preserve all other furniture, décor, architecture, lighting, materials and composition as closely as possible.",
    "Keep the original image dimensions and camera framing exactly unchanged. No people, no text, no logos, no watermark."
  ].join("\n") : [
    "Use image 1 as the clean completed interior to preserve.",
    "Image 2 is the same interior with a temporary crosshair marker. The marker centre is the insertion location and must not appear in the result.",
    "Use image 3 as the exact furniture reference. Add that specific furniture item naturally at the marked location.",
    pointDescription(current),
    "Match perspective, scale, lighting, material realism and contact shadows. Preserve the rest of the room as closely as possible.",
    "No people, no text, no logos, no watermark."
  ].join("\n");
  const clearPlacement = () => {
    placement = null;
    roomAction = null;
    point.hidden = true;
    sofa.hidden = true;
    updateRoomRenderAvailability();
    startHint.hidden = !isDemoRoom;
    $('#roomOrderTargetRow').hidden = true;
    $('#roomOrderTarget').value = '';
    $$('[data-point-action]').forEach(button => button.classList.remove("active"));
    $("#roomResultLabel").classList.remove("show");
    $("#roomPointStatus").textContent = workspace.hidden
      ? "Upload a room photo to begin."
      : "Click the room image, then choose Add or Replace beside the point.";
    $("#roomWorkspaceTitle").textContent = "Click the image to place a point";
    $("#roomCanvasInstruction").textContent = "Set a point, then choose Add or Replace";
  };
  const renderRoomAction = action => {
    roomAction = action;
    $$('[data-point-action]').forEach(button => button.classList.toggle("active", button.dataset.pointAction === action));
    const replacing = action === "replace";
    const targetSelect = $('#roomOrderTarget');
    const previousTarget = targetSelect.value;
    $('#roomOrderTargetRow').hidden = !replacing || roomItems.length < 2;
    targetSelect.replaceChildren();
    for (const [value,label] of [['existing','Existing room furniture (not in this order)'],...roomItems.map((item,index) => [String(index),`${item.family || 'Arc'} · ${item.model} · ${item.size} · ${item.colour || ''}`])]) {
      const option=document.createElement('option'); option.value=value; option.textContent=label; targetSelect.append(option);
    }
    targetSelect.value = previousTarget && [...targetSelect.options].some(option => option.value === previousTarget)
      ? previousTarget : defaultRoomOrderTarget(roomItems, familyName(state));
    $("#roomWorkspaceTitle").textContent = replacing ? "Replace · point selected" : "Add · point selected";
    $("#roomCanvasInstruction").textContent = replacing ? "The item at the point will be replaced with your product" : "Your product will be added at the selected point";
    $("#roomProcessingTitle").textContent = replacing ? "Replacing the selected item…" : "Placing your product…";
    $("#roomPointStatus").textContent = replacing ? "Replace selected. The object under the point will be replaced with your product." : "Add selected. Your product will be placed at this point.";
    updateRoomRenderAvailability();
  };
  const place = (clientX, clientY) => {
    const box = canvas.getBoundingClientRect();
    const x = Math.max(15, Math.min(85, (clientX - box.left) / box.width * 100));
    const y = Math.max(20, Math.min(88, (clientY - box.top) / box.height * 100));
    placement = { x, y };
    $('#roomOrderTarget').value = '';
    startHint.hidden = true;
    roomAction = null;
    sofa.style.left = `${x}%`; sofa.style.top = `${y}%`;
    point.style.left = `${x}%`; point.style.top = `${y}%`;
    point.hidden = false;
    sofa.hidden = true;
    updateRoomRenderAvailability();
    $$('[data-point-action]').forEach(button => button.classList.remove("active"));
    $("#roomResultLabel").classList.remove("show");
    $("#roomPointStatus").textContent = "Point selected. Choose Add or Replace beside it.";
    $("#roomWorkspaceTitle").textContent = "Choose an action beside the point";
    $("#roomCanvasInstruction").textContent = "Add places your product here · Replace swaps the object underneath";
  };
  canvas.addEventListener("pointerdown", event => {
    if (event.target.closest(".placement-point-menu, #roomProcessing, #roomStartHint")) return;
    place(event.clientX, event.clientY);
  });
  startHint.addEventListener('click', () => {
    const box = startHint.getBoundingClientRect();
    place(box.left + box.width / 2, box.top + box.height / 2);
    renderRoomAction('add');
  });
  $('#useDemoRoom').addEventListener('click', () => {
    roomSessionVersion += 1;
    roomRenderBusy = false; appliedLighting = { ...lighting };
    isDemoRoom = true; roomItems = [];
    background.src = demoRoomSource; background.hidden = false;
    emptyState.hidden = true; workspace.hidden = false;
    $('#roomProcessing').classList.remove('show');
    $('#roomUploadLabel').textContent = 'Upload your own room';
    clearPlacement();
    $('#roomPointStatus').textContent = 'Demo room. Click the image to place your product, or upload your own photo.';
    saveRoom();
  });
  $$('[data-point-action]').forEach(button => button.addEventListener("click", event => {
    event.stopPropagation();
    renderRoomAction(button.dataset.pointAction);
  }));
  promptInput.addEventListener("input", () => {
    $("#roomPromptCount").textContent = `${promptInput.value.length}/800`;
    saveRoom();
  });
  $("#changeRoomConfiguration").addEventListener("click", openRoomCatalog);
  $$('[data-close-room-catalog]').forEach(button => button.addEventListener("click", closeRoomCatalog));
  $('#roomCatalogFamily').addEventListener('change', event => { selectFamily(roomCatalogSelection, event.target.value); renderRoomCatalog(); });
  $('#roomCatalogFabric').addEventListener('change', event => { roomCatalogSelection.fabric = event.target.value; renderRoomCatalog(); });
  $("#roomCatalogModel").addEventListener("change", event => { roomCatalogSelection.model = Number(event.target.value); renderRoomCatalog(); });
  $("#roomCatalogWidth").addEventListener("change", event => { roomCatalogSelection.width = Number(event.target.value); renderRoomCatalog(); });
  $("#roomCatalogSecondWidth").addEventListener("change", event => { roomCatalogSelection.widthRight = Number(event.target.value); renderRoomCatalog(); });
  $("#roomCatalogColours").addEventListener("click", event => { const button = event.target.closest("[data-room-colour]"); if (!button) return; roomCatalogSelection.colour = button.dataset.roomColour; renderRoomCatalog(); });
  $("#applyRoomCatalog").addEventListener("click", () => {
    const selection = normaliseRoomCatalogSelection(copyArcSelection(roomCatalogSelection));
    Object.assign(state, selection, { gallery: 0 });
    renderSelects(); renderSwatches(); updateConfiguration(); closeRoomCatalog();
    toast(`Configured ${familyName(selection)} updated`);
  });
  $("#renderHistoryList").addEventListener("click", event => {
    const orderButton = event.target.closest("[data-render-order]");
    if (orderButton) {
      const item = history.find(render => render.id === orderButton.dataset.renderOrder);
      if (item) openCommercialProposal({ configurationImage: item.source, selection: item.selection, items: item.items });
      return;
    }
    const editButton = event.target.closest("[data-render-edit]");
    if (editButton) {
      const item = history.find(render => render.id === editButton.dataset.renderEdit);
      if (item) window.__openRoomEditor?.(item.source, item.items, item.selection, item.lighting);
      return;
    }
    const button = event.target.closest("[data-render-open]");
    if (button) openHistoryRender(button.dataset.renderOpen);
  });
  $$('[data-close-render]').forEach(button => button.addEventListener("click", closeHistoryRender));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !$("#renderLightbox").hidden) closeHistoryRender();
    if (event.key === "Escape" && !$("#roomCatalog").hidden) closeRoomCatalog();
  });
  $("#roomUpload").addEventListener("change", async event => {
    const input = event.target;
    if (!input.files?.[0]) return;
    const uploadVersion = ++roomSessionVersion;
    roomRenderBusy = false; appliedLighting = { ...lighting };
    const file = input.files[0];
    isDemoRoom = false; startHint.hidden = true;
    clearPlacement();
    $("#roomProcessing").classList.remove("show");
    $("#roomResultLabel").classList.remove("show");
    background.hidden = true;
    background.removeAttribute("src");
    emptyState.hidden = true;
    workspace.hidden = false;
    $("#roomWorkspaceTitle").textContent = "Loading room photo…";
    $("#roomCanvasInstruction").textContent = "Preparing the new image";
    $("#roomPointStatus").textContent = "Loading the selected room photo…";
    try {
      const source = await filePreview(input, background, $("#roomUploadLabel"));
      if (uploadVersion !== roomSessionVersion) return;
      await loadImage(source);
      if (uploadVersion !== roomSessionVersion) return;
      background.src = source;
      roomItems = [];
      background.hidden = false;
      $("#roomWorkspaceTitle").textContent = "Click the image to place a point";
      $("#roomCanvasInstruction").textContent = "Set a point, then choose Add or Replace";
      $("#roomPointStatus").textContent = "New room photo loaded. Click the image, then choose Add or Replace.";
      toast("New room photo loaded");
      saveRoom();
    } catch (error) {
      if (uploadVersion !== roomSessionVersion) return;
      emptyState.hidden = false;
      workspace.hidden = true;
      $("#roomUploadLabel").textContent = "Upload a photo";
      toast(error.message || "Unable to load the room photo");
    } finally {
      // Allow selecting the same file again after it has changed on disk.
      if (input.files?.[0] === file) input.value = "";
    }
  });
  generateButton.addEventListener("click", async () => {
    updateRoomRenderAvailability();
    if (generateButton.disabled) return;
    const generationVersion = roomSessionVersion;
    const completedAction = placement && roomAction ? roomAction : 'lighting';
    const lightingOnly = completedAction === 'lighting';
    const renderSelection = copyArcSelection();
    const renderPoint = placement ? { ...placement } : null;
    const renderBrief = promptInput.value.trim();
    const renderLighting = { ...lighting };
    if (!lightingOnly && !compositions[renderSelection.model].hasReference) return toast('Add a product reference for this model before rendering it in your room.');
    const renderedItems = lightingOnly ? structuredClone(roomItems) : roomOrderAfterEdit(roomItems,
      { ...createProposalSnapshot('', renderSelection), quantity: 1 }, completedAction, $('#roomOrderTarget').value);
    roomRenderBusy = true;
    const processing = $("#roomProcessing");
    processing.classList.add("show");
    $("#roomResultLabel").classList.remove("show");
    generateButton.disabled = true;
    $("#roomProcessingTitle").textContent = lightingOnly ? "Updating the room lighting…" : completedAction === "replace" ? "Replacing the selected item…" : "Placing your product…";
    $("#roomPointStatus").textContent = lightingOnly ? "AI is updating the room lighting…" : completedAction === "replace" ? "AI is replacing the selected item with your product…" : "AI is placing your product at the selected point…";
    try {
      const roomImage = await imageSourceAsDataUrl(background.src);
      const payload = lightingOnly ? {
        operation: 'lighting', roomImage, lighting: renderLighting, userPrompt: renderBrief,
        outputSize: outputSizeForImage(background),
      } : {
        operation: completedAction === 'replace' ? 'replace' : 'place',
        userPrompt: renderBrief, lighting: renderLighting, roomImage,
        referenceImage: await imageSourceAsDataUrl(productImageFor(compositions[renderSelection.model], renderSelection)),
        pointEdit: { x: renderPoint.x, y: renderPoint.y, markedImage: await createPointMarkerImage(roomImage, renderPoint) },
        outputSize: outputSizeForImage(background),
      };
      window.__lastRoomDesignRequest = { ...payload, roomImage: "[image]", referenceImage: "[image]", pointEdit: { ...payload.pointEdit, markedImage: "[image]" } };
      const generatedImage = await blobAsDataUrl(await RenderClient.generate(payload));
      addHistoryRender(generatedImage, completedAction, renderSelection, renderedItems, renderLighting);
      if (generationVersion !== roomSessionVersion) {
        toast("Previous render saved to history");
        return;
      }
      background.src = generatedImage;
      appliedLighting = { ...renderLighting };
      isDemoRoom = false; startHint.hidden = true;
      roomItems = renderedItems;
      saveRoom();
      background.hidden = false;
      sofa.hidden = true;
      point.hidden = true;
      const label = $("#roomResultLabel");
      label.textContent = lightingOnly ? "AI result · Lighting updated" : completedAction === "replace" ? "AI result · Product replaced" : "AI result · Product added";
      label.classList.add("show");
      placement = null;
      roomAction = null;
      $$('[data-point-action]').forEach(button => button.classList.remove("active"));
      $("#roomWorkspaceTitle").textContent = "AI render ready";
      $("#roomCanvasInstruction").textContent = "Click the image to set another point";
      $("#roomPointStatus").textContent = lightingOnly ? "The room lighting has been updated." : completedAction === "replace" ? "The selected item has been replaced with your product." : "Your product has been added at the selected point.";
      toast(lightingOnly ? "The room lighting has been updated" : completedAction === "replace" ? "The selected item was replaced with your product" : "Your product was added to the room");
    } catch (error) {
      if (generationVersion !== roomSessionVersion) return;
      generateButton.disabled = false;
      $("#roomPointStatus").textContent = error.message || "The render could not be created.";
      toast(error.message || "The render could not be created");
    } finally {
      if (generationVersion === roomSessionVersion) {
        roomRenderBusy = false; updateRoomRenderAvailability();
        processing.classList.remove("show");
      }
    }
  });
  $("#resetRoom").addEventListener("click", () => {
    clearPlacement();
  });
  window.__openRoomEditor = (source, items = [], selection = null, renderLighting = null) => {
    if (!source) return;
    roomSessionVersion += 1;
    isDemoRoom = false; startHint.hidden = true;
    background.src = source;
    roomItems = structuredClone(items || []);
    if (renderLighting) { lighting = { ...renderLighting }; renderLightingControls(); }
    appliedLighting = { ...lighting }; roomRenderBusy = false;
    if (selection) { Object.assign(state, selection); renderSelects(); renderSwatches(); updateConfiguration(); }
    background.hidden = false;
    $("#roomUploadLabel").textContent = "Interior render";
    emptyState.hidden = true;
    workspace.hidden = false;
    clearPlacement();
    $("#roomPointStatus").textContent = "Interior render loaded. Set a point and choose Add or Replace.";
    $("#roomWorkspaceTitle").textContent = "Click the image to place a point";
    setMode("room");
    requestAnimationFrame(() => workspace.scrollIntoView({ behavior: "smooth", block: "center" }));
    toast("Interior opened in In My Room");
    saveRoom();
  };
  background.src = isDemoRoom ? demoRoomSource : workspaceData.room.source;
  background.hidden = false; emptyState.hidden = true; workspace.hidden = false;
  promptInput.value = workspaceData.room?.brief || '';
  $('#roomUploadLabel').textContent = workspaceData.room?.uploadLabel || 'Upload your own room';
  $('#roomPromptCount').textContent = `${promptInput.value.length}/800`;
  clearPlacement();
  $('#roomPointStatus').textContent = workspaceData.room?.source ? 'Click the image, then choose Add or Replace.' : 'Demo room. Upload your own photo or click here to add your configured product with Create Render.';
  $('#roomCanvasInstruction').textContent = 'Click to set a point, choose Add or Replace, then Create Render';
  renderHistory();
  updateRoomRenderAvailability();
}

const planTemplates = {
  arc: { name: "Configured product", kind: "sofa", width: 2000, depth: 1070 },
  armchair: { name: "Armchair", kind: "chair", width: 800, depth: 800 },
  chair: { name: "Chair", kind: "chair", width: 480, depth: 480 },
  ottoman: { name: "Ottoman", kind: "ottoman", width: 900, depth: 700 },
  "dining-table": { name: "Dining table", kind: "table", width: 1600, depth: 900 },
  "coffee-table": { name: "Coffee table", kind: "table", width: 1100, depth: 650 },
  rug: { name: "Rug", kind: "rug", width: 2000, depth: 1400 },
  bed: { name: "Bed", kind: "bed", width: 2000, depth: 1600 },
  cabinet: { name: "Cabinet", kind: "cabinet", width: 1100, depth: 550 },
  plant: { name: "Plant", kind: "plant", width: 550, depth: 550 },
};

function arcPlanDimensions() {
  return arcDimensionsForSelection(state);
}

function copyArcSelection(source = state) {
  return {
    model: Number(source.model),
    width: Number(source.width),
    widthRight: Number(source.widthRight),
    fabric: source.fabric || "Avela",
    colour: source.colour || "Brown",
    pocket: source.pocket || "None",
    embroidery: Boolean(source.embroidery),
    embroideryText: source.embroideryText || "",
  };
}

function arcDimensionsForSelection(selection) {
  const record = catalogRecord(selection);
  if (record) return { width: record.width, depth: record.depth, height: record.height };
  const composition = compositions[selection.model];
  if (composition.mode === "dual") return { width: selection.width * 10, depth: selection.widthRight * 10 };
  if (composition.id === "chaise-left" || composition.id === "chaise-right") return { width: selection.width * 10, depth: 1740 };
  if (composition.id === "ottoman") return { width: 720, depth: 720 };
  if (composition.id === "cushion") return { width: 500, depth: 300 };
  return { width: selection.width * 10, depth: 1070 };
}

function arcImageForSelection(selection) {
  const composition = compositions[selection.model];
  if (composition.sourceModel === 'Axis' || composition.sourceModel === 'Arc' && selection.fabric === 'Eloa') return productImageFor(composition, selection);
  if (!composition.hasReference) return composition.product;
  const folder = avelaAssetFolders[selection.colour];
  return folder ? `assets/arc-colors/${folder}/${composition.asset}` : composition.product;
}

function arcPlanSymbolMarkup(selection, palette) {
  const composition = compositions[selection.model];
  if (composition.id === 'armchair') return planSymbolMarkup('armchair');
  const { olive, dark, light, seam } = palette;
  const stroke = `stroke="${olive}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"`;
  const seamStroke = `fill="none" stroke="${seam}" stroke-width="1.5" vector-effect="non-scaling-stroke"`;
  const svg = (width, depth, body) => `<svg xmlns="http://www.w3.org/2000/svg" class="plan-symbol" viewBox="0 0 ${width} ${depth}" preserveAspectRatio="none" aria-hidden="true" focusable="false">${body}</svg>`;
  const splitBoundaries = (start, end) => end - start > 1400 ? [start + (end - start) / 2] : [];
  const dimensions = arcDimensionsForSelection(selection);
  const width = dimensions.width, depth = dimensions.depth;

  if (composition.id === "ottoman") return svg(width, depth, `<rect x="10" y="10" width="${width - 20}" height="${depth - 20}" rx="170" fill="${light}" ${stroke}/><path d="M${width / 2} 12V${depth - 12}M12 ${depth / 2}H${width - 12}" ${seamStroke}/>`);
  if (composition.id === "cushion") return svg(width, depth, `<path d="M35 45Q${width / 2} 2 ${width - 35} 45L${width - 10} ${depth - 55}Q${width / 2} ${depth - 2} 10 ${depth - 55}Z" fill="${light}" ${stroke}/><path d="M65 62Q${width / 2} 25 ${width - 65} 62" ${seamStroke}/>`);

  if (composition.id === "sofa") {
    return svg(width, depth, `<rect x="8" y="8" width="${width - 16}" height="${depth - 16}" rx="75" fill="${light}" ${stroke}/><rect x="18" y="18" width="${width - 36}" height="282" rx="55" fill="${dark}"/><rect x="18" y="18" width="282" height="${depth - 36}" rx="55" fill="${dark}"/><rect x="${width - 300}" y="18" width="282" height="${depth - 36}" rx="55" fill="${dark}"/><path d="M${width / 2} 300V${depth - 18}" ${seamStroke}/>`);
  }

  if (composition.id === "chaise-left" || composition.id === "chaise-right") {
    const chaiseWidths = { 2200: 1200, 2400: 1200, 2600: 1400, 2800: 1400, 3000: 1400 };
    const chaiseWidth = chaiseWidths[width] || Math.round(width / 2);
    const left = composition.id === "chaise-left";
    const split = left ? chaiseWidth : width - chaiseWidth;
    const outline = left
      ? `M8 8H${width - 8}V1062H${split}V${depth - 8}H8Z`
      : `M8 8H${width - 8}V${depth - 8}H${split}V1062H8Z`;
    const chaiseSeams = left
      ? `M${split} 300V1062M18 1070H${split}`
      : `M${split} 300V1062M${split} 1070H${width - 18}`;
    return svg(width, depth, `<path d="${outline}" fill="${light}" ${stroke}/><rect x="18" y="18" width="${width - 36}" height="282" rx="55" fill="${dark}"/><rect x="18" y="18" width="282" height="1044" rx="55" fill="${dark}"/><rect x="${width - 300}" y="18" width="282" height="1044" rx="55" fill="${dark}"/><path d="${chaiseSeams}" ${seamStroke}/>`);
  }

  const openLeft = composition.id === "corner-left";
  const openRight = composition.id === "corner-right";
  const horizontalStart = openLeft ? 500 : 300;
  const horizontalEnd = width - 1050;
  const verticalStart = 1050;
  const verticalEnd = depth - (openRight ? 500 : 300);
  const horizontalSeams = [horizontalStart, ...splitBoundaries(horizontalStart, horizontalEnd), horizontalEnd]
    .filter(value => value > 0 && value < width)
    .map(value => `M${value} 300V1062`).join("");
  const verticalSeams = [verticalStart, ...splitBoundaries(verticalStart, verticalEnd), verticalEnd]
    .filter(value => value > 0 && value < depth)
    .map(value => `M${width - 1070} ${value}H${width - 300}`).join("");
  const leftArm = openLeft ? "" : `<rect x="18" y="18" width="282" height="1044" rx="55" fill="${dark}"/>`;
  const bottomArm = openRight ? "" : `<rect x="${width - 1052}" y="${depth - 300}" width="1034" height="282" rx="55" fill="${dark}"/>`;
  const outline = `M8 8H${width - 8}V${depth - 8}H${width - 1062}V1062H8Z`;
  return svg(width, depth, `<path d="${outline}" fill="${light}" ${stroke}/><rect x="18" y="18" width="${width - 36}" height="282" rx="55" fill="${dark}"/><rect x="${width - 300}" y="18" width="282" height="${depth - 36}" rx="55" fill="${dark}"/>${leftArm}${bottomArm}<path d="${horizontalSeams}${verticalSeams}" ${seamStroke}/>`);
}

function planSymbolMarkup(type, arcConfig = null) {
  const olive = "#66745f", dark = "#7c8975", light = "#e7ebe4", seam = "#aab3a5", soft = "#f0ede5";
  const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" class="plan-symbol" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">${body}</svg>`;
  const footprint = (shape, extra = "") => svg(`${shape}${extra}`);
  if (type === "arc") return arcPlanSymbolMarkup(arcConfig || copyArcSelection(), { olive, dark, light, seam });
  if (type === "armchair") return footprint(`<rect x="8" y="6" width="84" height="88" rx="17" fill="${light}" stroke="${olive}" stroke-width="4"/><path d="M13 11H87V31H13ZM13 11H29V88H13ZM71 11H87V88H71Z" fill="${dark}"/>`);
  if (type === "chair") return footprint(`<rect x="13" y="8" width="74" height="84" rx="16" fill="${light}" stroke="${olive}" stroke-width="4"/><path d="M17 12H83V35H17Z" rx="12" fill="${dark}"/>`);
  if (type === "ottoman") return footprint(`<rect x="9" y="7" width="82" height="86" rx="22" fill="${light}" stroke="${olive}" stroke-width="4"/><path d="M50 10V90M12 51H88" stroke="${seam}" stroke-width="2"/>`);
  if (type === "dining-table") return footprint(`<rect x="18" y="22" width="64" height="56" rx="23" fill="${light}" stroke="${olive}" stroke-width="4"/><g fill="${dark}"><rect x="26" y="5" width="16" height="12" rx="4"/><rect x="58" y="5" width="16" height="12" rx="4"/><rect x="26" y="83" width="16" height="12" rx="4"/><rect x="58" y="83" width="16" height="12" rx="4"/></g>`);
  if (type === "coffee-table" || type === "table") return footprint(`<circle cx="50" cy="50" r="40" fill="${light}" stroke="${olive}" stroke-width="4"/><circle cx="50" cy="50" r="11" fill="${dark}"/>`);
  if (type === "rug") return footprint(`<rect x="7" y="12" width="86" height="76" rx="7" fill="${soft}" stroke="#a89c86" stroke-width="3" stroke-dasharray="6 4"/><path d="M12 34H88M12 55H88M12 76H88" stroke="#d3cab9" stroke-width="2"/>`);
  if (type === "bed") return footprint(`<rect x="16" y="5" width="68" height="90" rx="7" fill="${light}" stroke="${olive}" stroke-width="4"/><rect x="22" y="12" width="24" height="22" rx="7" fill="${dark}"/><rect x="54" y="12" width="24" height="22" rx="7" fill="${dark}"/><path d="M19 41H81" stroke="${seam}" stroke-width="2"/>`);
  if (type === "cabinet") return footprint(`<rect x="5" y="27" width="90" height="46" rx="4" fill="${light}" stroke="${olive}" stroke-width="4"/><path d="M35 29V71M65 29V71" stroke="${seam}" stroke-width="2"/>`);
  if (type === "plant") return footprint(`<circle cx="50" cy="50" r="40" fill="${light}" stroke="${olive}" stroke-width="4"/><path d="M50 50C28 47 27 28 36 21C48 27 53 38 50 50ZM50 50C53 28 72 27 79 36C73 48 62 53 50 50ZM50 50C72 53 73 72 64 79C52 73 47 62 50 50ZM50 50C47 72 28 73 21 64C27 52 38 47 50 50Z" fill="${dark}"/>`);
  return footprint(`<rect x="8" y="8" width="84" height="84" rx="12" fill="${light}" stroke="${olive}" stroke-width="4"/>`);
}

function setupPlanTool() {
  const board = $("#planBoard");
  const layer = $("#planItemsLayer");
  const plan = { room: { width: 6000, depth: 4500 }, items: [], selectedId: null, editingId: null, zoom: 1, floor: null, wall: null, camera: null, drag: null, resize: null, rotate: null, roomResize: null, history: [], undo: [], clipboard: null, pasteIndex: 0, contextItemId: null, catalogTargetId: null, catalogSelection: null, snapGuides: [], proposalCounter: 0, currentResultSelection: null };
  Object.assign(plan, workspaceData.plan || {});
  const savePlan = () => {
    workspaceData.plan = structuredClone(Object.fromEntries(['room', 'items', 'zoom', 'floor', 'wall', 'camera', 'history', 'proposalCounter', 'currentResultSelection', 'currentResultItems', 'currentResultSource'].map(key => [key, plan[key]])));
    workspaceData.plan.brief = $('#planInstruction').value;
    persistWorkspace();
  };
  $('#planInstruction').value = workspaceData.plan?.brief || '';
  $('#planInstruction').addEventListener('input', savePlan);
  const orderItems = () => plan.items.map(item => item.arcConfig
    ? { ...createProposalSnapshot('', item.arcConfig), quantity: 1, planItemId: item.id }
    : { family: item.name, model: item.name, mode: 'none', size: `${item.width / 10} × ${item.depth / 10} cm`, dimensions: { width: item.width, depth: item.depth }, price: null, currency: 'EUR', quantity: 1, hasReference: Boolean(item.referenceImage), primaryImage: item.referenceImage || 'assets/product-reference-pending.svg', planItemId: item.id });
  const handles = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  const clamp = (min, value, max) => Math.min(max, Math.max(min, value));
  const selectedItem = () => plan.items.find(item => item.id === plan.selectedId) || null;
  const itemWidthPercent = item => item.width / plan.room.width * 100;
  const itemDepthPercent = item => item.depth / plan.room.depth * 100;
  const readFile = file => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file); });
  const arcReference = () => productImageFor(compositions[state.model]);
  const latestPlanArcSelection = () => {
    const latest = plan.items
      .map((item, index) => ({ item, order: Number(item.proposalOrder) || index + 1 }))
      .filter(entry => entry.item.type === 'arc' && entry.item.arcConfig)
      .sort((a, b) => b.order - a.order)[0]?.item;
    return copyArcSelection(latest?.arcConfig || state);
  };

  const snapshot = () => ({ items: structuredClone(plan.items), room: { ...plan.room }, camera: plan.camera ? { ...plan.camera } : null });
  function pushUndo() {
    plan.undo.push(snapshot());
    if (plan.undo.length > 30) plan.undo.shift();
  }
  function restoreUndo() {
    const previous = plan.undo.pop();
    if (!previous) return toast("Nothing to undo");
    plan.items = previous.items; plan.room = previous.room; plan.camera = previous.camera;
    plan.selectedId = null; plan.editingId = null; plan.snapGuides = [];
    hideContextMenu(); closeCatalog(); renderPlan();
  }

  function itemBoundsPercent(item) {
    const radians = (Number(item.rotation) || 0) * Math.PI / 180;
    const width = itemWidthPercent(item), depth = itemDepthPercent(item);
    const centerXMm = item.x / 100 * plan.room.width + item.width / 2;
    const centerYMm = item.y / 100 * plan.room.depth + item.depth / 2;
    const rotatedWidthMm = Math.abs(item.width * Math.cos(radians)) + Math.abs(item.depth * Math.sin(radians));
    const rotatedDepthMm = Math.abs(item.width * Math.sin(radians)) + Math.abs(item.depth * Math.cos(radians));
    const centerX = centerXMm / plan.room.width * 100;
    const centerY = centerYMm / plan.room.depth * 100;
    const boundsWidth = rotatedWidthMm / plan.room.width * 100;
    const boundsDepth = rotatedDepthMm / plan.room.depth * 100;
    return { width, depth, centerX, centerY, boundsWidth, boundsDepth, left: centerX - boundsWidth / 2, right: centerX + boundsWidth / 2, top: centerY - boundsDepth / 2, bottom: centerY + boundsDepth / 2 };
  }

  function keepInside(item) {
    const bounds = itemBoundsPercent(item);
    if (bounds.left < 0) item.x -= bounds.left;
    if (bounds.right > 100) item.x -= bounds.right - 100;
    if (bounds.top < 0) item.y -= bounds.top;
    if (bounds.bottom > 100) item.y -= bounds.bottom - 100;
  }

  function updateDistanceGuides() {
    const container = $("#distanceGuides");
    const item = selectedItem();
    if (!item) { container.innerHTML = ""; return; }
    const bounds = itemBoundsPercent(item);
    const left = Math.max(0, Math.round(bounds.left / 100 * plan.room.width));
    const top = Math.max(0, Math.round(bounds.top / 100 * plan.room.depth));
    const right = Math.max(0, Math.round((100 - bounds.right) / 100 * plan.room.width));
    const bottom = Math.max(0, Math.round((100 - bounds.bottom) / 100 * plan.room.depth));
    const nearest = plan.items.filter(current => current.id !== item.id).map(current => {
      const other = itemBoundsPercent(current);
      const ax1 = bounds.left / 100 * plan.room.width, ay1 = bounds.top / 100 * plan.room.depth, ax2 = bounds.right / 100 * plan.room.width, ay2 = bounds.bottom / 100 * plan.room.depth;
      const bx1 = other.left / 100 * plan.room.width, by1 = other.top / 100 * plan.room.depth, bx2 = other.right / 100 * plan.room.width, by2 = other.bottom / 100 * plan.room.depth;
      const dx = Math.max(0, Math.max(ax1 - bx2, bx1 - ax2));
      const dy = Math.max(0, Math.max(ay1 - by2, by1 - ay2));
      return { item: current, bounds: other, distance: Math.round(Math.hypot(dx, dy)), dx, dy };
    }).sort((a, b) => a.distance - b.distance)[0];
    let nearestLine = "";
    if (nearest && nearest.distance > 0) {
      const other = nearest.bounds;
      if (nearest.dx >= nearest.dy && nearest.dx > 0) {
        const start = bounds.right <= other.left ? bounds.right : other.right;
        const end = bounds.right <= other.left ? other.left : bounds.left;
        const overlapTop = Math.max(bounds.top, other.top), overlapBottom = Math.min(bounds.bottom, other.bottom);
        const y = overlapTop <= overlapBottom ? (overlapTop + overlapBottom) / 2 : (bounds.centerY + other.centerY) / 2;
        nearestLine = `<i class="distance-line furniture horizontal" style="left:${Math.min(start, end)}%;top:${y}%;width:${Math.abs(end - start)}%"></i>`;
      } else if (nearest.dy > 0) {
        const start = bounds.bottom <= other.top ? bounds.bottom : other.bottom;
        const end = bounds.bottom <= other.top ? other.top : bounds.top;
        const overlapLeft = Math.max(bounds.left, other.left), overlapRight = Math.min(bounds.right, other.right);
        const x = overlapLeft <= overlapRight ? (overlapLeft + overlapRight) / 2 : (bounds.centerX + other.centerX) / 2;
        nearestLine = `<i class="distance-line furniture vertical" style="left:${x}%;top:${Math.min(start, end)}%;height:${Math.abs(end - start)}%"></i>`;
      }
    }
    container.innerHTML = `<i class="distance-line wall horizontal" style="left:0;top:${bounds.centerY}%;width:${Math.max(0,bounds.left)}%"></i><i class="distance-line wall horizontal" style="left:${bounds.right}%;top:${bounds.centerY}%;width:${Math.max(0,100-bounds.right)}%"></i><i class="distance-line wall vertical" style="left:${bounds.centerX}%;top:0;height:${Math.max(0,bounds.top)}%"></i><i class="distance-line wall vertical" style="left:${bounds.centerX}%;top:${bounds.bottom}%;height:${Math.max(0,100-bounds.bottom)}%"></i>${nearestLine}<span class="distance-left" style="left:${bounds.left / 2}%;top:${bounds.centerY}%">${left} mm</span><span class="distance-right" style="left:${bounds.right + (100 - bounds.right) / 2}%;top:${bounds.centerY}%">${right} mm</span><span class="distance-top" style="left:${bounds.centerX}%;top:${bounds.top / 2}%">${top} mm</span><span class="distance-bottom" style="left:${bounds.centerX}%;top:${bounds.bottom + (100 - bounds.bottom) / 2}%">${bottom} mm</span>${nearest ? `<span class="distance-nearest" style="left:${bounds.centerX}%;top:${bounds.centerY}%">${nearest.item.name} · ${nearest.distance} mm</span>` : ""}`;
  }

  function renderSnapGuides() {
    $("#planSnapGuides").innerHTML = plan.snapGuides.map(guide => { const position = clamp(.35, guide.position, 99.65); return `<span class="plan-snap-guide ${guide.axis === "x" ? "vertical" : "horizontal"}" style="${guide.axis === "x" ? `left:${position}%` : `top:${position}%`}"><b>${guide.label}</b></span>`; }).join("");
  }

  function snapDraggedItem(item) {
    const tolerance = 1.8;
    const bounds = itemBoundsPercent(item);
    const xAnchors = [{ value: 0, type: "wall" }, { value: 100, type: "wall" }];
    const yAnchors = [{ value: 0, type: "wall" }, { value: 100, type: "wall" }];
    plan.items.filter(other => other.id !== item.id).forEach(other => {
      const otherBounds = itemBoundsPercent(other);
      xAnchors.push({ value: otherBounds.left, type: "item", name: other.name }, { value: otherBounds.centerX, type: "item", name: other.name }, { value: otherBounds.right, type: "item", name: other.name });
      yAnchors.push({ value: otherBounds.top, type: "item", name: other.name }, { value: otherBounds.centerY, type: "item", name: other.name }, { value: otherBounds.bottom, type: "item", name: other.name });
    });
    const ownX = [{ value: bounds.left }, { value: bounds.centerX }, { value: bounds.right }];
    const ownY = [{ value: bounds.top }, { value: bounds.centerY }, { value: bounds.bottom }];
    const nearest = (own, anchors) => own.flatMap(point => anchors.map(anchor => ({ distance: Math.abs(point.value - anchor.value), anchor: anchor.value, value: point.value, type: anchor.type, name: anchor.name }))).sort((a, b) => a.distance - b.distance)[0];
    const snapX = nearest(ownX, xAnchors), snapY = nearest(ownY, yAnchors);
    plan.snapGuides = [];
    if (snapX?.distance <= tolerance) { item.x += snapX.anchor - snapX.value; plan.snapGuides.push({ axis: "x", position: snapX.anchor, label: snapX.type === "wall" ? "Wall alignment" : `Align with ${snapX.name}` }); }
    if (snapY?.distance <= tolerance) { item.y += snapY.anchor - snapY.value; plan.snapGuides.push({ axis: "y", position: snapY.anchor, label: snapY.type === "wall" ? "Wall alignment" : `Align with ${snapY.name}` }); }
  }

  function renderPlanHistory() {
    $("#planHistoryCount").textContent = `${plan.history.length} render${plan.history.length === 1 ? "" : "s"}`;
    $("#planHistoryEmpty").hidden = plan.history.length > 0;
    $("#planHistoryList").innerHTML = plan.history.map(item => `<article class="render-history-card"><button class="render-history-thumb" data-plan-render-open="${item.id}" type="button" aria-label="Open interior render full screen"><img src="${item.source}" alt="Interior generated from the plan"></button><div class="render-history-card-foot"><time datetime="${item.iso || ""}">${item.createdAt || item.time}</time><span class="render-history-actions"><button data-plan-render-edit="${item.id}" type="button">Edit</button><a href="${item.source}" download="escapade-interior-${item.id}.webp">Download</a><button data-plan-render-order="${item.id}" type="button">To Order</button></span></div></article>`).join("");
  }

  function renderPlanTemplateSymbols() {
    $$('[data-plan-add]').forEach(button => {
      const type = button.dataset.planAdd;
      const slot = button.querySelector("i");
      if (!slot) return;
      slot.className = "plan-symbol-slot";
      slot.innerHTML = planSymbolMarkup(type, type === "arc" ? copyArcSelection() : null);
    });
  }

  function renderPlan() {
    renderPlanTemplateSymbols();
    board.style.aspectRatio = `${plan.room.width} / ${plan.room.depth}`;
    board.style.setProperty("--zoom", plan.zoom);
    $("#roomWidth").value = plan.room.width;
    $("#roomDepth").value = plan.room.depth;
    $("#roomArea").textContent = `${(plan.room.width * plan.room.depth / 1000000).toFixed(1)} m²`;
    $("#planWidth").textContent = `${plan.room.width} mm`;
    $("#planDepth").textContent = `${plan.room.depth} mm`;
    $("#zoomValue").textContent = `${Math.round(plan.zoom * 100)}%`;
    $("#itemCount").textContent = `${plan.items.length} item${plan.items.length === 1 ? "" : "s"}`;
    $("#planEmpty").hidden = plan.items.length > 0;
    $("#generateInterior").disabled = plan.items.length === 0;
    layer.innerHTML = plan.items.map(item => {
      const editing = item.id === plan.editingId;
      const selected = item.id === plan.selectedId;
      return `<div class="plan-item ${item.kind}${selected ? " selected" : ""}${editing ? " editing" : ""}" data-plan-id="${item.id}" role="button" tabindex="0" style="left:${item.x}%;top:${item.y}%;width:${itemWidthPercent(item)}%;height:${itemDepthPercent(item)}%;transform:rotate(${item.rotation}deg)" aria-label="${item.name}. Drag to move; double-click to rotate; right-click for catalog."><i class="plan-object-symbol">${planSymbolMarkup(item.type, item.arcConfig)}</i><span>${item.name}</span>${selected ? `<small>${item.width} × ${item.depth} mm</small>` : ""}${editing ? `<button class="plan-rotate-handle" data-rotate-handle type="button" aria-label="Rotate item">↻</button>${item.type === "arc" ? "" : handles.map(handle => `<button class="plan-resize-handle ${handle}" data-resize-handle="${handle}" type="button" aria-label="Resize ${handle}"></button>`).join("")}` : ""}${item.referenceImage ? `<b class="plan-reference-badge" title="Reference attached">✓</b>` : ""}</div>`;
    }).join("");
    const item = selectedItem();
    $("#selectedItem").hidden = !item;
    $("#planSelectNote").hidden = Boolean(item);
    if (item) {
      $("#selectedItemName").textContent = item.name;
      $("#selectedItemSize").textContent = `${item.width} × ${item.depth} mm`;
      const preview = $("#selectedItemImage"), shape = $("#selectedItemShape");
      preview.hidden = !item.referenceImage;
      shape.hidden = Boolean(item.referenceImage);
      if (item.referenceImage) { preview.src = item.referenceImage; preview.alt = `${item.name} preview`; }
      shape.className = "selected-plan-symbol";
      shape.innerHTML = planSymbolMarkup(item.type, item.arcConfig);
    }
    const camera = $("#planCamera");
    camera.hidden = !plan.camera;
    if (plan.camera) Object.assign(camera.style, { left: `${plan.camera.x}%`, top: `${plan.camera.y}%`, transform: `translate(-50%,-50%) rotate(${plan.camera.rotation}deg)` });
    updateDistanceGuides();
    renderSnapGuides();
    savePlan();
  }

  function addItem(type) {
    const template = planTemplates[type];
    if (!template) return;
    const arc = type === "arc" ? arcPlanDimensions() : null;
    pushUndo();
    const arcConfig = type === "arc" ? copyArcSelection() : null;
    const hasReference = type === 'arc' && compositions[state.model].hasReference;
    const item = { id: crypto.randomUUID(), type, kind: template.kind, name: type === "arc" ? productName() : template.name, width: arc?.width || template.width, depth: arc?.depth || template.depth, x: clamp(4, 6 + (plan.items.length % 2) * 48, 76), y: clamp(4, 10 + Math.floor(plan.items.length / 2) * 28, 72), rotation: 0, referenceImage: hasReference ? arcReference() : "", referenceName: hasReference ? productName() : "", arcConfig, linkedToConfiguration: false, proposalOrder: type === "arc" ? ++plan.proposalCounter : 0 };
    keepInside(item);
    plan.items.push(item);
    if (type === 'armchair') {
      const selection = copyArcSelection({ ...state, model: compositions.findIndex(entry => entry.family === 'Ronda'), width: 78, widthRight: 0, pocket: 'None' });
      Object.assign(item, { arcConfig: selection, name: productName(selection), ...arcDimensionsForSelection(selection) });
    }
    plan.selectedId = item.id;
    plan.editingId = null;
    renderPlan();
    if (type === 'arc') openCatalog(item.id);
  }

  function removeSelected(record = true) {
    if (!plan.selectedId) return toast("Select an item first");
    if (record) pushUndo();
    plan.items = plan.items.filter(item => item.id !== plan.selectedId);
    plan.selectedId = null;
    plan.editingId = null;
    renderPlan();
  }

  function pointerPosition(event) {
    const box = board.getBoundingClientRect();
    return { x: clamp(0, (event.clientX - box.left) / box.width, 1), y: clamp(0, (event.clientY - box.top) / box.height, 1), box };
  }

  function hideContextMenu() {
    const menu = $("#planContextMenu");
    menu.hidden = true;
    plan.contextItemId = null;
  }

  function closeCatalog() {
    const catalog = $("#planCatalog");
    catalog.hidden = true; catalog.setAttribute("aria-hidden", "true");
    plan.catalogTargetId = null;
  }

  function normaliseCatalogSelection(selection) {
    const composition = compositions[selection.model];
    if (composition.mode === "single" && !composition.widths.includes(selection.width)) selection.width = composition.defaultWidth;
    if (composition.mode === "dual") {
      if (!composition.left.includes(selection.width)) selection.width = composition.left[0];
      if (!composition.right.includes(selection.widthRight)) selection.widthRight = composition.right[0];
    }
    if (!fabrics[selection.fabric].colors.includes(selection.colour)) selection.colour = fabrics[selection.fabric].colors[0];
    return selection;
  }

  function renderCatalog() {
    const selection = normaliseCatalogSelection(plan.catalogSelection);
    const composition = compositions[selection.model];
    renderProductCopy($('#planCatalog'), selection);
    const modelSelect = $("#planCatalogModel"), widthSelect = $("#planCatalogWidth"), rightSelect = $("#planCatalogSecondWidth"), rightRow = $("#planCatalogSecondWidthRow");
    familyOptions($('#planCatalogFamily'), selection, modelSelect);
    widthSelect.closest("label").hidden = composition.mode === "none";
    rightRow.hidden = composition.mode !== "dual";
    if (composition.mode === "single") widthSelect.innerHTML = composition.widths.map(width => `<option value="${width}">${width} cm</option>`).join("");
    if (composition.mode === "dual") {
      widthSelect.innerHTML = composition.left.map(width => `<option value="${width}">${width} cm left</option>`).join("");
      rightSelect.innerHTML = composition.right.map(width => `<option value="${width}">${width} cm right</option>`).join("");
      rightSelect.value = String(selection.widthRight);
    }
    widthSelect.value = String(selection.width);
    $("#planCatalogColours").innerHTML = fabrics.Avela.colors.map(colour => `<button class="plan-catalog-swatch${colour === selection.colour ? " active" : ""}" data-plan-colour="${colour}" style="--swatch:${colourHex[colour]};--texture:url('${fabrics.Avela.swatchTextures[colour]}')" type="button" aria-label="${colour}" title="${colour}"></button>`).join("");
    const dimensions = arcDimensionsForSelection(selection);
    $("#planCatalogDimensions").textContent = `${dimensions.width} × ${dimensions.depth} mm`;
    $("#planCatalogLabel").textContent = `${productName(selection)} · ${selection.colour}`;
    $("#planCatalogImage").src = arcImageForSelection(selection);
    catalogFabric('planCatalog', selection);
  }

  function openCatalog(itemId) {
    const item = plan.items.find(current => current.id === itemId);
    plan.catalogTargetId = itemId;
    plan.catalogSelection = normaliseCatalogSelection(copyArcSelection(item?.arcConfig || state));
    $('#planSavedConfiguration').innerHTML = '<option value="">Current configuration</option>' + readProjects().map((project,index) => `<option value="${index}">${project.family || 'Arc'} · ${project.model} · ${project.size} · ${project.colour}</option>`).join('');
    renderCatalog(); hideContextMenu();
    const catalog = $("#planCatalog"); catalog.hidden = false; catalog.setAttribute("aria-hidden", "false");
  }

  layer.addEventListener("contextmenu", event => {
    const element = event.target.closest("[data-plan-id]");
    if (!element) return;
    event.preventDefault(); event.stopPropagation();
    plan.selectedId = element.dataset.planId; plan.editingId = null; plan.contextItemId = element.dataset.planId;
    const position = pointerPosition(event), menu = $("#planContextMenu");
    menu.style.left = `${clamp(2, position.x * 100, 77)}%`; menu.style.top = `${clamp(2, position.y * 100, 86)}%`; menu.hidden = false;
    renderPlan();
  });

  $("#openPlanCatalog").addEventListener("click", () => { if (plan.contextItemId) openCatalog(plan.contextItemId); });
  $$('[data-close-plan-catalog]').forEach(button => button.addEventListener("click", closeCatalog));
  $('#planCatalogFamily').addEventListener('change', event => { selectFamily(plan.catalogSelection, event.target.value); renderCatalog(); });
  $('#planCatalogFabric').addEventListener('change', event => { plan.catalogSelection.fabric = event.target.value; renderCatalog(); });
  $('#planSavedConfiguration').addEventListener('change', event => {
    const saved = readProjects()[Number(event.target.value)];
    if (event.target.value !== '' && saved?.selection) { plan.catalogSelection = copyArcSelection(saved.selection); renderCatalog(); }
    else if (event.target.value !== '' && saved) {
      const model = compositions.findIndex(item => item.family === (saved.family || 'Arc') && item.id === saved.modelId);
      if (model >= 0) { plan.catalogSelection = copyArcSelection({ ...state, ...saved, model, embroidery: Boolean(saved.embroidery), embroideryText: saved.embroidery || '' }); renderCatalog(); }
    }
  });
  $("#planCatalogModel").addEventListener("change", event => { plan.catalogSelection.model = Number(event.target.value); renderCatalog(); });
  $("#planCatalogWidth").addEventListener("change", event => { plan.catalogSelection.width = Number(event.target.value); renderCatalog(); });
  $("#planCatalogSecondWidth").addEventListener("change", event => { plan.catalogSelection.widthRight = Number(event.target.value); renderCatalog(); });
  $("#planCatalogColours").addEventListener("click", event => { const button = event.target.closest("[data-plan-colour]"); if (!button) return; plan.catalogSelection.colour = button.dataset.planColour; renderCatalog(); });
  $("#applyPlanCatalog").addEventListener("click", () => {
    const item = plan.items.find(current => current.id === plan.catalogTargetId);
    if (!item) return closeCatalog();
    pushUndo();
    const selection = copyArcSelection(plan.catalogSelection), composition = compositions[selection.model], dimensions = arcDimensionsForSelection(selection);
    Object.assign(item, { type: "arc", kind: composition.id === 'armchair' ? 'chair' : 'sofa', name: productName(selection), width: dimensions.width, depth: dimensions.depth, referenceImage: composition.hasReference ? arcImageForSelection(selection) : '', referenceName: composition.hasReference ? `${productName(selection)} · ${selection.fabric} ${selection.colour}` : '', arcConfig: selection, linkedToConfiguration: false, proposalOrder: ++plan.proposalCounter });
    keepInside(item); plan.selectedId = item.id; plan.editingId = null; closeCatalog(); renderPlan(); toast(`${familyName(selection)} configuration applied`);
  });

  layer.addEventListener("pointerdown", event => {
    const element = event.target.closest("[data-plan-id]");
    if (!element) return;
    const item = plan.items.find(current => current.id === element.dataset.planId);
    if (!item) return;
    event.preventDefault(); event.stopPropagation();
    const resizeHandle = event.target.closest("[data-resize-handle]");
    const rotateHandle = event.target.closest("[data-rotate-handle]");
    const now = performance.now();
    if (!resizeHandle && !rotateHandle && plan.lastPointer?.id === item.id && now - plan.lastPointer.time < 430) {
      plan.selectedId = item.id;
      plan.editingId = item.id;
      plan.lastPointer = null;
      plan.drag = null;
      renderPlan();
      return;
    }
    plan.lastPointer = { id: item.id, time: now };
    plan.selectedId = item.id;
    if (resizeHandle) {
      pushUndo();
      plan.resize = { id: item.id, handle: resizeHandle.dataset.resizeHandle, clientX: event.clientX, clientY: event.clientY, item: { ...item } };
    } else if (rotateHandle) {
      pushUndo();
      const rect = element.getBoundingClientRect();
      plan.rotate = { id: item.id, centerX: rect.left + rect.width / 2, centerY: rect.top + rect.height / 2, startAngle: Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2) * 180 / Math.PI, startRotation: item.rotation };
    } else {
      pushUndo();
      const position = pointerPosition(event);
      plan.drag = { id: item.id, offsetX: position.x * plan.room.width - item.x / 100 * plan.room.width, offsetY: position.y * plan.room.depth - item.y / 100 * plan.room.depth };
    }
    renderPlan();
  });
  layer.addEventListener("dblclick", event => {
    const element = event.target.closest("[data-plan-id]");
    if (!element) return;
    event.preventDefault(); event.stopPropagation();
    plan.selectedId = element.dataset.planId;
    plan.editingId = element.dataset.planId;
    renderPlan();
  });
  board.addEventListener("dblclick", event => {
    if (event.target.closest("[data-plan-id],.room-resize-handle")) return;
    pushUndo();
    const position = pointerPosition(event);
    plan.camera = { x: position.x * 100, y: position.y * 100, height: 1500, rotation: Math.atan2(.5 - position.y, .5 - position.x) * 180 / Math.PI };
    renderPlan();
  });
  board.addEventListener("pointerdown", event => {
    if (!event.target.closest("[data-plan-id],.room-resize-handle,.plan-camera,.plan-context-menu")) { hideContextMenu(); plan.selectedId = null; plan.editingId = null; renderPlan(); }
  });
  $("#planCamera").addEventListener("pointerdown", event => { event.preventDefault(); event.stopPropagation(); pushUndo(); plan.dragCamera = true; });
  [["#resizeRoomWidth", "width"], ["#resizeRoomDepth", "depth"]].forEach(([selector, mode]) => $(selector).addEventListener("pointerdown", event => { event.preventDefault(); event.stopPropagation(); pushUndo(); plan.roomResize = { mode, clientX: event.clientX, clientY: event.clientY, width: plan.room.width, depth: plan.room.depth, box: board.getBoundingClientRect() }; }));

  document.addEventListener("pointermove", event => {
    if (plan.drag) {
      const item = plan.items.find(current => current.id === plan.drag.id); if (!item) return;
      const position = pointerPosition(event);
      item.x = (position.x * plan.room.width - plan.drag.offsetX) / plan.room.width * 100;
      item.y = (position.y * plan.room.depth - plan.drag.offsetY) / plan.room.depth * 100;
      snapDraggedItem(item); keepInside(item); renderPlan();
    } else if (plan.resize) {
      const item = plan.items.find(current => current.id === plan.resize.id); if (!item) return;
      const box = board.getBoundingClientRect(), source = plan.resize.item, handle = plan.resize.handle;
      const dx = (event.clientX - plan.resize.clientX) / box.width * plan.room.width;
      const dy = (event.clientY - plan.resize.clientY) / box.height * plan.room.depth;
      let xMm = source.x / 100 * plan.room.width, yMm = source.y / 100 * plan.room.depth, width = source.width, depth = source.depth;
      if (handle.includes("e")) width = clamp(200, source.width + dx, plan.room.width - xMm);
      if (handle.includes("s")) depth = clamp(200, source.depth + dy, plan.room.depth - yMm);
      if (handle.includes("w")) { const right = xMm + source.width; xMm = clamp(0, xMm + dx, right - 200); width = right - xMm; }
      if (handle.includes("n")) { const bottom = yMm + source.depth; yMm = clamp(0, yMm + dy, bottom - 200); depth = bottom - yMm; }
      Object.assign(item, { x: xMm / plan.room.width * 100, y: yMm / plan.room.depth * 100, width: Math.round(width / 10) * 10, depth: Math.round(depth / 10) * 10 });
      renderPlan();
    } else if (plan.rotate) {
      const item = plan.items.find(current => current.id === plan.rotate.id); if (!item) return;
      const angle = Math.atan2(event.clientY - plan.rotate.centerY, event.clientX - plan.rotate.centerX) * 180 / Math.PI;
      const rawRotation = plan.rotate.startRotation + angle - plan.rotate.startAngle;
      const alignedRotation = Math.round(rawRotation / 90) * 90;
      item.rotation = Math.abs(rawRotation - alignedRotation) <= 7 ? alignedRotation : Math.round(rawRotation);
      keepInside(item); renderPlan();
    } else if (plan.roomResize) {
      const resize = plan.roomResize;
      if (resize.mode === "width") plan.room.width = Math.round(clamp(2500, resize.width + (event.clientX - resize.clientX) / resize.box.width * resize.width, 14000) / 50) * 50;
      else plan.room.depth = Math.round(clamp(2200, resize.depth + (event.clientY - resize.clientY) / resize.box.height * resize.depth, 11000) / 50) * 50;
      plan.items.forEach(keepInside); renderPlan();
    } else if (plan.dragCamera) {
      const position = pointerPosition(event);
      plan.camera = { x: position.x * 100, y: position.y * 100, height: 1500, rotation: Math.atan2(.5 - position.y, .5 - position.x) * 180 / Math.PI };
      renderPlan();
    }
  });
  document.addEventListener("pointerup", () => {
    if (plan.rotate) {
      const item = plan.items.find(current => current.id === plan.rotate.id);
      if (item) item.rotation = ((Math.round(item.rotation) % 360) + 360) % 360;
    }
    plan.drag = null; plan.resize = null; plan.rotate = null; plan.roomResize = null; plan.dragCamera = false; plan.snapGuides = []; renderPlan();
  });

  document.addEventListener("keydown", event => {
    const editable = event.target.closest("input,textarea,select,[contenteditable='true']");
    if (event.key === "Escape") {
      closeCatalog(); hideContextMenu(); plan.selectedId = null; plan.editingId = null; plan.snapGuides = []; renderPlan();
      return;
    }
    if (editable) return;
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (modifier && key === "z") { event.preventDefault(); restoreUndo(); return; }
    if (modifier && key === "c" && selectedItem()) {
      event.preventDefault(); plan.clipboard = structuredClone(selectedItem()); plan.pasteIndex = 0; toast("Item copied"); return;
    }
    if (modifier && key === "v" && plan.clipboard) {
      event.preventDefault(); pushUndo(); plan.pasteIndex += 1;
      const clone = structuredClone(plan.clipboard); clone.id = crypto.randomUUID(); clone.x += 2.5 * plan.pasteIndex; clone.y += 2.5 * plan.pasteIndex; keepInside(clone);
      if (clone.type === "arc") clone.proposalOrder = ++plan.proposalCounter;
      plan.items.push(clone); plan.selectedId = clone.id; plan.editingId = null; renderPlan(); toast("Item pasted"); return;
    }
    if (modifier && key === "x" && selectedItem()) {
      event.preventDefault(); plan.clipboard = structuredClone(selectedItem()); plan.pasteIndex = 0; pushUndo(); removeSelected(false); toast("Item cut"); return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && plan.selectedId) { event.preventDefault(); removeSelected(); }
  });

  $$('[data-plan-add]').forEach(button => button.addEventListener("click", () => addItem(button.dataset.planAdd)));

  function updateRoomFromInputs() {
    pushUndo();
    const old = { ...plan.room }, next = { width: clamp(2500, Number($("#roomWidth").value) || old.width, 14000), depth: clamp(2200, Number($("#roomDepth").value) || old.depth, 11000) };
    plan.items.forEach(item => { const xMm = item.x / 100 * old.width, yMm = item.y / 100 * old.depth; item.x = xMm / next.width * 100; item.y = yMm / next.depth * 100; });
    plan.room = next; plan.items.forEach(keepInside); renderPlan();
  }
  $("#roomWidth").addEventListener("change", updateRoomFromInputs); $("#roomDepth").addEventListener("change", updateRoomFromInputs);
  $("#zoomOut").addEventListener("click", () => { plan.zoom = Math.max(.7, plan.zoom - .1); renderPlan(); });
  $("#zoomIn").addEventListener("click", () => { plan.zoom = Math.min(1.3, plan.zoom + .1); renderPlan(); });
  [["#floorUpload", "floor", "#floorUploadLabel"], ["#wallUpload", "wall", "#wallUploadLabel"]].forEach(([selector, key, label]) => $(selector).addEventListener("change", async event => { const file = event.target.files?.[0]; if (!file) return; plan[key] = { image: await readFile(file), name: file.name }; $(label).textContent = `Change ${key} reference`; event.target.closest(".plan-surface-reference").classList.add("has-reference"); savePlan(); }));

  async function planImage(plan = snapshot()) {
    const canvas = document.createElement("canvas"), padding = 80;
    canvas.width = 1440; canvas.height = Math.round((canvas.width - padding * 2) * plan.room.depth / plan.room.width + padding * 2);
    const context = canvas.getContext("2d"), width = canvas.width - padding * 2, height = canvas.height - padding * 2;
    context.fillStyle = "#fbfaf6"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "#e5e8df"; context.lineWidth = 1;
    for (let x = padding; x <= padding + width; x += width / 20) { context.beginPath(); context.moveTo(x, padding); context.lineTo(x, padding + height); context.stroke(); }
    for (let y = padding; y <= padding + height; y += height / 15) { context.beginPath(); context.moveTo(padding, y); context.lineTo(padding + width, y); context.stroke(); }
    context.strokeStyle = "#293129"; context.lineWidth = 8; context.strokeRect(padding, padding, width, height);
    context.fillStyle = "#293129"; context.font = "600 22px Arial"; context.fillText(`${plan.room.width} mm`, padding + width / 2 - 55, 40); context.save(); context.translate(32, padding + height / 2 + 55); context.rotate(-Math.PI / 2); context.fillText(`${plan.room.depth} mm`, 0, 0); context.restore();
    const loadPlanSymbol = item => new Promise((resolve, reject) => {
      const image = new Image();
      const source = planSymbolMarkup(item.type, item.arcConfig);
      const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
      image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Unable to draw ${item.name} on the floor plan.`)); };
      image.src = url;
    });
    for (const item of plan.items) {
      const x = padding + item.x / 100 * width, y = padding + item.y / 100 * height, itemWidth = item.width / plan.room.width * width, itemDepth = item.depth / plan.room.depth * height;
      const symbol = await loadPlanSymbol(item);
      context.save();
      context.translate(x + itemWidth / 2, y + itemDepth / 2);
      context.rotate(item.rotation * Math.PI / 180);
      context.drawImage(symbol, -itemWidth / 2, -itemDepth / 2, itemWidth, itemDepth);
      context.restore();
    }
    if (plan.camera) { const x = padding + plan.camera.x / 100 * width, y = padding + plan.camera.y / 100 * height; context.fillStyle = "#8a5d32"; context.beginPath(); context.arc(x, y, 14, 0, Math.PI * 2); context.fill(); }
    return canvas.toDataURL("image/png");
  }

  function referencePackage() {
    const references = [];
    const add = (image, role, name) => { if (image && !references.some(item => item.image === image)) references.push({ image, role, name }); };
    add(plan.floor?.image, "floor finish", plan.floor?.name || "Floor reference");
    add(plan.wall?.image, "wall finish", plan.wall?.name || "Wall reference");
    plan.items.forEach(item => add(item.referenceImage, `exact reference for ${item.name}`, item.referenceName || item.name));
    return references.slice(0, 8);
  }

  $("#generateInterior").addEventListener("click", async event => {
    if (!plan.items.length) return toast("Add at least one item to the plan");
    const button = event.currentTarget, original = button.innerHTML, status = $("#planRenderStatus");
    const proposalSelection = latestPlanArcSelection();
    const proposalItems = structuredClone(orderItems());
    const planSnapshot = snapshot();
    button.disabled = true; button.innerHTML = "Creating the interior…"; $("#planProcessing").classList.add("show");
    status.textContent = "Preparing the floor plan and furniture references…";
    status.className = "plan-render-status active";
    try {
      const references = await Promise.all(referencePackage().map(async item => ({ ...item, image: await imageSourceAsDataUrl(item.image) })));
      const payload = { operation: "plan_render", prompt: $("#planInstruction").value.trim(), outputSize: "1536x1024", planRender: { planImage: await planImage(planSnapshot), room: { width: planSnapshot.room.width, length: planSnapshot.room.depth }, items: planSnapshot.items.map(({ name, type, kind, width, depth, x, y, rotation, referenceName, arcConfig }) => ({ name, type, kind, width, depth, x, y, rotation, referenceName, upholstery: arcConfig ? `${arcConfig.fabric} ${arcConfig.colour}` : '' })), referenceImages: references.map(item => item.image), referenceManifest: references.map((item, index) => ({ imageNumber: index + 2, role: item.role, name: item.name })), camera: planSnapshot.camera } };
      const source = await blobAsDataUrl(await RenderClient.generate(payload));
      $("#interiorResultImage").src = source; $("#downloadInteriorResult").href = source; $("#downloadInteriorResult").download = `escapade-interior-${Date.now()}.webp`; $("#interiorResult").classList.add("show");
      plan.currentResultSelection = copyArcSelection(proposalSelection);
      plan.currentResultItems = proposalItems;
      plan.currentResultSource = source;
      const created = new Date();
      plan.history.unshift({ id: crypto.randomUUID().slice(0, 8), source, selection: copyArcSelection(proposalSelection), items: proposalItems, plan: planSnapshot, iso: created.toISOString(), createdAt: created.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) }); renderPlanHistory(); savePlan();
      status.textContent = "Interior created successfully."; status.className = "plan-render-status success";
      $("#interiorResult").scrollIntoView({ behavior: "smooth", block: "nearest" }); toast("Interior created from the plan");
    } catch (error) {
      const message = error.message || "Unable to create the interior.";
      status.textContent = message; status.className = "plan-render-status error";
      console.error("Create Interior failed", error);
      toast(message);
    }
    finally { button.innerHTML = original; button.disabled = plan.items.length === 0; $("#planProcessing").classList.remove("show"); }
  });
  $("#editInteriorResult").addEventListener("click", () => {
    const source = $("#interiorResultImage").src;
    if (source) window.__openRoomEditor?.(source, plan.currentResultItems || orderItems(), plan.currentResultSelection);
  });
  $("#toOrder").addEventListener("click", () => {
    const source = $("#interiorResultImage").src;
    if (source) openCommercialProposal({ configurationImage: source, selection: plan.currentResultSelection || latestPlanArcSelection(), items: plan.currentResultItems || orderItems() });
  });
  $("#planHistoryList").addEventListener("click", event => {
    const orderButton = event.target.closest("[data-plan-render-order]");
    if (orderButton) {
      const item = plan.history.find(current => current.id === orderButton.dataset.planRenderOrder);
      if (item) openCommercialProposal({ configurationImage: item.source, selection: item.selection || latestPlanArcSelection(), items: item.items || orderItems() });
      return;
    }
    const editButton = event.target.closest("[data-plan-render-edit]");
    if (editButton) {
      const item = plan.history.find(current => current.id === editButton.dataset.planRenderEdit);
      if (item) window.__openRoomEditor?.(item.source, item.items, item.selection);
      return;
    }
    const button = event.target.closest("[data-plan-render-open]");
    if (!button) return;
    const item = plan.history.find(current => current.id === button.dataset.planRenderOpen);
    if (!item) return;
    $("#renderLightboxImage").src = item.source; $("#renderLightboxImage").alt = "Interior generated from the plan"; $("#renderLightboxTitle").textContent = "Interior from plan"; $("#renderLightboxDownload").href = item.source; $("#renderLightboxDownload").download = `escapade-interior-${item.id}.webp`; $("#renderLightbox").hidden = false; $("#renderLightbox").setAttribute("aria-hidden", "false");
  });

  window.__refreshPlanArc = () => {
    plan.items.forEach(keepInside); renderPlan();
  };
  if (plan.currentResultSource) {
    $('#interiorResultImage').src = plan.currentResultSource;
    $('#downloadInteriorResult').href = plan.currentResultSource;
    $('#interiorResult').classList.add('show');
  }
  if (plan.floor) $('#floorUploadLabel').textContent = 'Change floor reference';
  if (plan.wall) $('#wallUploadLabel').textContent = 'Change wall reference';
  renderPlan(); renderPlanHistory();
}

async function startWorkspace() {
  try { workspaceData = await ProjectStore.get('workspace') || {}; }
  catch (error) { console.error('Workspace storage unavailable', error); }
  Object.assign(state, workspaceData.configuration || {});
  if (!compositions[state.model]) state.model = 0;
  const restoredMode = workspaceData.mode || 'configuration';
  setupConfigurator(); setupDrawers(); setupSaving(); setupRoomTool(); setupPlanTool();
  setMode(restoredMode);
  document.documentElement.dataset.workspaceReady = 'true';
  document.dispatchEvent(new Event('escapade-ready'));
}
startWorkspace();
