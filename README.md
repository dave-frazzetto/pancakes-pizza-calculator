# Pancake's Pizza Calculator

A single static page that works out flour, water, salt, yeast, oil and sugar for home pizza dough from baker's percentages. It covers four styles (Neapolitan, New York, Roman, al taglio/teglia), three fermentation methods (direct, biga, poolish) and two oven types (home oven, gas/wood oven). It has no backend, no build step and no dependencies. It is named after Pancake, a ragdoll cat.

## Run locally

The page loads its numbers from `data/*.json` with `fetch`, and browsers block that when `index.html` is opened straight from disk. Serve the folder instead:

```sh
python3 -m http.server
```

Then open http://localhost:8000.

## Layout

| Path | What it is |
| --- | --- |
| `index.html` | The page: inline CSS and the UI script |
| `js/calc.js` | The pure calculation function, yeast-table interpolation, data validation, unit conversion and formatting. It works as a browser `<script>` (`window.PizzaCalc`) and through `require()` in Node, so the tests use the same code. |
| `data/presets.json` | One entry per style x method x oven (24 in all). Each slider has `default`, `min`, `max`, `step` and a `note`. |
| `data/yeast.json` | The instant-dry-yeast table (Weekend Bakery), extrapolation rules, yeast-type factors, the yeast-strength slider, the final-dough yeast cut and the preferment yeast caps |
| `data/rules.json` | Teglia dough density, oven rules, how slider ranges narrow by oven and method (`rangeNarrowing`), the default unit system, unit-conversion factors and display rounding |
| `assets/logo.svg` | Logo and favicon |
| `tests/calc.test.js` | Unit tests |

## Tuning values

Every tunable number lives in `data/`, never in the JavaScript. Edit the value and reload the page. Each value sits next to a `note` that gives its source, or says `estimate` when no source gives the number.

- **Defaults and slider ranges:** `data/presets.json`, under `presets["<style>.<method>.<oven>"]`, for example `presets["neapolitan.direct.home"].hydration.default`. All values are metric (%, g, cm, hours, °C). The page converts them for imperial.
- **Teglia dough density:** `data/rules.json` → `teglia.doughDensity` (g/cm², 0.65 by default, so a 40 x 30 cm tray takes 780 g).
- **Yeast:** `data/yeast.json`.
  - `grid` holds instant dry yeast as % of flour by temperature (rows) and hours (`times`). Each cell's note is `WB` (published by Weekend Bakery) or `estimate`.
  - `strength` sets the yeast-strength slider range. 1.0 is the Weekend Bakery level; about 0.35 is the AVPN level.
  - `finalDoughReduction` is the fraction the final-dough yeast is cut by when using a biga or poolish.
  - `prefermentCaps` holds, for the biga and the poolish, a `tableFactor` (the table value is multiplied by it, because a stiff biga ferments slower than the table's dough) and the fresh-yeast limits that guard the result.
  - `types` holds the yeast-type factors (fresh = 3 x instant, active dry = 1.3 x instant).
- **Oven rules:** `data/rules.json` → `ovenRules` records the home vs gas/wood differences. The presets hold these values explicitly for each oven. If you change a rule, change the presets to match: the tests check that the two agree.

On load, the page checks that every required field exists and that every default sits inside its slider range. If something is wrong, it shows an error naming the file and the key.

## How the maths works

- Total dough = number of pizzas x ball weight (teglia: trays x length x width x density).
- Flour = total dough / (1 + hydration + salt + yeast + oil + sugar). The other ingredients are fractions of the flour.
- Yeast comes from the table for the chosen time and temperature. The table is interpolated in log space (log yeast against log time, and log yeast against temperature) and then multiplied by the yeast strength. Between 8 and 18 °C the table has no published data, so the page marks yeast in that range as approximate.
- Biga and poolish:
  - The preferment takes its share of the total flour, at its own hydration.
  - Preferment yeast comes from the table for the preferment's time and temperature, times the method's `tableFactor` and the yeast strength, then capped to the method's range.
  - Final-dough yeast is the direct-method amount for the final time and temperature, cut by `finalDoughReduction`, on the remaining flour.
  - Salt, oil and sugar all go in the final dough. Hydration and salt stay percentages of total flour.
  - If the preferment would need more water than the whole dough has, its water is capped and the page shows a warning.

## Tests

```sh
node --test tests/
```

This needs Node 18 or later and installs nothing. The tests cover hand-checked recipes, the published yeast-table points, the biga and poolish splits, the clamping, unit conversion, formatting and data validation.

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` runs the tests, then publishes `index.html`, `js/`, `data/` and `assets/` to GitHub Pages. It runs on every push to `main` and can also be started by hand from the Actions tab.

One-time setup: in the repository, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
