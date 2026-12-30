# Framer

Design picture frames and export them for the Bambu Lab H2S (340 x 320 x 340 mm bed).

```
npm install     # first time only
npm start       # opens the app in your browser
```

Everything runs on your computer. Designs are saved in that browser.

## Printing

- Open the downloaded 3MF in Bambu Studio and choose your H2S, filament and process as usual. Bigger designs give one 3MF per plate.
- Frames print face up with the back on the bed. With "Slope the lip" on, the lip behind the picture needs no supports.
- The ornament is a separate part set to filament slot 2, so check the slot colours before slicing.
- Twist brackets hold the picture without glue, screws or a backing panel. Lay the picture in, drop each bracket in with its arm along the frame, and turn it clockwise a quarter turn with a coin until it clicks. Turn it back to change the picture.
- Frames too big for the bed join with twist rings. Hold the pieces together face down, drop each ring in with its handle pointing at the picture, and turn it clockwise until it clicks.
- For a photo without glass, put a piece of card behind it so it stays flat, and add its thickness to "Picture and mat thickness".
- Brackets, rings, clips and snap ridges depend on your filament's fit. Print a small frame first.

## Code

| File | Purpose |
| --- | --- |
| `src/defaults.js` | Every option and its default, plus the bed size |
| `src/shapes.js` | Frame outlines and paths for patterns and lettering |
| `src/ornaments.js` | Patterns, corner pieces and moulding profiles. Add new ones here |
| `src/geometry.js` | Turns options into solid parts, splits and packs them |
| `src/locks.js` | The quarter-turn brackets and joints |
| `src/export.js` | 3MF, STL and cutting guide files |
| `src/main.js`, `src/viewer.js` | Controls and 3D preview |

`npm test` checks the geometry. `node test/slice.mjs <folder>` slices sample frames with an installed Bambu Studio.

## Licence

MIT, see `LICENSE`. The fonts in `public/fonts` keep their own open licences, included beside them.
