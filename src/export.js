import { zipSync, strToU8 } from 'fflate';
import { BED } from './defaults.js';

// Parts here are plain data: { name, kind, body: {pos, tri}, accent, place, box }.

const num = v => { const s = v.toFixed(4); return s.includes('.') ? s.replace(/\.?0+$/, '').replace(/^-0$/, '0') : s; };
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function meshXml({ pos, tri }) {
  const out = ['<mesh><vertices>'];
  for (let i = 0; i < pos.length; i += 3) out.push(`<vertex x="${num(pos[i])}" y="${num(pos[i + 1])}" z="${num(pos[i + 2])}"/>`);
  out.push('</vertices><triangles>');
  for (let i = 0; i < tri.length; i += 3) out.push(`<triangle v1="${tri[i]}" v2="${tri[i + 1]}" v3="${tri[i + 2]}"/>`);
  out.push('</triangles></mesh>');
  return out.join('');
}

// Bambu Studio lays plates out on a grid with a gap of 1/5 of the bed.
export function plateOffset(i, count) {
  const cols = Math.ceil(Math.sqrt(count));
  return [(i % cols) * BED.x * 1.2, -Math.floor(i / cols) * BED.y * 1.2];
}

function placement(part, plates) {
  const { rot, x, y, plate } = part.place, { min, max } = part.box, [ox, oy] = plateOffset(plate, plates);
  return rot === 90
    ? { m: [0, 1, 0, -1, 0, 0, 0, 0, 1], t: [ox + x + max[1], oy + y - min[0], -min[2]] }
    : { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [ox + x - min[0], oy + y - min[1], -min[2]] };
}

// Pass `plate` to export just that plate, positioned ready to print.
export function build3MF(design, { title = 'Picture frame', bodyColor, accentColor, plate = null }) {
  if (plate !== null) design = { plates: 1, parts: design.parts.filter(q => q.place.plate === plate).map(q => ({ ...q, place: { ...q.place, plate: 0 } })) };
  const objects = [], items = [], cfg = [], plateItems = Array.from({ length: design.plates }, () => []);
  let id = 2;
  for (const part of design.parts) {
    const meshes = [{ m: part.body, name: part.name, ext: 1 }];
    if (part.accent) meshes.push({ m: part.accent, name: `${part.name} ornament`, ext: 2 });
    for (const q of meshes) {
      q.id = id++;
      objects.push(`<object id="${q.id}" type="model" name="${esc(q.name)}" pid="1" pindex="${q.ext - 1}">${meshXml(q.m)}</object>`);
    }
    const oid = id++;
    objects.push(`<object id="${oid}" type="model" name="${esc(part.name)}"><components>${meshes.map(q => `<component objectid="${q.id}"/>`).join('')}</components></object>`);
    const { m, t } = placement(part, design.plates);
    items.push(`<item objectid="${oid}" transform="${[...m, ...t].map(num).join(' ')}" printable="1"/>`);
    plateItems[part.place.plate].push(oid);
    cfg.push(`<object id="${oid}"><metadata key="name" value="${esc(part.name)}"/><metadata key="extruder" value="1"/>${meshes.map(q =>
      `<part id="${q.id}" subtype="normal_part"><metadata key="name" value="${esc(q.name)}"/><metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/><metadata key="extruder" value="${q.ext}"/></part>`).join('')}</object>`);
  }
  const plates = plateItems.map((list, i) => `<plate><metadata key="plater_id" value="${i + 1}"/><metadata key="plater_name" value=""/><metadata key="locked" value="false"/>${list.map(o =>
    `<model_instance><metadata key="object_id" value="${o}"/><metadata key="instance_id" value="0"/></model_instance>`).join('')}</plate>`);
  const hex = c => (c || '#808080').toUpperCase() + 'FF';
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const files = {
    '[Content_Types].xml': `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
    '3D/3dmodel.model': `${head}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(title)}</metadata><metadata name="Application">Framer</metadata><resources><basematerials id="1"><base name="Frame" displaycolor="${hex(bodyColor)}"/><base name="Ornament" displaycolor="${hex(accentColor)}"/></basematerials>${objects.join('')}</resources><build>${items.join('')}</build></model>`,
    'Metadata/model_settings.config': `${head}<config>${cfg.join('')}${plates.join('')}</config>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6 });
}

export function buildSTL({ pos, tri }) {
  const n = tri.length / 3, buf = new ArrayBuffer(84 + n * 50), v = new DataView(buf);
  v.setUint32(80, n, true);
  for (let i = 0; i < n; i++) {
    const o = 84 + i * 50, q = [0, 1, 2].map(k => [0, 1, 2].map(d => pos[tri[i * 3 + k] * 3 + d]));
    const u = [0, 1, 2].map(d => q[1][d] - q[0][d]), w = [0, 1, 2].map(d => q[2][d] - q[0][d]);
    const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...c) || 1;
    c.forEach((x, d) => v.setFloat32(o + d * 4, x / l, true));
    q.forEach((p, k) => p.forEach((x, d) => v.setFloat32(o + 12 + k * 12 + d * 4, x, true)));
  }
  return new Uint8Array(buf);
}

export function buildSTLZip(design) {
  const files = {};
  for (const p of design.parts) {
    const base = p.name.replace(/[^\w]+/g, '-').toLowerCase();
    files[`${base}.stl`] = buildSTL(p.body);
    if (p.accent) files[`${base}-ornament.stl`] = buildSTL(p.accent);
  }
  return zipSync(files, { level: 6 });
}

// True-size cutting guide for the picture (and glass) in shaped frames.
export function buildTemplateSVG(design, clearance) {
  const xs = design.insert.map(q => q[0]), ys = design.insert.map(q => q[1]);
  const W = Math.max(...xs) - Math.min(...xs) - 2 * clearance, H = Math.max(...ys) - Math.min(...ys) - 2 * clearance;
  const kx = W / (W + 2 * clearance), ky = H / (H + 2 * clearance), cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const d = design.insert.map(q => `${num((q[0] - cx) * kx + W / 2 + 1)},${num(H / 2 + 1 - (q[1] - cy) * ky)}`).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${num(W + 2)}mm" height="${num(H + 2)}mm" viewBox="0 0 ${num(W + 2)} ${num(H + 2)}"><polygon points="${d}" fill="none" stroke="#000" stroke-width="0.25"/></svg>`;
}
