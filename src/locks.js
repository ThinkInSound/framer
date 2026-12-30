// Quarter-turn locks. Both are drawn in the locked position around their own pivot,
// with +y pointing at the outside of the frame and z = 0 on the back face.
// Parked is a quarter turn back; from behind you turn clockwise to lock.
//
// Lugs and the ledges they hook under are 45 degree cones, so the frame (back
// down) and the locks (flat side down) both print without supports.
export const SINK = 0.2; // locks sit this far below the back face
const PLAY = 0.2;

export function lockTools({ Manifold, CrossSection }) {
  const poly = pts => CrossSection.nonZero([pts]);
  const box = (x0, y0, x1, y1) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  const disc = (r, n = 64) => CrossSection.circle(r, n);
  const oval = (a, b) => disc(1, 72).scale([a, b]);
  const prism = (cs, z0, z1) => cs.extrude(z1 - z0).translate([0, 0, z0]);
  const cone = (r0, r1, z0) => Manifold.cylinder(r1 - r0, r0, r1, 64).translate([0, 0, z0]);
  const dome = (r, proud, x, y, z) => Manifold.sphere(r, 24).translate([x, y, z + proud - r]).trimByPlane([0, 0, 1], z - 1); // only the cap
  const wedge = r => disc(r, 96).intersect(poly([[0, 0], [-2 * r, 0], [-2 * r, -2 * r], [0, -2 * r]]));

  // ----- bracket: hub with two lugs, and an arm that swings over the picture -----
  // The arm points to -y when locked and lies along the frame, to -x, when parked.
  function bracket(reach) {
    const hub = 3.1, lug = 5.1, off = 6.5, len = off + reach, half = 3.6;
    const room = 3.2, deep = 7.4, base = 4.2;
    const sweep = (r, g) => CrossSection.union([wedge(r), box(-half - g, -r, half + g, 0).intersect(disc(r)), box(-r, -half - g, 0, half + g).intersect(disc(r))]);
    const swept = sweep(len + 0.3, 0.2);
    const socket = Manifold.union([
      prism(disc(hub + PLAY), -1, deep), cone(hub + PLAY, lug + PLAY, base), prism(disc(lug + PLAY), base + lug - hub - 0.001, deep),
      prism(disc(lug + PLAY).intersect(box(-9, -2.5, 9, 2.5)), -1, deep), // the lugs drop in here
      prism(swept, -1, room), prism(swept.subtract(disc(off + 1)), -1, room + 0.7),
      dome(1.2, 0.5, 0, -4.6, room), // the arm clicks into this
    ]);
    // Lugs sit in line with the arm. Heights below are in the frame, then dropped by SINK.
    const lugs = cone(hub, lug, base).add(prism(disc(lug), base + lug - hub - 0.001, deep - PLAY)).intersect(prism(box(-2.2, -9, 2.2, 9), 0, 20));
    const arm = prism(box(-half, -len, half, 0).intersect(disc(len)), SINK, room - PLAY);
    const body = Manifold.union([prism(disc(hub), SINK, deep - PLAY), lugs, arm,
      dome(1, 0.35, 0, -4.6, room - PLAY), dome(2, PLAY + 0.25, 0, -off - reach * 0.5, room - PLAY)])
      .subtract(prism(box(-0.95, -9.5, 0.95, 2.2), 0, SINK + 1.2)) // coin slot
      .translate([0, 0, -SINK]);
    return { body, socket, off, room, core: disc(lug + PLAY), swept, coreDepth: deep, sweptDepth: room + 0.7 };
  }

  // ----- joint: a ring round an island that is half on each side of the seam (x = 0) -----
  // Its handle points to +x when locked and to -y, over the picture recess, when parked.
  function joint(R) {
    const bore = R - 4.1, wall = R - 1.8, lug = R - 0.2, deep = 7, base = 4, room = 3.2, half = 3, len = R + 5;
    const quarter = r => disc(r, 96).intersect(poly([[0, 0], [0, -2 * r], [2 * r, -2 * r], [2 * r, 0]]));
    const r = len + 0.3, g = half + 0.2;
    const swept = CrossSection.union([quarter(r), box(0, -g, r, g).intersect(disc(r)), box(-g, -r, g, 0).intersect(disc(r))]);
    // Oval island, long way across the seam. Turning the oval bore squeezes the halves together.
    const island = oval(bore, bore - 0.2);
    const socket = Manifold.union([
      prism(disc(wall + PLAY), -1, deep), cone(wall + PLAY, lug + PLAY, base), prism(disc(lug + PLAY), base + lug - wall - 0.001, deep),
      prism(disc(lug + PLAY).intersect(box(-3.3, -20, 3.3, 20)), -1, deep),
      prism(swept, -1, room), dome(1.2, 0.5, R + 2, 0, room), dome(1.2, 0.5, 0, -R - 2, room),
    ]).subtract(prism(island, -2, deep + 1));
    const lugs = cone(wall, lug, base).add(prism(disc(lug), base + lug - wall - 0.001, deep - PLAY)).intersect(prism(box(-20, -3, 20, 3), 0, 20));
    const body = Manifold.union([prism(disc(wall), SINK, deep - PLAY), lugs,
      prism(box(0, -half, len, half).intersect(disc(len)), SINK, room - PLAY), dome(1, 0.35, R + 2, 0, room - PLAY)])
      .subtract(prism(oval(bore + 0.05, bore + 0.2), -1, deep + 1))
      .subtract(prism(box(R + 0.5, -0.95, R + 3.9, 0.95), 0, SINK + 1.2))
      .translate([0, 0, -SINK]);
    return { body, socket, core: disc(lug + PLAY), swept, coreDepth: deep, sweptDepth: room };
  }
  return { bracket, joint };
}
