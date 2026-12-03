/*
 * Pancake's Pizza Calculator - pure calculation module.
 * No tunable numbers live here: every default, range, factor and table value
 * comes from the data/*.json files passed in as `data` = {presets, yeast, rules}.
 * Works as a classic <script> (window.PizzaCalc) and via require() in Node.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PizzaCalc = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // What each slider measures, so units can convert it. Anything not listed is unit-free.
  var KINDS = {
    ballWeight: 'weight', trayLength: 'length', trayWidth: 'length',
    temp: 'temp', prefTemp: 'temp',
    hydration: 'percent', salt: 'percent', oil: 'percent', sugar: 'percent',
    prefShare: 'percent', prefHydration: 'percent',
    time: 'hours', prefTime: 'hours', pizzas: 'count', trays: 'count', yeastStrength: 'factor'
  };
  var SLIDER_FIELDS = ['default', 'min', 'max', 'step'];
  var REQUIRED_COMMON = ['hydration', 'salt', 'oil', 'sugar', 'time', 'temp'];
  var REQUIRED_BALLS = ['pizzas', 'ballWeight'];
  var REQUIRED_TRAYS = ['trayLength', 'trayWidth', 'trays'];
  var REQUIRED_PREF = ['prefShare', 'prefHydration', 'prefTime', 'prefTemp'];
  var UNIT_SYSTEMS = { metric: 1, imperial: 1 };
  var NBSP = '\u00a0'; // keeps a number and its unit on one line

  function presetKey(style, method, oven) { return style + '.' + method + '.' + oven; }
  function isTray(preset) { return !!preset && 'trayLength' in preset; }
  function pct(x) { return x / 100; }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }

  // ------------------------------------------------------------------ yeast
  // Value of one grid row at time t, interpolating log(yeast) against log(time).
  function rowAt(times, row, t, exp) {
    var n = times.length;
    if (t <= times[0]) return row[0] * Math.pow(times[0] / t, exp);
    if (t >= times[n - 1]) return row[n - 1] * Math.pow(times[n - 1] / t, exp);
    for (var i = 0; i < n - 1; i++) {
      if (t <= times[i + 1]) {
        var f = (Math.log(t) - Math.log(times[i])) / (Math.log(times[i + 1]) - Math.log(times[i]));
        return Math.exp(Math.log(row[i]) + f * (Math.log(row[i + 1]) - Math.log(row[i])));
      }
    }
    return row[n - 1];
  }

  // Instant dry yeast % of flour for one fermentation of t hours at T degrees C.
  function idyPercent(yeast, t, T) {
    var grid = yeast.grid, times = yeast.times, ex = yeast.extrapolation;
    var first = grid[0], last = grid[grid.length - 1];
    if (T <= first.tempC) {
      return rowAt(times, first.idy, t, ex.timeExponent) * Math.pow(2, (first.tempC - T) / ex.tempHalvingC);
    }
    if (T >= last.tempC) {
      return rowAt(times, last.idy, t, ex.timeExponent) * Math.pow(2, (last.tempC - T) / ex.tempHalvingC);
    }
    for (var i = 0; i < grid.length - 1; i++) {
      var a = grid[i], b = grid[i + 1];
      if (T <= b.tempC) {
        var ya = Math.log(rowAt(times, a.idy, t, ex.timeExponent));
        var yb = Math.log(rowAt(times, b.idy, t, ex.timeExponent));
        var f = (T - a.tempC) / (b.tempC - a.tempC);
        return Math.exp(ya + f * (yb - ya));
      }
    }
    return NaN;
  }

  function isApproximate(yeast, T) {
    var r = yeast.approximateRange;
    return T > r.minC && T < r.maxC;
  }

  // -------------------------------------------------------------- calculate
  /*
   * inputs: {style, method, oven, yeastType, values: {hydration, salt, ..., yeastStrength}}
   * Values are metric (%, g, cm, h, C). Missing values fall back to preset defaults.
   * Returns weights in grams, plus percentages, warnings (codes) and flags.
   */
  function calculate(inputs, data) {
    var preset = data.presets.presets[presetKey(inputs.style, inputs.method, inputs.oven)];
    if (!preset) throw new Error('No preset for ' + presetKey(inputs.style, inputs.method, inputs.oven));
    var yeast = data.yeast, rules = data.rules;
    var v = {};
    Object.keys(preset).forEach(function (k) {
      var x = inputs.values && inputs.values[k];
      v[k] = isNum(x) ? x : preset[k].default;
    });
    var strength = isNum(inputs.values && inputs.values.yeastStrength) ? inputs.values.yeastStrength : yeast.strength.default;
    var type = yeast.types[inputs.yeastType] ? inputs.yeastType : yeast.defaultType.value;
    var factor = yeast.types[type].factor;
    var warnings = [];
    var maxIdy = yeast.maxIdyPercent.value;

    var totalDough, pieces, pieceWeight;
    if (isTray(preset)) {
      pieces = v.trays;
      pieceWeight = v.trayLength * v.trayWidth * rules.teglia.doughDensity;
    } else {
      pieces = v.pizzas;
      pieceWeight = v.ballWeight;
    }
    totalDough = pieces * pieceWeight;

    var h = pct(v.hydration), s = pct(v.salt), o = pct(v.oil), su = pct(v.sugar);
    var pref = inputs.method !== 'direct';
    var share = pref ? pct(v.prefShare) : 0;

    // Yeast as instant dry % of the flour it goes into, before converting to the chosen type.
    // The cap warning only matters when some flour actually gets this yeast.
    function capped(idy, used) {
      if (idy > maxIdy) { if (used) warnings.push('yeastCapped'); return maxIdy; }
      return idy;
    }
    var mainIdy = idyPercent(yeast, v.time, v.temp) * strength;
    var prefIdy = 0, finalIdy;
    if (pref) {
      var caps = yeast.prefermentCaps[inputs.method];
      var fresh = yeast.types.fresh.factor;
      // Strength applies before the caps, so the caps only act as guards.
      var raw = idyPercent(yeast, v.prefTime, v.prefTemp) * caps.tableFactor * strength;
      prefIdy = Math.min(Math.max(raw, caps.minFreshPercent / fresh), caps.maxFreshPercent / fresh);
      if (prefIdy !== raw) warnings.push(raw > prefIdy ? 'prefYeastCappedHigh' : 'prefYeastCappedLow');
      finalIdy = capped(mainIdy * (1 - yeast.finalDoughReduction.value), share < 1);
    } else {
      finalIdy = capped(mainIdy, true);
    }
    // Total yeast fraction of total flour, in the chosen yeast type's weight.
    var y = (share * pct(prefIdy) + (1 - share) * pct(finalIdy)) * factor;

    var flour = totalDough / (1 + h + s + y + o + su);
    var r = {
      yeastType: type,
      totalDough: totalDough, pieces: pieces, pieceWeight: pieceWeight,
      flour: flour, water: h * flour, salt: s * flour, yeast: y * flour,
      oil: o * flour, sugar: su * flour,
      yeastPercent: y * 100,
      approximate: isApproximate(yeast, v.temp) || (pref && isApproximate(yeast, v.prefTemp)),
      preferment: null, finalDough: null, warnings: warnings
    };

    if (pref) {
      var pf = share * flour;
      var pw = pf * pct(v.prefHydration);
      if (pw > r.water) { pw = r.water; warnings.push('prefWaterExceedsTotal'); }
      var py = pf * pct(prefIdy) * factor;
      r.preferment = {
        flour: pf, water: pw, yeast: py,
        yeastPercent: pct(prefIdy) * factor * 100,
        hydration: pf > 0 ? (pw / pf) * 100 : 0,
        total: pf + pw + py
      };
      var ff = flour - pf;
      var fy = r.yeast - py;
      r.finalDough = {
        preferment: r.preferment.total,
        flour: ff, water: r.water - pw, salt: r.salt, yeast: fy, oil: r.oil, sugar: r.sugar,
        total: r.preferment.total + ff + (r.water - pw) + r.salt + fy + r.oil + r.sugar
      };
    }
    return r;
  }

  // ------------------------------------------------------------- validation
  // Returns a list of {file, key, message}; empty when the data is usable.
  function validateData(data) {
    var errs = [];
    function err(file, key, message) { errs.push({ file: file, key: key, message: message }); }
    function needNum(file, key, x) { if (!isNum(x)) err(file, key, 'missing or not a number'); return isNum(x); }
    function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
    function needLabel(file, key, x) { if (typeof x !== 'string' || !x) err(file, key, 'missing or not text'); }
    function labels(file, key, obj) {
      if (!isObj(obj)) { err(file, key, 'missing'); return false; }
      Object.keys(obj).forEach(function (k) { needLabel(file, key + '.' + k, obj[k]); });
      return true;
    }
    function slider(file, key, sl) {
      if (!sl || typeof sl !== 'object') { err(file, key, 'missing'); return; }
      var ok = true;
      SLIDER_FIELDS.forEach(function (f) { ok = needNum(file, key + '.' + f, sl[f]) && ok; });
      if (!ok) return;
      if (sl.min > sl.max) err(file, key, 'min (' + sl.min + ') is above max (' + sl.max + ')');
      if (sl.default < sl.min || sl.default > sl.max) {
        err(file, key + '.default', 'default ' + sl.default + ' is outside [' + sl.min + ', ' + sl.max + ']');
      }
      if (!(sl.step > 0)) err(file, key + '.step', 'step must be above 0');
    }

    var P = data.presets, Y = data.yeast, R = data.rules;
    if (!isObj(P) || !isObj(P.presets)) err('presets.json', 'presets', 'missing');
    else {
      var listsOk = true;
      ['styles', 'methods', 'ovens'].forEach(function (k) { listsOk = labels('presets.json', k, P[k]) && listsOk; });
      if (listsOk) {
        Object.keys(P.styles).forEach(function (st) {
          Object.keys(P.methods).forEach(function (m) {
            Object.keys(P.ovens).forEach(function (ov) {
              var key = presetKey(st, m, ov), p = P.presets[key];
              if (!isObj(p)) { err('presets.json', 'presets.' + key, 'missing'); return; }
              var req = REQUIRED_COMMON.concat(isTray(p) ? REQUIRED_TRAYS : REQUIRED_BALLS);
              if (m !== 'direct') req = req.concat(REQUIRED_PREF);
              req.forEach(function (f) { slider('presets.json', 'presets.' + key + '.' + f, p[f]); });
              // Log-space interpolation needs times above zero.
              ['time', 'prefTime'].forEach(function (f) {
                if (p[f] && isNum(p[f].min) && !(p[f].min > 0)) err('presets.json', 'presets.' + key + '.' + f + '.min', 'must be above 0 hours');
              });
            });
          });
        });
      }
      var d = P.defaultSelection;
      if (!isObj(d) || !listsOk || !P.styles[d.style] || !P.methods[d.method] || !P.ovens[d.oven]) {
        err('presets.json', 'defaultSelection', 'missing or names an unknown style/method/oven');
      }
    }

    if (!isObj(Y)) err('yeast.json', '(file)', 'missing');
    else {
      if (!Array.isArray(Y.times) || Y.times.length < 2) err('yeast.json', 'times', 'needs at least two times');
      else {
        Y.times.forEach(function (t, i) {
          if (!(t > 0)) err('yeast.json', 'times[' + i + ']', 'must be a positive number');
          if (i && !(t > Y.times[i - 1])) err('yeast.json', 'times[' + i + ']', 'times must increase');
        });
      }
      if (!Array.isArray(Y.grid) || Y.grid.length < 2) err('yeast.json', 'grid', 'needs at least two rows');
      else {
        Y.grid.forEach(function (row, i) {
          var k = 'grid[' + i + ']';
          if (!isObj(row)) { err('yeast.json', k, 'must be an object with tempC and idy'); return; }
          if (!needNum('yeast.json', k + '.tempC', row.tempC)) return;
          if (i && isObj(Y.grid[i - 1]) && !(row.tempC > Y.grid[i - 1].tempC)) err('yeast.json', k + '.tempC', 'temperatures must increase');
          if (!Array.isArray(row.idy) || !Y.times || row.idy.length !== Y.times.length) {
            err('yeast.json', k + '.idy', 'needs one value per time');
            return;
          }
          row.idy.forEach(function (x, j) { if (!(x > 0)) err('yeast.json', k + '.idy[' + j + ']', 'must be a positive number'); });
        });
      }
      var ex = isObj(Y.extrapolation) ? Y.extrapolation : {};
      needNum('yeast.json', 'extrapolation.timeExponent', ex.timeExponent);
      needNum('yeast.json', 'extrapolation.tempHalvingC', ex.tempHalvingC);
      needNum('yeast.json', 'approximateRange.minC', Y.approximateRange && Y.approximateRange.minC);
      needNum('yeast.json', 'approximateRange.maxC', Y.approximateRange && Y.approximateRange.maxC);
      needNum('yeast.json', 'maxIdyPercent.value', Y.maxIdyPercent && Y.maxIdyPercent.value);
      slider('yeast.json', 'strength', Y.strength);
      if (!isObj(Y.types) || !Y.types.fresh) err('yeast.json', 'types.fresh', 'missing');
      if (isObj(Y.types)) {
        Object.keys(Y.types).forEach(function (k) {
          var t = Y.types[k];
          if (!isObj(t)) { err('yeast.json', 'types.' + k, 'missing'); return; }
          needNum('yeast.json', 'types.' + k + '.factor', t.factor);
          needLabel('yeast.json', 'types.' + k + '.label', t.label);
        });
      }
      if (!isObj(Y.defaultType) || !isObj(Y.types) || !isObj(Y.types[Y.defaultType.value])) err('yeast.json', 'defaultType.value', 'must name one of types');
      var fr = Y.finalDoughReduction;
      if (isObj(fr) && needNum('yeast.json', 'finalDoughReduction.value', fr.value) && isNum(fr.min) && isNum(fr.max) &&
          (fr.value < fr.min || fr.value > fr.max)) {
        err('yeast.json', 'finalDoughReduction.value', 'outside [' + fr.min + ', ' + fr.max + ']');
      } else if (!isObj(fr)) err('yeast.json', 'finalDoughReduction', 'missing');
      if (isObj(P) && isObj(P.methods)) {
        Object.keys(P.methods).forEach(function (m) {
          if (m === 'direct') return;
          var c = isObj(Y.prefermentCaps) && Y.prefermentCaps[m];
          if (!isObj(c)) { err('yeast.json', 'prefermentCaps.' + m, 'missing'); return; }
          if (needNum('yeast.json', 'prefermentCaps.' + m + '.tableFactor', c.tableFactor) && !(c.tableFactor > 0)) {
            err('yeast.json', 'prefermentCaps.' + m + '.tableFactor', 'must be above 0');
          }
          if (needNum('yeast.json', 'prefermentCaps.' + m + '.minFreshPercent', c.minFreshPercent) &&
              needNum('yeast.json', 'prefermentCaps.' + m + '.maxFreshPercent', c.maxFreshPercent) &&
              c.minFreshPercent > c.maxFreshPercent) {
            err('yeast.json', 'prefermentCaps.' + m, 'minFreshPercent is above maxFreshPercent');
          }
        });
      }
    }

    if (!isObj(R)) err('rules.json', '(file)', 'missing');
    else {
      needNum('rules.json', 'teglia.doughDensity', isObj(R.teglia) && R.teglia.doughDensity);
      if (!isObj(R.defaultUnits) || !UNIT_SYSTEMS[R.defaultUnits.value]) err('rules.json', 'defaultUnits.value', 'must be "metric" or "imperial"');
      var u = isObj(R.units) ? R.units : {};
      ['gPerOz', 'ozPerLb', 'cmPerIn', 'fPerC', 'fOffset', 'lbThresholdOz'].forEach(function (k) { needNum('rules.json', 'units.' + k, u[k]); });
      ['weight', 'length', 'temp'].forEach(function (k) { needNum('rules.json', 'units.imperialSteps.' + k, u.imperialSteps && u.imperialSteps[k]); });
      ['g', 'oz', 'percent'].forEach(function (k) {
        var rows = isObj(R.rounding) && R.rounding[k];
        if (!Array.isArray(rows) || !rows.length) { err('rules.json', 'rounding.' + k, 'missing'); return; }
        rows.forEach(function (row, i) {
          var rk = 'rounding.' + k + '[' + i + ']';
          if (!isObj(row)) { err('rules.json', rk, 'must be an object with below and decimals'); return; }
          if (!(Number.isInteger(row.decimals) && row.decimals >= 0 && row.decimals <= 20)) err('rules.json', rk + '.decimals', 'must be a whole number from 0 to 20');
          var last = i === rows.length - 1;
          if (last && row.below !== null) err('rules.json', rk + '.below', 'the last row must have below: null');
          if (!last && !isNum(row.below)) err('rules.json', rk + '.below', 'must be a number (only the last row is null)');
        });
      });
    }
    return errs;
  }

  // ------------------------------------------------------------------ units
  function toDisplay(value, kind, units, rules) {
    if (units !== 'imperial') return value;
    var u = rules.units;
    if (kind === 'weight') return value / u.gPerOz;
    if (kind === 'length') return value / u.cmPerIn;
    if (kind === 'temp') return value * u.fPerC + u.fOffset;
    return value;
  }
  function fromDisplay(value, kind, units, rules) {
    if (units !== 'imperial') return value;
    var u = rules.units;
    if (kind === 'weight') return value * u.gPerOz;
    if (kind === 'length') return value * u.cmPerIn;
    if (kind === 'temp') return (value - u.fOffset) / u.fPerC;
    return value;
  }

  // Slider range in display units. Imperial ranges snap inwards to the imperial step grid, so
  // every thumb position converts back inside the metric range (no silent clamping).
  function displayRange(slider, kind, units, rules) {
    var conv = kind === 'weight' || kind === 'length' || kind === 'temp';
    if (units !== 'imperial' || !conv) return { min: slider.min, max: slider.max, step: slider.step };
    var step = rules.units.imperialSteps[kind];
    var lo = toDisplay(slider.min, kind, units, rules), hi = toDisplay(slider.max, kind, units, rules);
    var eps = 1e-9;
    var min = snap(Math.ceil(lo / step - eps) * step, step), max = snap(Math.floor(hi / step + eps) * step, step);
    if (min > max) { min = snap(Math.floor(lo / step) * step, step); max = snap(Math.ceil(hi / step) * step, step); }
    return { min: min, max: max, step: step };
  }

  // The number a range input holds for a metric value: converted, clamped to the display
  // range and rounded to its step, exactly like the browser places the thumb.
  function sliderDisplayValue(metric, range, kind, units, rules) {
    var v = toDisplay(metric, kind, units, rules);
    v = Math.min(range.max, Math.max(range.min, v));
    return snap(range.min + Math.round((v - range.min) / range.step) * range.step, range.step);
  }
  function snap(x, step) {
    var d = decimalsOf(step);
    return Number(x.toFixed(d));
  }
  function decimalsOf(step) {
    var s = String(step), i = s.indexOf('.');
    return i < 0 ? 0 : s.length - i - 1;
  }

  function decimalsFor(value, table) {
    var a = Math.abs(value);
    for (var i = 0; i < table.length; i++) {
      if (table[i].below === null || a < table[i].below) return table[i].decimals;
    }
    return table[table.length - 1].decimals;
  }
  function fmt(x, d) {
    var s = x.toFixed(d);
    if (Number(s) === 0) {
      // A real but tiny amount must not read as nothing: show "< 0.001".
      return x > 0 ? '<' + NBSP + Math.pow(10, -d).toFixed(d) : (0).toFixed(d); // also avoids "-0.00"
    }
    return s;
  }

  // Formats a weight in grams for display: "12.5 g", "8.82 oz", "2 lb 3.3 oz".
  // Number and unit are joined by a non-breaking space so they never wrap apart.
  function formatWeight(g, units, rules) {
    if (units !== 'imperial') return fmt(g, decimalsFor(g, rules.rounding.g)) + NBSP + 'g';
    var u = rules.units, oz = g / u.gPerOz;
    // Precision comes from the whole oz value; the lb switch is decided after rounding.
    var d = decimalsFor(oz, rules.rounding.oz);
    var ozR = Number(oz.toFixed(d));
    if (ozR >= u.lbThresholdOz) {
      var lb = Math.floor(ozR / u.ozPerLb), rest = ozR - lb * u.ozPerLb;
      return lb + NBSP + 'lb ' + fmt(rest, d) + NBSP + 'oz';
    }
    return fmt(oz, d) + NBSP + 'oz';
  }
  function formatPercent(p, rules) { return fmt(p, decimalsFor(p, rules.rounding.percent)) + '%'; }

  return {
    KINDS: KINDS,
    presetKey: presetKey,
    isTray: isTray,
    idyPercent: idyPercent,
    isApproximate: isApproximate,
    calculate: calculate,
    validateData: validateData,
    toDisplay: toDisplay,
    fromDisplay: fromDisplay,
    displayRange: displayRange,
    sliderDisplayValue: sliderDisplayValue,
    NBSP: NBSP,
    decimalsOf: decimalsOf,
    formatWeight: formatWeight,
    formatPercent: formatPercent
  };
});
