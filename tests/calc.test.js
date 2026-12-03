// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../js/calc.js');

const load = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
const data = { presets: load('presets.json'), yeast: load('yeast.json'), rules: load('rules.json') };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);

test('data files validate cleanly', () => {
  assert.deepEqual(C.validateData(data), []);
});

test('validation names file and key for a bad default', () => {
  const bad = structuredClone(data);
  bad.presets.presets['roman.direct.home'].hydration.default = 101;
  const errs = C.validateData(bad);
  assert.equal(errs.length, 1);
  assert.equal(errs[0].file, 'presets.json');
  assert.equal(errs[0].key, 'presets.roman.direct.home.hydration.default');
});

test('validation catches a missing required field', () => {
  const bad = structuredClone(data);
  delete bad.presets.presets['teglia.biga.wood'].prefShare;
  const errs = C.validateData(bad);
  assert.ok(errs.some((e) => e.key === 'presets.teglia.biga.wood.prefShare'));
});

test('every style x method x oven preset exists (4 x 3 x 2 = 24)', () => {
  assert.equal(Object.keys(data.presets.presets).length, 24);
});

test('yeast table returns the SDD / Weekend Bakery points exactly', () => {
  const y = data.yeast;
  near(C.idyPercent(y, 8, 18), 0.192, 1e-12);
  near(C.idyPercent(y, 24, 18), 0.048, 1e-12);
  near(C.idyPercent(y, 48, 18), 0.016, 1e-12);
  near(C.idyPercent(y, 24, 4), 0.64, 1e-12);
  near(C.idyPercent(y, 48, 4), 0.256, 1e-12);
  near(C.idyPercent(y, 24, 25), 0.010, 1e-12);
  near(C.idyPercent(y, 8, 23), 0.064, 1e-12);
  near(C.idyPercent(y, 24, 23), 0.016, 1e-12);
});

test('yeast interpolation is monotonic and sensible off-grid', () => {
  const y = data.yeast;
  // Between 18 h and 24 h at 18 C the value lies between the two cells.
  const mid = C.idyPercent(y, 20, 18);
  assert.ok(mid < 0.064 && mid > 0.048);
  // Log-space in time: halfway in log(t) gives the geometric mean.
  near(C.idyPercent(y, Math.sqrt(18 * 24), 18), Math.sqrt(0.064 * 0.048), 1e-12);
  // Warmer -> less yeast, longer -> less yeast, including the 8-18 C gap and extrapolation.
  let prev = Infinity;
  for (let T = 3; T <= 30; T += 0.5) {
    const v = C.idyPercent(y, 24, T);
    assert.ok(v > 0 && v < prev, `not decreasing at ${T} C`);
    prev = v;
  }
  // Every 0.5 C step at every time falls (catches estimated cells that rise with temperature).
  for (const t of [4, 8, 24, 48, 60, 72]) {
    let p = Infinity;
    for (let T = 3; T <= 30; T += 0.5) {
      const v = C.idyPercent(y, t, T);
      assert.ok(v < p, `not decreasing at ${t} h, ${T} C`);
      p = v;
    }
  }
  prev = Infinity;
  for (let t = 2; t <= 80; t += 1) {
    const v = C.idyPercent(y, t, 20);
    assert.ok(v > 0 && v < prev, `not decreasing at ${t} h`);
    prev = v;
  }
  // 3 C extrapolates one step colder than 4 C with the halving rule.
  near(C.idyPercent(y, 24, 3), 0.64 * Math.pow(2, 1 / 3.3), 1e-12);
  assert.ok(C.isApproximate(y, 12));
  assert.ok(!C.isApproximate(y, 4) && !C.isApproximate(y, 20));
});

test('yeast grid: every column falls with temperature and every row with time', () => {
  const { grid, times } = data.yeast;
  for (let i = 0; i < grid.length; i++) {
    for (let j = 0; j < times.length; j++) {
      if (j) assert.ok(grid[i].idy[j] < grid[i].idy[j - 1], `${grid[i].tempC} C row rises at ${times[j]} h`);
      if (i) assert.ok(grid[i].idy[j] < grid[i - 1].idy[j], `${times[j]} h column rises at ${grid[i].tempC} C`);
    }
  }
});

test('4 Neapolitan x 250 g, direct, wood oven (hand-checked)', () => {
  // h 60%, s 2.8%, oil 0, sugar 0, 24 h at 20 C -> IDY 0.032% (Weekend Bakery cell).
  // F = 1000 / (1 + 0.60 + 0.028 + 0.00032) = 1000 / 1.62832 = 614.130 g
  // water = 0.6 F = 368.478 g, salt = 0.028 F = 17.196 g, yeast = 0.00032 F = 0.1965 g
  const r = C.calculate({ style: 'neapolitan', method: 'direct', oven: 'wood', yeastType: 'instant', values: {} }, data);
  near(r.totalDough, 1000, 1e-9);
  near(r.flour, 614.130, 0.001);
  near(r.water, 368.478, 0.001);
  near(r.salt, 17.196, 0.001);
  near(r.yeast, 0.1965, 0.0001);
  assert.equal(r.oil, 0);
  assert.equal(r.sugar, 0);
  near(r.flour + r.water + r.salt + r.yeast + r.oil + r.sugar, 1000, 1e-9);
  assert.equal(r.approximate, false);
});

test('Neapolitan home oven: 62% hydration and 1% sugar in the flour formula', () => {
  // F = 1000 / (1 + 0.62 + 0.028 + 0.00032 + 0.01) = 1000 / 1.65832 = 603.020 g
  const r = C.calculate({ style: 'neapolitan', method: 'direct', oven: 'home', yeastType: 'instant', values: {} }, data);
  near(r.flour, 603.020, 0.001);
  near(r.sugar, 6.030, 0.001);
});

test('fresh and active dry yeast scale from instant dry', () => {
  const base = { style: 'neapolitan', method: 'direct', oven: 'wood', values: {} };
  const i = C.calculate({ ...base, yeastType: 'instant' }, data);
  const f = C.calculate({ ...base, yeastType: 'fresh' }, data);
  const a = C.calculate({ ...base, yeastType: 'activeDry' }, data);
  near(f.yeastPercent, 3 * i.yeastPercent, 1e-12);
  near(a.yeastPercent, 1.3 * i.yeastPercent, 1e-12);
});

test('yeast strength multiplier scales yeast', () => {
  const base = { style: 'neapolitan', method: 'direct', oven: 'wood', yeastType: 'instant' };
  const r = C.calculate({ ...base, values: { yeastStrength: 0.35 } }, data);
  near(r.yeastPercent, 0.032 * 0.35, 1e-12);
});

test('teglia: a 40 x 30 cm tray holds 780 g of dough', () => {
  // 40 * 30 * 0.65 = 780 g; h 80, s 2.5, oil 2, sugar 0, 48 h at 4 C -> IDY 0.256%
  // F = 780 / (1 + 0.8 + 0.025 + 0.00256 + 0.02) = 780 / 1.84756 = 422.178 g
  const r = C.calculate({ style: 'teglia', method: 'direct', oven: 'home', yeastType: 'instant', values: {} }, data);
  near(r.totalDough, 780, 1e-9);
  near(r.flour, 422.178, 0.001);
  const two = C.calculate({ style: 'teglia', method: 'direct', oven: 'home', yeastType: 'instant', values: { trays: 2 } }, data);
  near(two.totalDough, 1560, 1e-9);
});

function checkSplit(r) {
  const p = r.preferment, d = r.finalDough;
  near(p.flour + d.flour, r.flour, 1e-9, 'flour');
  near(p.water + d.water, r.water, 1e-9, 'water');
  near(p.yeast + d.yeast, r.yeast, 1e-9, 'yeast');
  near(d.total, r.totalDough, 1e-9, 'total');
  for (const k of ['flour', 'water', 'yeast']) assert.ok(p[k] >= 0 && d[k] >= 0, `${k} negative`);
}

test('biga: preferment + final dough add up to the totals', () => {
  for (const style of Object.keys(data.presets.styles)) {
    for (const oven of Object.keys(data.presets.ovens)) {
      const r = C.calculate({ style, method: 'biga', oven, yeastType: 'fresh', values: {} }, data);
      checkSplit(r);
      near(r.preferment.flour, 0.5 * r.flour, 1e-9);
      near(r.preferment.water, 0.5 * r.preferment.flour, 1e-9);
    }
  }
});

test('biga preferment yeast = table x tableFactor, near the SDD 1% fresh, no cap at defaults', () => {
  // 16 h at 17 C: table ~0.0934% IDY x tableFactor 3.4 x 3 (fresh) = ~0.95% fresh (SDD: about 1%).
  const caps = data.yeast.prefermentCaps.biga;
  const r = C.calculate({ style: 'neapolitan', method: 'biga', oven: 'wood', yeastType: 'fresh', values: {} }, data);
  near(r.preferment.yeastPercent, C.idyPercent(data.yeast, 16, 17) * caps.tableFactor * 3, 1e-12);
  assert.ok(r.preferment.yeastPercent > 0.85 && r.preferment.yeastPercent <= caps.maxFreshPercent);
  assert.deepEqual(r.warnings, []);
  // Final-dough yeast = direct yeast for 8 h at 20 C (0.128% IDY) cut by 40%, on the final flour.
  near(r.finalDough.yeast, r.finalDough.flour * 0.00128 * 0.6 * 3, 1e-9);
});

test('every preset default raises no warning', () => {
  for (const key of Object.keys(data.presets.presets)) {
    const [style, method, oven] = key.split('.');
    const r = C.calculate({ style, method, oven, yeastType: 'fresh', values: {} }, data);
    assert.deepEqual(r.warnings, [], key);
  }
});

test('the strength slider moves biga preferment yeast (applied before the caps)', () => {
  const base = { style: 'neapolitan', method: 'biga', oven: 'home', yeastType: 'fresh' };
  const lo = C.calculate({ ...base, values: { yeastStrength: 0.8 } }, data);
  const mid = C.calculate({ ...base, values: { yeastStrength: 1 } }, data);
  near(lo.preferment.yeastPercent, 0.8 * mid.preferment.yeastPercent, 1e-12);
  const hi = C.calculate({ ...base, values: { yeastStrength: 1.5 } }, data);
  near(hi.preferment.yeastPercent, data.yeast.prefermentCaps.biga.maxFreshPercent, 1e-12);
  assert.ok(hi.warnings.includes('prefYeastCappedHigh'));
});

test('no final-dough cap warning when a 100% biga leaves no final flour', () => {
  const r = C.calculate({ style: 'neapolitan', method: 'biga', oven: 'wood', yeastType: 'instant',
    values: { prefShare: 100, time: 4, temp: 3 } }, data);
  near(r.finalDough.flour, 0, 1e-9);
  assert.ok(!r.warnings.includes('yeastCapped'));
  const part = C.calculate({ style: 'neapolitan', method: 'biga', oven: 'wood', yeastType: 'instant',
    values: { prefShare: 50, time: 4, temp: 3 } }, data);
  assert.ok(part.warnings.includes('yeastCapped'));
});

test('poolish: 30% share at 100% hydration, 12 h at 18 C', () => {
  // Table 12 h at 18 C = 0.128% IDY = 0.384% fresh, inside the 0.1-2% fresh caps.
  const r = C.calculate({ style: 'newyork', method: 'poolish', oven: 'home', yeastType: 'fresh', values: {} }, data);
  checkSplit(r);
  near(r.preferment.flour, 0.3 * r.flour, 1e-9);
  near(r.preferment.water, r.preferment.flour, 1e-9);
  near(r.preferment.yeastPercent, 0.384, 1e-12);
  assert.equal(r.warnings.length, 0);
});

test('100% biga with low total hydration clamps instead of going negative', () => {
  const r = C.calculate({
    style: 'roman', method: 'biga', oven: 'home', yeastType: 'instant',
    values: { prefShare: 100, prefHydration: 55, hydration: 52 }
  }, data);
  checkSplit(r);
  assert.ok(r.warnings.includes('prefWaterExceedsTotal'));
  near(r.finalDough.water, 0, 1e-9);
  near(r.finalDough.flour, 0, 1e-9);
});

test('very short cold direct ferment caps yeast and warns', () => {
  const r = C.calculate({ style: 'neapolitan', method: 'direct', oven: 'wood', yeastType: 'instant', values: { time: 4, temp: 3 } }, data);
  near(r.yeastPercent, data.yeast.maxIdyPercent.value, 1e-12);
  assert.ok(r.warnings.includes('yeastCapped'));
});

test('every preset calculates to finite, non-negative weights', () => {
  for (const key of Object.keys(data.presets.presets)) {
    const [style, method, oven] = key.split('.');
    for (const yeastType of Object.keys(data.yeast.types)) {
      const r = C.calculate({ style, method, oven, yeastType, values: {} }, data);
      for (const k of ['flour', 'water', 'salt', 'yeast', 'oil', 'sugar']) {
        assert.ok(Number.isFinite(r[k]) && r[k] >= 0, `${key} ${k}`);
      }
      near(r.flour + r.water + r.salt + r.yeast + r.oil + r.sugar, r.totalDough, 1e-9, key);
    }
  }
});

test('unit conversion round-trips and slider ranges cover the metric range', () => {
  const R = data.rules;
  for (const [kind, x] of [['weight', 250], ['length', 40], ['temp', 4], ['percent', 62]]) {
    near(C.fromDisplay(C.toDisplay(x, kind, 'imperial', R), kind, 'imperial', R), x, 1e-9, kind);
    assert.equal(C.toDisplay(x, kind, 'metric', R), x);
  }
  near(C.toDisplay(20, 'temp', 'imperial', R), 68, 1e-9);
  near(C.toDisplay(28.349523125, 'weight', 'imperial', R), 1, 1e-12);
  near(C.toDisplay(2.54, 'length', 'imperial', R), 1, 1e-12);
  for (const [key, p] of Object.entries(data.presets.presets)) {
    for (const [field, sl] of Object.entries(p)) {
      const kind = C.KINDS[field];
      const d = C.displayRange(sl, kind, 'imperial', R);
      // Inward snapping: every thumb position is inside the metric range, within one step of its ends.
      assert.ok(d.min <= d.max, `${key}.${field} empty`);
      assert.ok(C.fromDisplay(d.min, kind, 'imperial', R) >= sl.min - 1e-9, `${key}.${field} min`);
      assert.ok(C.fromDisplay(d.max, kind, 'imperial', R) <= sl.max + 1e-9, `${key}.${field} max`);
      assert.ok(C.fromDisplay(d.min - d.step, kind, 'imperial', R) < sl.min + 1e-9, `${key}.${field} min too far in`);
      assert.ok(C.fromDisplay(d.max + d.step, kind, 'imperial', R) > sl.max - 1e-9, `${key}.${field} max too far in`);
      for (const k of ['min', 'max']) {
        near(Math.round(d[k] / d.step) * d.step, d[k], 1e-9, `${key}.${field} ${k} off step`);
      }
    }
  }
});

test('slider label value matches where the thumb sits', () => {
  const R = data.rules;
  const ball = { min: 200, max: 300, step: 5 };
  const r = C.displayRange(ball, 'weight', 'imperial', R);
  assert.deepEqual(r, { min: 7.1, max: 10.5, step: 0.1 });
  assert.equal(C.sliderDisplayValue(200, r, 'weight', 'imperial', R), 7.1);
  assert.equal(C.sliderDisplayValue(300, r, 'weight', 'imperial', R), 10.5);
  assert.equal(C.sliderDisplayValue(250, r, 'weight', 'imperial', R), 8.8);
  const t = C.displayRange({ min: 3, max: 30, step: 0.5 }, 'temp', 'imperial', R);
  assert.deepEqual(t, { min: 38, max: 86, step: 1 });
  const len = C.displayRange({ min: 20, max: 60, step: 1 }, 'length', 'imperial', R);
  assert.equal(C.sliderDisplayValue(40, len, 'length', 'imperial', R), 15.7);
  // Metric values sit on their own step grid unchanged.
  assert.equal(C.sliderDisplayValue(62.5, { min: 55, max: 70, step: 0.5 }, 'percent', 'metric', R), 62.5);
});

test('formatting uses data-driven precision and non-breaking spaces', () => {
  const R = data.rules, S = C.NBSP;
  assert.equal(S, '\u00a0');
  assert.equal(C.formatWeight(614.13, 'metric', R), `614${S}g`);
  assert.equal(C.formatWeight(17.196, 'metric', R), `17.2${S}g`);
  assert.equal(C.formatWeight(0.1965, 'metric', R), `0.20${S}g`);
  assert.equal(C.formatWeight(0.1965, 'imperial', R), `0.0069${S}oz`);
  assert.equal(C.formatWeight(250, 'imperial', R), `8.82${S}oz`);
  assert.equal(C.formatPercent(0.032, R), '0.032%');
});

test('tiny yeast amounts never show as zero', () => {
  const R = data.rules, S = C.NBSP;
  // Neapolitan direct wood, 1 x 200 g, 24 h at 25 C, strength 0.3 -> ~0.0037 g of instant yeast.
  const r = C.calculate({ style: 'neapolitan', method: 'direct', oven: 'wood', yeastType: 'instant',
    values: { pizzas: 1, ballWeight: 200, time: 24, temp: 25, yeastStrength: 0.3 } }, data);
  near(r.yeast, 0.0037, 0.0001);
  assert.equal(C.formatWeight(r.yeast, 'metric', R), `0.004${S}g`);
  assert.equal(C.formatWeight(r.yeast, 'imperial', R), `0.0001${S}oz`);
  assert.equal(C.formatWeight(0.0001, 'metric', R), `<${S}0.001${S}g`);
  assert.equal(C.formatWeight(0, 'metric', R), `0.000${S}g`);
});

test('lb + oz uses the whole oz value for precision and switches after rounding', () => {
  const R = data.rules, S = C.NBSP, oz = R.units.gPerOz;
  assert.equal(C.formatWeight(1000, 'imperial', R), `2${S}lb 3.3${S}oz`);
  assert.equal(C.formatWeight(oz * 32.512, 'imperial', R), `2${S}lb 0.5${S}oz`);
  assert.equal(C.formatWeight(oz * 32, 'imperial', R), `2${S}lb 0.0${S}oz`);
  assert.equal(C.formatWeight(906.9, 'imperial', R), `2${S}lb 0.0${S}oz`);
  assert.equal(C.formatWeight(oz * 31.9, 'imperial', R), `31.9${S}oz`);
  assert.equal(C.formatWeight(oz * 47.97, 'imperial', R), `3${S}lb 0.0${S}oz`);
});

test('validation catches broken data without throwing, naming file and key', () => {
  const cases = [
    [(d) => { delete d.presets.methods; }, 'presets.json', 'methods'],
    [(d) => { delete d.presets.ovens; }, 'presets.json', 'ovens'],
    [(d) => { d.yeast.grid[2] = null; }, 'yeast.json', 'grid[2]'],
    [(d) => { delete d.yeast.types.instant.label; }, 'yeast.json', 'types.instant.label'],
    [(d) => { d.presets.styles.roman = 7; }, 'presets.json', 'styles.roman'],
    [(d) => { d.rules.rounding.g = [{ below: 10 }]; }, 'rules.json', 'rounding.g[0].decimals'],
    [(d) => { d.rules.rounding.g = [{ below: 10, decimals: 1 }]; }, 'rules.json', 'rounding.g[0].below'],
    [(d) => { d.presets.presets['neapolitan.direct.home'].time.min = 0; }, 'presets.json', 'presets.neapolitan.direct.home.time.min'],
    [(d) => { d.presets.presets['neapolitan.biga.home'].prefTime.min = -1; d.presets.presets['neapolitan.biga.home'].prefTime.default = 1; },
      'presets.json', 'presets.neapolitan.biga.home.prefTime.min'],
    [(d) => { delete d.yeast.prefermentCaps.biga.tableFactor; }, 'yeast.json', 'prefermentCaps.biga.tableFactor'],
    [(d) => { d.rules.defaultUnits.value = 'cubits'; }, 'rules.json', 'defaultUnits.value'],
  ];
  for (const [mutate, file, key] of cases) {
    const bad = structuredClone(data);
    mutate(bad);
    let errs;
    assert.doesNotThrow(() => { errs = C.validateData(bad); }, key);
    assert.ok(errs.some((e) => e.file === file && e.key === key), `${key}: ${JSON.stringify(errs)}`);
  }
});

test('slider ranges narrow by oven and method as rules.json rangeNarrowing says', () => {
  const N = data.rules.rangeNarrowing, P = data.presets.presets;
  for (const style of Object.keys(data.presets.styles)) {
    for (const m of Object.keys(data.presets.methods)) {
      const home = P[`${style}.${m}.home`], wood = P[`${style}.${m}.wood`];
      assert.equal(home.hydration.max - wood.hydration.max, N.homeHydrationMaxDelta[style], `${style}.${m} hydration`);
      assert.equal(wood.sugar.max - home.sugar.max, N.woodSugarMaxDelta[style], `${style}.${m} sugar`);
      for (const oven of ['home', 'wood']) {
        const p = P[`${style}.${m}.${oven}`], direct = P[`${style}.direct.${oven}`];
        if (m === 'biga') assert.equal(p.hydration.min - direct.hydration.min, N.bigaHydrationMinDelta);
        if (m !== 'direct') assert.ok(p.time.max <= N.prefermentTimeMaxH);
      }
    }
    // SDD: wood Neapolitan gets no oil or sugar at all.
  }
  for (const m of Object.keys(data.presets.methods)) {
    const g = P[`neapolitan.${m}.wood`];
    for (const f of ['oil', 'sugar']) assert.deepEqual([g[f].min, g[f].max, g[f].default], [0, 0, 0]);
  }
});

test('oven rules in rules.json match the presets (Neapolitan)', () => {
  const nr = data.rules.ovenRules.neapolitan;
  for (const m of Object.keys(data.presets.methods)) {
    const home = data.presets.presets[`neapolitan.${m}.home`];
    const wood = data.presets.presets[`neapolitan.${m}.wood`];
    assert.equal(home.hydration.default - wood.hydration.default, nr.homeHydrationDelta);
    assert.equal(home.hydration.max - wood.hydration.max, nr.homeHydrationMaxDelta);
    assert.equal(home.sugar.default, nr.homeSugarPercent);
    assert.equal(wood.sugar.default, nr.woodSugarPercent);
    assert.equal(wood.oil.default, nr.woodOilPercent);
  }
});

test('final-dough hydration max is 100% for every preset', () => {
  for (const [k, p] of Object.entries(data.presets.presets)) assert.equal(p.hydration.max, 100, k);
});
