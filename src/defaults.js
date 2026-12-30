// Every design is one flat object with these keys. Lengths are millimetres.
export const BED = { x: 340, y: 320, z: 340, margin: 4 }; // Bambu Lab H2S

export const DEFAULTS = {
  shape: 'rect', w: 127, h: 178,
  openingRadius: 0, outerRadius: 0,
  face: 27, depth: 17, lip: 4,
  profile: 'channel', drop: 3,
  edge: 'plain', edgeAmp: 4, edgePitch: 18,

  pattern: 'greek', patternStyle: 'raised', patternSize: 11, patternHeight: 1.2, patternPos: 0.5, patternGap: 1,
  corner: 'rosetteBlock', cornerSize: 21, cornerHeight: 1.6,
  text: '', font: 'cinzel', textSize: 7, textPos: 'bottom', textStyle: 'raised', textHeight: 1,

  hang: 'keyhole', hangCount: 1, nailHead: 8, nailShank: 3.5, magnetD: 10, magnetH: 3,
  stand: false, standAngle: 12,

  glass: 2, photo: 0.5, hold: 'twist', join: 'twist', backing: 2, clearance: 0.5, chamferLip: true,
  split: 'auto',

  accent: true, bodyColor: '#2F4A43', accentColor: '#D9A441',
};

// Ways to keep the picture in from behind.
export const HOLD = {
  twist: 'Twist-lock brackets, reusable',
  clips: 'Push-in clips, for slim frames',
  panel: 'Printed backing panel that snaps in',
  ridges: 'Snap ridges for your own card or board',
  none: 'Nothing, I will tape it',
};

export const JOIN = { twist: 'Twist-lock rings, no glue', key: 'Butterfly keys, glued' };

export const FONTS = {
  cinzel: 'Cinzel (Roman capitals)',
  playfair: 'Playfair (serif)',
  oswald: 'Oswald (condensed)',
  dancing: 'Dancing Script',
};
