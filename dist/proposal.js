const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const colourHex = {
  Anthracite: "#353432", Brown: "#49342a", Carbon: "#252625", Canyon: "#a9694d",
  Chocolat: "#3c241d", Cognac: "#a76b3f", Fjord: "#5f7d7d", Forest: "#405a45",
  Grege: "#a69888", Grey: "#8e8b86", Khaki: "#807b5b", Mahagony: "#714138",
  Marine: "#354b60", Naturel: "#c9baa3", Offwhite: "#e6e0d5", Olive: "#72724e",
  Sand: "#c8b18e", Silver: "#b1b2af", Smoke: "#756f68", White: "#eeeae2",
};

async function readProposal() {
  const id = new URLSearchParams(location.search).get("id");
  try {
    const durable = await ProjectStore.get(id ? `proposal:${id}` : 'latestProposal');
    if (durable) return durable;
    const stored = id ? localStorage.getItem(`escapadeArcProposal:${id}`) : null;
    return JSON.parse(stored || localStorage.getItem("escapadeArcLatestProposal") || "null");
  } catch {
    return null;
  }
}

function money(value) {
  if (value == null || !Number.isFinite(Number(value))) return "Price on request";
  return new Intl.NumberFormat("en-IE", {
    style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(Number(value));
}

function titleSize(proposal) {
  if (proposal.mode === "dual") return `${proposal.width} × ${proposal.widthRight} cm`;
  return proposal.size || `${proposal.width} cm`;
}

function pocketLabel(proposal) {
  if (!proposal.pocket || proposal.pocket === "None") return "None";
  return `${proposal.pocket} armrest`;
}

function setText(name, value) {
  $$(`[data-text="${name}"]`).forEach(node => { node.textContent = value; });
}

function setImage(name, source, fallback) {
  $$(`[data-proposal-image="${name}"]`).forEach(image => {
    image.src = source || fallback;
    image.addEventListener("error", () => {
      if (fallback && image.src !== new URL(fallback, location.href).href) image.src = fallback;
    }, { once: true });
  });
}

function fabricTextureFor(proposal, colour) {
  if (proposal.fabric === 'Eloa') return `assets/fabric-eloa-${colour.toLowerCase()}.png`;
  if (proposal.fabric === "Avela") {
    const suffix = colour === "Brown" ? "" : `-${colour.toLowerCase()}`;
    return `assets/fabric-avela${suffix}.png`;
  }
  return `assets/fabric-${String(proposal.fabric || "avela").toLowerCase()}.png`;
}

function renderSwatches(proposal, root = document) {
  const swatches = root.querySelector('.proposal-swatches');
  if (!swatches) return;
  const colours = Array.isArray(proposal.fabricColours) && proposal.fabricColours.length ? proposal.fabricColours : [proposal.colour];
  swatches.innerHTML = colours.map(colour => {
    const active = colour === proposal.colour;
    const texture = fabricTextureFor(proposal, colour);
    const blend = ['Avela', 'Eloa'].includes(proposal.fabric) ? "normal" : "color";
    return `<span class="proposal-swatch${active ? " active" : ""}"><i style="--colour:${colourHex[colour] || proposal.colourHex || "#7d756c"};--texture:url('${texture}');--blend:${blend}"></i><span>${colour}</span></span>`;
  }).join("");
}

function renderModelPages(proposal, root) {
  const family = proposal.family || 'Arc';
  const info = window.ESCAPADE_MODEL_DETAILS?.[family];
  if (!info) return;
  const quality = document.createElement('div'); quality.innerHTML = info.quality;
  const designer = document.createElement('div'); designer.innerHTML = info.designer;
  const construction = root.querySelector('.construction-page');
  if (construction) {
    construction.classList.add('model-construction-page');
    construction.querySelector('.page-title h2').textContent = 'Design, comfort and craftsmanship.';
    construction.querySelector('.construction-grid')?.remove();
    construction.querySelector('.construction-photo')?.remove();
    const columns = document.createElement('div'); columns.className = 'model-construction-columns';
    for (const heading of quality.querySelectorAll('h3')) {
      const section = document.createElement('section');
      section.append(heading.cloneNode(true), heading.nextElementSibling.cloneNode(true));
      if (heading.nextElementSibling.nextElementSibling?.tagName === 'P') section.append(heading.nextElementSibling.nextElementSibling.cloneNode(true));
      columns.append(section);
    }
    construction.querySelector('.page-footer').before(columns);
  }
  const designerPage = root.querySelector('.designer-page');
  if (designerPage) {
    designerPage.querySelector('.page-title small').textContent = `The mind behind ${family}`;
    designerPage.querySelector('.page-title h2').textContent = designer.querySelector('h2').textContent;
    const photo = designer.querySelector('img');
    const target = designerPage.querySelector('.designer-layout img');
    target.src = photo.getAttribute('src'); target.alt = photo.alt;
    const paragraphs = [...designer.querySelectorAll('p')];
    const statement = document.createElement('div'); statement.className = 'designer-statement';
    statement.textContent = paragraphs[1].textContent;
    designerPage.querySelector('.designer-layout blockquote').replaceWith(statement);
    designerPage.querySelector('.designer-layout > p').textContent = [paragraphs[0], ...paragraphs.slice(2)].map(p => p.textContent).join(' ');
  }
  const heritage = root.querySelector('.heritage-page');
  if (heritage) {
    heritage.classList.add('model-quality-page');
    heritage.querySelector('.page-title small').textContent = 'Made in Belgium';
    heritage.querySelector('.page-title h2').textContent = 'Quality & warranty.';
    heritage.querySelector('.page-title p')?.remove();
    heritage.querySelector('.heritage-stats')?.remove();
    heritage.querySelector('.heritage-points')?.remove();
    const content = document.createElement('div'); content.className = 'model-quality-content';
    for (const child of quality.children) {
      if (child.tagName === 'H3') break;
      if (child.tagName === 'P') content.append(child.cloneNode(true));
    }
    heritage.querySelector('.page-footer').before(content);
    const image = heritage.querySelector('.heritage-photo img');
    image.src = proposal.images?.find(src => /_detail/.test(src)) || proposal.primaryImage;
    image.alt = `${family} upholstery and craftsmanship`;
  }
  root.querySelector('.personalisation-page')?.classList.add('model-personalisation-page');
  root.querySelectorAll('.personalisation-grid article p').forEach(p => { p.textContent = p.textContent.replaceAll('Arc', family); });
  const upholsteryHeading = root.querySelector('.upholstery-heading > div:nth-child(2) > span');
  if (upholsteryHeading) upholsteryHeading.textContent = `${family} / Personal configuration / Upholstery`;
  root.querySelectorAll('img[alt*="Arc"]').forEach(img => { img.alt = img.alt.replaceAll('Arc', family); });
}

function renderProposal(proposal, root = document) {
  const $ = selector => root.querySelector(selector);
  const $$ = selector => [...root.querySelectorAll(selector)];
  const setText = (name,value) => $$(`[data-text="${name}"]`).forEach(node => { node.textContent = value; });
  const setImage = (name,source,fallback) => $$(`[data-proposal-image="${name}"]`).forEach(image => {
    image.src = source || fallback || 'assets/product-reference-pending.svg';
    image.addEventListener('error', () => { image.src = fallback || 'assets/product-reference-pending.svg'; }, { once: true });
  });
  const size = titleSize(proposal);
  const price = money(proposal.price);
  const pocket = pocketLabel(proposal);
  const signature = proposal.embroidery || "None";
  const family = proposal.family || 'Arc';
  const itemName = family === proposal.model ? family : `${family} · ${proposal.model || 'Furniture'}`;
  const coverModel = String(proposal.model || "Sofa").replace("Sofa + ", "").toUpperCase();
  const date = proposal.date || new Date(proposal.createdAt || Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const planWidth = Math.round(Number(proposal.dimensions?.width || proposal.width * 10) / 10);
  const planDepth = Math.round(Number(proposal.dimensions?.depth || 1070) / 10);
  const images = Array.isArray(proposal.images) ? proposal.images.filter(Boolean) : [];
  const imageFallback = family === 'Arc' ? 'assets/arc-perspective.png' : 'assets/product-reference-pending.svg';
  const primary = proposal.primaryImage || images[0] || imageFallback;
  const detail = images.find((source, index) => index >= 3 && /detail|arc_sofa_detail/i.test(source)) || images[3] || primary;
  const alternatives = [...images.slice(1), primary];
  const configurationParts = [proposal.model, size, `${proposal.fabric} ${proposal.colour}`, `Pocket: ${pocket}`];
  if (proposal.embroidery) configurationParts.push(`Signature: ${proposal.embroidery}`);

  if (root === document) document.title = `Escapade — ${family} — ${size}`;
  setText("cover-title", `${family.toUpperCase()} / ${coverModel} / ${size}`);
  $('.cover-copy h1')?.replaceChildren(document.createTextNode(family.toUpperCase()));
  setText("fabric-colour", proposal.fabric ? `${proposal.fabric} ${proposal.colour}` : 'Material to be confirmed');
  setText("pocket-inline", `Side pocket: ${pocket}`);
  setText("date-upper", date.toUpperCase());
  setText("configuration-chip", `${family} / ${proposal.model}`);
  setText("model", itemName);
  setText("size-label", proposal.mode === "dual" ? "Plan size" : proposal.mode === "none" ? "Size" : "Width");
  setText("size-value", size);
  setText("upholstery", proposal.fabric ? `${proposal.fabric} / ${proposal.colour}` : 'To be confirmed');
  setText("pocket", pocket);
  setText("signature", signature);
  setText("price-category", proposal.priceCategory || (proposal.fabric ? 'B' : 'Not specified'));
  setText("price", price);
  setText("plan-size", `${planWidth} × ${planDepth} cm`);
  setText("drawing-caption", `${proposal.model} · ${size} · technical dimensions`);
  setText("fabric", proposal.fabric || "Avela");
  setText("colour", proposal.colour || "Brown");
  setText("summary-item", itemName);
  setText("summary-configuration", configurationParts.join(" / "));
  setText("signature-description", proposal.embroidery
    ? `${pocket} with the personal signature “${proposal.embroidery}”.`
    : proposal.pocket && proposal.pocket !== "None"
      ? `${pocket}, selected without a personal monogram.`
      : "No side pocket or personal monogram is included in this configuration.");

  const signatureFact = $(".signature-fact");
  if (signatureFact) signatureFact.hidden = !proposal.embroidery;
  setImage("primary", primary, imageFallback);
  setImage("configuration", proposal.configurationImage || primary, primary);
  $$('[data-proposal-image="configuration"]').forEach(image => image.classList.toggle("is-room-render", Boolean(proposal.configurationImage)));
  setImage("drawing", proposal.dimensionDrawing, primary);
  setImage("detail", detail, primary);
  [1, 2, 3, 4].forEach((slot, index) => setImage(`gallery-${slot}`, alternatives[index] || primary, primary));
  renderSwatches(proposal, root);
  const isArc = family === 'Arc';
  if (!isArc) {
    $$('.page-header > span').forEach(node => { node.textContent = `${family} / Personal configuration`; });
    $('.configuration-page .page-title p')?.replaceChildren(document.createTextNode('Your selected model, configuration, upholstery and price.'));
    const facts = $('.dimensions-copy dl');
    if (facts) {
      facts.replaceChildren();
      for (const [label,value] of [['Width', `${planWidth} cm`], ['Depth', `${planDepth} cm`], ...(proposal.dimensions?.height ? [['Height',`${proposal.dimensions.height / 10} cm`]] : [])]) {
        const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent=label; dd.textContent=value; row.append(dt,dd); facts.append(row);
      }
    }
    $('.dimensions-copy > p')?.replaceChildren(document.createTextNode(proposal.sourceModel ? 'Dimensions and prices are taken from the Escapade CEE price list.' : 'Footprint selected in the room plan. Product specifications and pricing are to be confirmed.'));
    $$('.configuration-facts > div').forEach(row => { if (['Side pocket','Personal signature'].includes(row.querySelector('dt')?.textContent) && (!proposal.pocket || proposal.pocket === 'None')) row.hidden = true; });
  }
  renderModelPages(proposal, root);
  $$('img[alt*="Arc"]').forEach(image => { image.alt = image.alt.replaceAll('Arc', family); });
}

function renderOrder(proposal) {
  const items = proposal.items?.length ? proposal.items : [{ ...proposal, quantity: 1 }];
  const configurationTemplate = $('#proposal-configuration').cloneNode(true);
  const dimensionsTemplate = $('#proposal-dimensions').cloneNode(true);
  const profileSelectors = ['#proposal-upholstery', '#proposal-construction', '#proposal-designer', '#proposal-personalisation', '#proposal-heritage'];
  const profileTemplates = profileSelectors.map(selector => $(selector).cloneNode(true));
  renderProposal(proposal);
  const detailKey = item => JSON.stringify([item.family,item.model,item.size,item.fabric,item.colour,item.pocket,item.embroidery,item.price]);
  const shownDetails = new Set([detailKey(proposal)]);
  for (const item of items) {
    if (shownDetails.has(detailKey(item))) continue;
    shownDetails.add(detailKey(item));
    const wrapper = document.createElement('div');
    const config = configurationTemplate.cloneNode(true), dimensions = dimensionsTemplate.cloneNode(true);
    wrapper.append(config, dimensions);
    wrapper.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    renderProposal(item, wrapper);
    $('#proposal-summary').before(...wrapper.children);
  }
  const hasProfile = item => (item.family || 'Arc') === 'Arc' || Boolean(window.ESCAPADE_MODEL_DETAILS?.[item.family]);
  if (!hasProfile(proposal)) {
    ['#proposal-construction','#proposal-designer','#proposal-personalisation','#proposal-upholstery'].forEach(selector => $(selector)?.remove());
  }
  // Include each collection's full model information once, also in mixed orders.
  const shownProfiles = new Set([proposal.family || 'Arc']);
  for (const item of items) {
    const family = item.family || 'Arc';
    if (!hasProfile(item) || shownProfiles.has(family)) continue;
    shownProfiles.add(family);
    const wrapper = document.createElement('div');
    wrapper.append(...profileTemplates.map(template => template.cloneNode(true)));
    wrapper.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    renderProposal(item, wrapper);
    $('#proposal-summary').before(...wrapper.children);
  }
  const summary = $('#proposal-summary'), template = summary.cloneNode(true);
  const groups = [];
  for (const item of items) {
    const key = JSON.stringify([item.family,item.model,item.size,item.fabric,item.colour,item.pocket,item.embroidery,item.price]);
    const group = groups.find(entry => entry.key === key);
    if (group) group.quantity += item.quantity || 1;
    else groups.push({ ...item, key, quantity: item.quantity || 1 });
  }
  const complete = groups.every(item => Number.isFinite(item.price));
  const knownTotal = groups.reduce((sum,item) => sum + (Number.isFinite(item.price) ? Math.round(item.price * 100) * item.quantity : 0), 0) / 100;
  for (let offset=0; offset < groups.length; offset+=6) {
    const page = offset === 0 ? summary : template.cloneNode(true);
    if (offset) { page.removeAttribute('id'); summary.parentNode.append(page); }
    page.querySelector('.page-title h2').textContent = 'Your selected furniture.';
    page.querySelector('.summary-table').replaceChildren();
    const table = page.querySelector('.summary-table');
    const head = document.createElement('div'); head.className='summary-head';
    ['Item','Configuration','Qty','Unit price','Amount'].forEach(text => { const span=document.createElement('span'); span.textContent=text; head.append(span); }); table.append(head);
    for (const item of groups.slice(offset,offset+6)) {
      const row=document.createElement('div'); row.className='summary-row';
      const values=[item.family === item.model ? item.family : `${item.family || 'Arc'} · ${item.model}`, [item.size,item.fabric && `${item.fabric} ${item.colour}`,item.pocket && item.pocket !== 'None' && `Pocket: ${item.pocket}`, item.embroidery && `Signature: ${item.embroidery}`].filter(Boolean).join(' / '), item.quantity, money(item.price), money(Number.isFinite(item.price) ? Math.round(item.price*100)*item.quantity/100 : null)];
      values.forEach(value => { const span=document.createElement('span'); span.textContent=value; row.append(span); }); table.append(row);
    }
    const lastPage = offset + 6 >= groups.length;
    const total=document.createElement('div'); total.className='summary-total';
    const label=document.createElement('small'), value=document.createElement('strong');
    label.textContent=lastPage ? complete ? 'Total' : 'Priced items subtotal' : 'Continued on next page';
    value.textContent=lastPage ? money(knownTotal) : '';
    total.append(label,value); table.append(total);
    if (!complete && lastPage) { const note=document.createElement('p'); note.textContent='Items marked Price on request are not included in this subtotal. The final total is subject to confirmation.'; note.className='order-price-note'; table.append(note); }
    if (!lastPage) page.querySelector('.summary-notes').hidden=true;
  }
}

readProposal().then(proposal => {
  if (!proposal) { $('#proposalDocument').hidden = true; $('#proposalError').hidden=false; }
  else { $('#proposalError')?.remove(); renderOrder(proposal); }
}).catch(error => { console.error(error); $('#proposalDocument').hidden=true; $('#proposalError').hidden=false; });

$("#printProposal").addEventListener("click", () => window.print());
