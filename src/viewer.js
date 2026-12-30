import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BED } from './defaults.js';

export function createViewer(canvas) {
  const host = canvas.parentElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#cfd4d2');
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  const camera = new THREE.PerspectiveCamera(32, 1, 5, 12000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  const sun = new THREE.DirectionalLight('#fffaf2', 1.35);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.4;
  scene.add(sun, sun.target);

  const mats = {
    body: new THREE.MeshStandardMaterial({ roughness: 0.62 }),
    accent: new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.15 }),
    panel: new THREE.MeshStandardMaterial({ color: '#b9b4a8', roughness: 0.8 }),
    reverse: new THREE.MeshStandardMaterial({ color: '#e6e4dc', roughness: 0.95, side: THREE.BackSide }),
    wall: new THREE.MeshStandardMaterial({ color: '#c3cac7', roughness: 1 }),
    bed: new THREE.MeshStandardMaterial({ color: '#3a3f42', roughness: 0.9 }),
    grid: new THREE.LineBasicMaterial({ color: '#59605f' }),
    photo: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
  };
  // Plates sit on a grid, first plate top left.
  const plateAt = i => { const c = Math.ceil(Math.sqrt(design.plates)); return [(i % c) * (BED.x + 40), -Math.floor(i / c) * (BED.y + 40)]; };
  const root = new THREE.Group(); scene.add(root);
  let design = null, view = 'front', photo = null, lastKey = '';

  const geom = m => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
    g.setIndex(new THREE.BufferAttribute(m.tri, 1));
    return toCreasedNormals(g, 0.6);
  };
  const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };

  function placeholder(w, h) {
    const c = document.createElement('canvas'), k = 900 / Math.max(w, h);
    c.width = w * k; c.height = h * k;
    const x = c.getContext('2d');
    x.fillStyle = '#f3f3f0'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#7b8581'; x.textAlign = 'center'; x.font = `${Math.min(c.width, c.height) / 13}px "Segoe UI", system-ui, sans-serif`;
    x.fillText('Picture', c.width / 2, c.height / 2 - 8);
    x.fillText(`${Math.round(w)} × ${Math.round(h)} mm`, c.width / 2, c.height / 2 + Math.min(c.width, c.height) / 11);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  function picture() {
    const xs = design.insert.map(q => q[0]), ys = design.insert.map(q => q[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
    const g = new THREE.ShapeGeometry(new THREE.Shape(design.insert.map(q => new THREE.Vector2(...q))));
    const p = g.attributes.position, uv = g.attributes.uv;
    const img = photo ? photo.image.width / photo.image.height : w / h, box = w / h;
    const sx = img > box ? box / img : 1, sy = img > box ? 1 : img / box; // fill and crop
    for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + ((p.getX(i) - x0) / w - 0.5) * sx, 0.5 + ((p.getY(i) - y0) / h - 0.5) * sy);
    mats.photo.map?.userData.temp && mats.photo.map.dispose();
    if (photo) mats.photo.map = photo; else { mats.photo.map = placeholder(w - 1, h - 1); mats.photo.map.userData.temp = true; }
    mats.photo.needsUpdate = true;
    const m = new THREE.Mesh(g, mats.photo); m.position.z = design.info.rabbet - 0.1;
    return m;
  }

  function rebuild() {
    root.traverse(o => o.geometry?.dispose()); root.clear();
    if (!design) return;
    if (view === 'plates') {
      for (let i = 0; i < design.plates; i++) {
        const [px, py] = plateAt(i);
        const b = mesh(new THREE.BoxGeometry(BED.x, BED.y, 4), mats.bed);
        b.position.set(px + BED.x / 2, py + BED.y / 2, -2.05); root.add(b);
        const pts = [];
        for (let x = 0; x <= BED.x; x += 20) pts.push(x, 0, 0, x, BED.y, 0);
        for (let y = 0; y <= BED.y; y += 20) pts.push(0, y, 0, BED.x, y, 0);
        const grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), mats.grid);
        grid.position.set(px, py, 0); root.add(grid);
      }
    }
    for (const part of design.parts) {
      if (view !== 'plates' && !['frame', 'panel', 'clip'].includes(part.kind)) continue;
      const g = new THREE.Group();
      g.add(mesh(geom(part.body), part.kind === 'panel' ? mats.panel : part.kind === 'clip' && view === 'back' ? mats.accent : mats.body));
      if (part.accent) g.add(mesh(geom(part.accent), mats.accent));
      if (view === 'plates') {
        const { rot, x, y, plate } = part.place, { min, max } = part.box, [ox, oy] = plateAt(plate);
        g.rotation.z = rot ? Math.PI / 2 : 0;
        g.position.set(ox + (rot ? x + max[1] : x - min[0]), oy + (rot ? y - min[0] : y - min[1]), -min[2]);
      } else if (part.at) {
        g.rotation.z = (part.at.angle * Math.PI) / 180; g.position.set(part.at.x, part.at.y, part.at.z);
      } else if (part.lift) g.position.z = part.lift;
      root.add(g);
    }
    if (view === 'back' && !design.parts.some(q => q.kind === 'panel')) { // the picture seen from behind
      const m = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(design.insert.map(q => new THREE.Vector2(...q)))), mats.reverse);
      m.position.z = design.info.back; m.receiveShadow = true; root.add(m);
    }
    if (view === 'front') {
      const wall = mesh(new THREE.PlaneGeometry(9000, 9000), mats.wall); wall.castShadow = false; wall.position.z = -0.2;
      root.add(wall, picture());
    }
  }

  function frameCamera() {
    const { width: w, height: h } = design.info, flip = view === 'back' ? -1 : 1;
    let cx = 0, cy = 0, W = w, H = h, dir = new THREE.Vector3(-0.32 * flip, -0.22, 1 * flip);
    if (view === 'plates') { const c = Math.ceil(Math.sqrt(design.plates)), r = Math.ceil(design.plates / c); W = c * (BED.x + 40) - 40; H = r * (BED.y + 40) - 40; cx = W / 2; cy = BED.y - H / 2; dir = new THREE.Vector3(0, -0.9, 1); }
    const f = Math.tan((camera.fov * Math.PI) / 360), pad = view === 'plates' ? 1.12 : 1.45;
    const d = Math.max((H * pad) / (2 * f), (W * pad) / (2 * f * camera.aspect)) + 20;
    controls.target.set(cx, cy - H * 0.03, 0);
    camera.position.copy(controls.target).addScaledVector(dir.normalize(), d);
    const r = Math.max(W, H);
    renderer.toneMappingExposure = view === 'back' ? 1.7 : 1.05; // the back is unlit by the room
    sun.position.set(cx - r * 0.7, cy + r * 1.1, view === 'back' ? -r * 1.3 : r * 1.5); sun.target.position.set(cx, cy, 0);
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 5 }); sun.shadow.camera.updateProjectionMatrix();
    controls.update();
  }

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    if (design) frameCamera();
  };
  new ResizeObserver(resize).observe(host); resize();
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

  return {
    setDesign(d) {
      design = d; rebuild();
      const key = [view, Math.round(d.info.width), Math.round(d.info.height), d.plates].join();
      if (key !== lastKey) { lastKey = key; frameCamera(); }
    },
    setColors(a, b) { mats.body.color.set(a); mats.accent.color.set(b); },
    setView(v) { view = v; rebuild(); if (design) { lastKey = [view, Math.round(design.info.width), Math.round(design.info.height), design.plates].join(); frameCamera(); } },
    async setPhoto(file) {
      const url = URL.createObjectURL(file);
      try { photo = await new THREE.TextureLoader().loadAsync(url); photo.colorSpace = THREE.SRGBColorSpace; rebuild(); }
      finally { URL.revokeObjectURL(url); }
    },
  };
}
