// Temperature range follows Room Design's light-scenarios template.
export function normaliseLighting(value) {
  if (!value || typeof value !== 'object') return null;
  const number = Number(value.cctK);
  return {
    cctK: Math.max(2200, Math.min(6500, Math.round((Number.isFinite(number) ? number : 3500) / 100) * 100)),
    timeOfDay: value.timeOfDay === 'night' ? 'night' : 'day',
  };
}

export function applyRoomLighting(prompt, value) {
  const lighting = normaliseLighting(value);
  if (!lighting) return prompt;
  const preserved = prompt
    .replaceAll('architecture, lighting, materials', 'architecture, materials')
    .replaceAll(", or change the room's lighting", '')
    .replaceAll('room architecture and lighting.', 'room architecture.');
  return [
    preserved,
    'SELECTED LIGHTING SCENARIO: Apply the following lighting to the entire room, including the inserted or replacement furniture. This lighting instruction overrides instructions to preserve the original illumination only.',
    `Set the emitted light colour temperature to ${lighting.cctK} K.`,
    lighting.timeOfDay === 'night'
      ? 'Create a true night-time interior: dark exterior through the existing windows, no daylight, no sunlight or sun patches. Illuminate the room with plausible soft interior lighting at the selected colour temperature; keep the furniture legible and naturally exposed.'
      : 'Create a daytime interior with natural daylight through the existing windows. Combine the daylight naturally with the selected emitted-light colour temperature. Keep the scene recognisably daytime, even at a warm colour temperature.',
    'Change illumination, exposure, realistic shadows and reflections only, in addition to the requested furniture edit and light decorative styling. Preserve the exact architecture, geometry, camera, object positions and material identity. The selected fabric keeps its intrinsic hue, weave and texture while responding naturally to the light; never simulate a colour-temperature change by recolouring the upholstery. Do not add new windows or lighting fixtures. No people, text, labels or watermark.',
  ].join('\n');
}

export function lightingOnlyPrompt(value, brief) {
  const lighting = normaliseLighting(value) || { cctK: 3500, timeOfDay: 'day' };
  return [
    'Image 1 is the original room. Edit only its lighting, exposure, shadows and reflections.',
    `Set the emitted light colour temperature to ${lighting.cctK} K.`,
    lighting.timeOfDay === 'night'
      ? 'Create a true night-time interior: dark exterior through existing windows, no daylight or sunlight. Use plausible soft interior lighting; keep furniture legible and naturally exposed.'
      : 'Create a daytime interior with natural daylight through the existing windows, combined naturally with the selected emitted-light colour temperature.',
    'Preserve every existing furniture item, exact shape, modules, upholstery colour and texture, all decor, walls, floor, windows, room geometry, camera and framing. Do not add, replace, move or remove any furniture, decor or lighting fixtures. Change illumination only, never recolour the intrinsic materials. No people, text, logos or watermarks.',
    brief ? `Additional lighting direction: ${String(brief).replace(/\0/g, '').trim().slice(0, 800)}. Apply only instructions about lighting; preserve all objects and room geometry.` : '',
  ].filter(Boolean).join('\n');
}
