import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applyRoomLighting, lightingOnlyPrompt } from './lighting-scenario.mjs';
import { configuredApiKey } from './api-credential.mjs';
import { createRenderJobsHandler } from './render-jobs.mjs';

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const staticRoot = join(projectRoot, "dist");

function loadEnvFile(path) {
  if (!path || !existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1] in process.env) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}

if (!process.env.CREDENTIALS_DIRECTORY) {
  [process.env.ROOM_DESIGN_ENV_FILE, join(projectRoot, ".env.local")].forEach(loadEnvFile);
}

const apiKey = configuredApiKey();
const imageModel = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.5-sunburst";
const publicEngineName = "Nor Image Generation";
const port = Number(process.env.PORT || 4173);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".pdf": "application/pdf",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(data));
}

function readJson(request) {
  return new Promise((resolveBody, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", chunk => {
      body += chunk;
      if (body.length > 50 * 1024 * 1024) {
        reject(new Error("Request is too large."));
        request.destroy();
      }
    });
    request.on("end", () => {
      try { resolveBody(JSON.parse(body || "{}")); }
      catch { reject(new Error("Invalid JSON request.")); }
    });
    request.on("error", reject);
  });
}

function dataUrlToBlob(value, label) {
  const match = String(value || "").match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!match) throw new Error(`${label} must be a PNG, JPEG or WebP image.`);
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 25 * 1024 * 1024) throw new Error(`${label} has an invalid size.`);
  const extension = match[1].split("/")[1].replace("jpeg", "jpg");
  return { blob: new Blob([bytes], { type: match[1] }), filename: `${label.toLowerCase().replace(/\s+/g, "-")}.${extension}` };
}

function pointDescription(point) {
  return `The marker centre is at ${Math.round(point.x)}% from the left and ${Math.round(point.y)}% from the top.`;
}

function appendUserPrompt(prompt, value) {
  const direction = String(value || "").replace(/\0/g, "").trim().slice(0, 800);
  if (!direction) return prompt;
  return `${prompt}\nAdditional user direction: ${direction}\nApply this direction only where it does not conflict with preserving the selected furniture reference and the room geometry. Never add people.`;
}

function furniturePromptFor(operation, point, userPrompt) {
  if (operation === "replace") return appendUserPrompt([
    "Use image 1 as the clean finished interior to preserve.",
    "Image 2 is the same interior with a temporary crosshair marker. Identify the complete semantic object containing the marker centre; the marker must not appear in the result.",
    "Replace only that selected object: sofa under the marker.",
    "Image 3 is the exact furniture reference to place instead of the selected object.",
    "Reproduce the furniture from image 3 faithfully: preserve its exact number of modules, silhouette, proportions, upholstery, seams, legs, colour, and distinctive details.",
    pointDescription(point),
    "Do not add a second item. The reference furniture must occupy the position of the selected existing object only, with believable scale, perspective, contact shadows, and lighting.",
    "Preserve all other furniture, décor, architecture, lighting, materials and composition as closely as possible.",
    "Add only a light finishing touch near the edited furniture: a casually draped throw, one or two tasteful cushions, a small book or ceramic object, and a discreet plant where space allows. Keep the exact sofa modules and silhouette visible; do not add large furniture, clutter or people, or change the room's lighting.",
    "Keep the original image dimensions and camera framing exactly unchanged. No people, no text, no logos, no watermark.",
  ].join("\n"), userPrompt);
  return appendUserPrompt([
    "Use image 1 as the clean completed interior to preserve.",
    "Image 2 is the same interior with a temporary crosshair marker. The marker centre is the insertion location and must not appear in the result.",
    "Use image 3 as the exact furniture reference. Add that specific furniture item naturally at the marked location.",
    pointDescription(point),
    "Match perspective, scale, lighting, material realism and contact shadows. Preserve the rest of the room as closely as possible.",
    "Lightly style the edited area with a soft throw, restrained cushions, a small ceramic object or book, and subtle greenery where space allows. Preserve the sofa silhouette, existing furniture, room architecture and lighting. No clutter or people.",
    "Keep the original image dimensions and camera framing exactly unchanged. No people, no text, no logos, no watermark.",
  ].join("\n"), userPrompt);
}

function promptForPlan(planRender, userPrompt) {
  const room = planRender.room || {};
  const items = Array.isArray(planRender.items) ? planRender.items.slice(0, 40) : [];
  const neutralFurniture = {
    armchair: "a stylish contemporary lounge armchair with a clearly visible upholstered seat, supportive backrest and two armrests; elegant residential proportions; never a cube, stool or schematic block",
    chair: "a refined contemporary dining chair with a real seat, backrest and slender legs; comfortable residential proportions; never a cube or plan symbol",
    ottoman: "a softly upholstered contemporary ottoman or pouf with rounded, realistic furniture detailing",
    "dining-table": "a restrained contemporary dining table with a slim tabletop and structurally plausible legs or pedestal",
    "coffee-table": "an elegant low contemporary coffee table with a thin top and refined base",
    rug: "a premium low-pile area rug with subtle texture and a clean neutral finish",
    bed: "a contemporary upholstered bed with a full mattress, soft headboard, bedding and pillows",
    cabinet: "a refined contemporary storage cabinet with realistic doors, joins and a discreet base",
    plant: "a natural indoor plant with believable leaves in a simple contemporary planter",
  };
  const itemBrief = items.map((item, index) => {
    const type = item.type || item.kind || "furniture";
    const appearance = item.referenceName
      ? `match its supplied visual reference exactly (${item.referenceName})`
      : neutralFurniture[type] || `choose a neutral, stylish and contemporary real-world ${item.name || item.kind || "furniture item"}`;
    return `${index + 1}. ${item.name || item.kind || "Furniture"}: ${Math.round(item.width || 0)} × ${Math.round(item.depth || 0)} mm; plan position ${Math.round(item.x || 0)}% from the left and ${Math.round(item.y || 0)}% from the top; rotation ${Math.round(item.rotation || 0)} degrees; appearance: ${appearance}; upholstery: ${String(item.upholstery || 'neutral premium materials').slice(0,100)}.`;
  }).join("\n");
  const references = Array.isArray(planRender.referenceManifest) ? planRender.referenceManifest.slice(0, 8).map(item => `Image ${Math.round(item.imageNumber || 0)}: ${item.role || "visual reference"}${item.name ? ` (${item.name})` : ""}.`).join("\n") : "";
  const camera = planRender.camera
    ? `Use the camera marker only as a ground-plan location and horizontal viewing direction: place the lens at human eye height, ${Math.round(planRender.camera.height || 1500)} mm above the floor, at plan coordinates ${Math.round(planRender.camera.x || 0)}% from the left and ${Math.round(planRender.camera.y || 0)}% from the top, facing azimuth ${Math.round(planRender.camera.rotation || 0)} degrees. Keep the lens level and facing horizontally into the room.`
    : "Choose a natural human eye-level camera approximately 1500 mm above the floor, with a level horizontal view into the room.";
  const direction = String(userPrompt || "").replace(/\0/g, "").trim().slice(0, 1000);
  return [
    "Image 1 is only an authoritative technical floor plan. Convert it into one photorealistic interior photograph seen from normal human standing eye level.",
    `The room is ${Math.round(room.width || 6000)} × ${Math.round(room.length || 4500)} mm. Preserve these proportions, circulation paths, relative item positions, orientations and sizes.`,
    "The plan is the source of truth only for footprint, position, orientation and size. Its coloured icons are abstract diagram symbols, not appearance references. Never reproduce their blocky shapes, colours, outlines, top-view graphics or cube-like geometry in the final furniture.",
    "Do not add large furniture absent from the plan and do not remove planned items. When an item has no supplied visual reference, realise it as neutral, stylish, contemporary residential furniture with believable construction, materials and proportions.",
    "Make the room gently lived-in with a little styling: a casually draped throw, a few textured cushions, books, simple ceramics, and one or two discreet indoor plants where circulation space permits. These are small styling accents, not extra furniture. Keep planned furniture, upholstery, exact silhouettes, proportions and positions clearly visible. Avoid clutter, excessive staging, people and pets.",
    itemBrief,
    references || "Use furniture appropriate to the listed categories and dimensions.",
    "Subsequent images are mandatory visual references. Furniture references define exact silhouette, modules, upholstery, seams, colour and distinctive details; floor and wall references define only their corresponding surface finish.",
    camera,
    "CAMERA REQUIREMENT: the final image must be photographed at human eye level with a level lens. No overhead view, no bird's-eye view, no top-down view, no high-angle view, no isometric view and no ceiling-mounted camera. Do not show the technical plan itself.",
    direction || "Use a calm premium residential interior with light walls, natural wood flooring and daylight.",
    "Keep all objects proportional to the room. Match realistic perspective, lighting, material response and contact shadows. No people, no text, no logos, no watermark.",
  ].filter(Boolean).join("\n");
}

async function renderForm(form) {
  const upstream = await fetch("https://api.openai.com/v1/images/edits", {
    method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: form,
    signal: AbortSignal.timeout(15 * 60 * 1000),
  });
  const result = await upstream.json();
  if (!upstream.ok) {
    console.error(`[${publicEngineName}] provider request failed`, { status: upstream.status, code: result?.error?.code || "unknown" });
    throw new Error(`${publicEngineName} could not complete the render. Please try again.`);
  }
  const base64 = result?.data?.[0]?.b64_json;
  if (!base64) throw new Error(`${publicEngineName} returned no image. Please try again.`);
  return Buffer.from(base64, "base64");
}

async function renderImage(body) {
  if (!apiKey) throw new Error(`${publicEngineName} is temporarily unavailable.`);
  const operation = body.operation === "replace" ? "replace" : body.operation === "place" ? "place" : body.operation === "plan_render" ? "plan_render" : null;
  const outputSize = ["1536x1024", "1024x1536", "1024x1024"].includes(body.outputSize) ? body.outputSize : "1536x1024";
  if (body.operation === 'lighting') {
    const room = dataUrlToBlob(body.roomImage, 'Room image');
    const form = new FormData();
    form.set('model', imageModel);
    form.set('prompt', lightingOnlyPrompt(body.lighting, body.userPrompt));
    form.append('image[]', room.blob, room.filename);
    form.set('size', outputSize);
    form.set('quality', 'medium');
    form.set('output_format', 'webp');
    return renderForm(form);
  }
  if (operation === "plan_render") {
    const planRender = body.planRender;
    if (!planRender?.planImage || !Array.isArray(planRender.items) || !planRender.items.length) throw new Error("Add at least one item to a valid floor plan.");
    const planImage = dataUrlToBlob(planRender.planImage, "Floor plan");
    const references = (Array.isArray(planRender.referenceImages) ? planRender.referenceImages : []).slice(0, 8).map((source, index) => dataUrlToBlob(source, `Plan reference ${index + 1}`));
    const form = new FormData();
    form.set("model", imageModel);
    form.set("prompt", promptForPlan(planRender, body.prompt));
    form.append("image[]", planImage.blob, planImage.filename);
    references.forEach(reference => form.append("image[]", reference.blob, reference.filename));
    form.set("size", outputSize);
    form.set("quality", "medium");
    form.set("output_format", "webp");
    return renderForm(form);
  }
  const point = body.pointEdit;
  if (!operation || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error("Choose Add or Replace and set a valid point.");

  const room = dataUrlToBlob(body.roomImage, "Room image");
  const marked = dataUrlToBlob(point.markedImage, "Marked room image");
  const reference = dataUrlToBlob(body.referenceImage, "Product reference image");
  const form = new FormData();
  form.set("model", imageModel);
  form.set("prompt", applyRoomLighting(furniturePromptFor(operation, point, body.userPrompt), body.lighting));
  form.append("image[]", room.blob, room.filename);
  form.append("image[]", marked.blob, marked.filename);
  form.append("image[]", reference.blob, reference.filename);
  form.set("size", outputSize);
  form.set("quality", "medium");
  form.set("output_format", "webp");

  return renderForm(form);
}

// Keep the old endpoint compatible with pages opened before this update.
async function generateImage(request, response) {
  if (!apiKey) return sendJson(response, 503, { error: `${publicEngineName} is temporarily unavailable.` });
  try {
    const image = await renderImage(await readJson(request));
    response.writeHead(200, { "Content-Type": "image/webp", "Cache-Control": "no-store", "Content-Length": image.length });
    response.end(image);
  } catch (error) {
    console.error(`[${publicEngineName}] legacy render failed`, { name: error.name });
    const message = error instanceof Error ? error.message : "";
    const safeInputError = /^(Request is too large\.|Invalid JSON request\.|Add at least one item|Choose Add or Replace|.+ must be a PNG, JPEG or WebP image\.|.+ has an invalid size\.)/.test(message);
    sendJson(response, safeInputError ? 400 : 502, { error: safeInputError ? message : `${publicEngineName} could not complete the render. Please try again.` });
  }
}

const handleRenderJobs = createRenderJobsHandler({ render: renderImage, readBody: readJson });

async function serveStatic(request, response, pathname) {
  const relative = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  const filePath = resolve(staticRoot, normalize(relative));
  if (filePath !== staticRoot && !filePath.startsWith(`${staticRoot}/`)) return sendJson(response, 403, { error: "Forbidden." });
  try {
    const data = await readFile(filePath);
    response.writeHead(200, { "Content-Type": MIME_TYPES[extname(filePath).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
    response.end(request.method === "HEAD" ? undefined : data);
  } catch {
    sendJson(response, 404, { error: "Not found." });
  }
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "127.0.0.1"}`);
  if (request.method === "GET" && url.pathname === "/api/health") {
    return sendJson(response, 200, { ok: true, apiConfigured: Boolean(apiKey), model: publicEngineName });
  }
  if (await handleRenderJobs(request, response, url.pathname)) return;
  if (request.method === "POST" && url.pathname === "/api/generate") return generateImage(request, response);
  if (request.method === "GET" || request.method === "HEAD") return serveStatic(request, response, url.pathname);
  sendJson(response, 405, { error: "Method not allowed." });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Escapade preview: http://127.0.0.1:${port}`);
  console.log(`${publicEngineName}; API configured: ${Boolean(apiKey)}`);
});
