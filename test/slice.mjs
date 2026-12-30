// Slices exported plates with the locally installed Bambu Studio and its H2S profile.
// Usage: node test/slice.mjs <output folder>
import { build } from './setup.js';
import { build3MF } from '../src/export.js';
import { writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
const dir = process.argv[2], BS = 'C:/Program Files/Bambu Studio', prof = BS + '/resources/profiles/BBL/';
const cases = {
  default: {}, split: { w: 280, h: 356, pattern: 'rope', stand: true }, heart: { shape: 'heart', w: 150, h: 140, pattern: 'beads', corner: 'none', hang: 'loop' },
  scallop: { edge: 'scallop', profile: 'ogee', text: 'Summer 2026', textStyle: 'inlay', hang: 'magnets' }, oval: { shape: 'oval', pattern: 'laurel', accent: false, hold: 'panel' },
};
// The CLI wants flattened presets, so resolve "inherits" chains first.
const flat = (kind, name) => { const j = JSON.parse(readFileSync(`${prof}${kind}/${name}.json`, 'utf8')); let o = j.inherits ? { ...flat(kind, j.inherits), ...j } : j;
  for (const i of j.include ?? []) o = { ...o, ...JSON.parse(readFileSync(`${prof}${kind}/${i}.json`, 'utf8')), ...j }; delete o.inherits; return o; };
mkdirSync(dir, { recursive: true });
const save = (f, o) => { writeFileSync(join(dir, f), JSON.stringify(o)); return join(dir, f); };
const m = save('machine.json', { ...flat('machine', 'Bambu Lab H2S 0.4 nozzle'), from: 'system' });
const pr = save('process.json', { ...flat('process', '0.20mm Standard @BBL H2S'), from: 'system',
  // Bambu Studio's window fills these in itself; its command line needs them spelled out.
  filament_colour: ['#2F4A43', '#D9A441'], flush_volumes_matrix: ['0', '280', '280', '0'], flush_volumes_vector: ['140', '140', '140', '140'], flush_multiplier: ['1'], filament_map: ['1', '1'] });
const fl = save('filament.json', { ...flat('filament', 'Bambu PLA Basic @BBL H2S'), from: 'system' });
const jobs = Object.entries(cases).flatMap(([k, o]) => { const d = build(o); return Array.from({ length: d.plates }, (_, plate) => ({ k: `${k}-${plate + 1}`, d, plate })); });
let failed = 0;
const slice = ({ k, d, plate }) => new Promise(done => {
  const f = join(dir, k + '.3mf'), out = join(dir, 'out-' + k), r = join(out, 'result.json');
  writeFileSync(f, build3MF(d, { ...d.info.resolved, plate }));
  rmSync(out, { recursive: true, force: true }); mkdirSync(out);
  const c = spawn(BS + '/bambu-studio.exe', ['--load-settings', `${m};${pr}`, '--load-filaments', `${fl};${fl}`, '--slice', '0', '--outputdir', out, '--export-3mf', 'sliced.3mf', f], { cwd: out });
  const t = setTimeout(() => c.kill(), 60000);
  c.on('close', code => {
    clearTimeout(t); if (code) failed++;
    const j = existsSync(r) ? JSON.parse(readFileSync(r, 'utf8')) : {};
    const p = j.sliced_plates ?? [];
    console.log(k, code ? `FAILED (${code}) ${j.error_string ?? ''}` : 'sliced', p.map(q => `${q.objects.map(x => x.name).join(' + ')}: ${q.filaments.map(x => x.total_used_g.toFixed(0) + ' g').join(' + ')}, ${Math.round(q.main_predication / 60)} min ${q.warning_message ?? ''}`).join(' | '), `[solid ${(d.info.volume * 1.24).toFixed(0)} g for the whole design]`);
    done();
  });
});
await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) await slice(jobs.shift()); }));
process.exitCode = failed ? 1 : 0;
