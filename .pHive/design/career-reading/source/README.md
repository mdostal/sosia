# The pieces of career-reading

`node .pHive/design/career-reading/source/build.mjs` makes the two pages, `node .../source/shoot.mjs` the pictures and every check (`pictures`, `widths` or `behaviour` for one part; `SIZES=320,1440text` for some widths). Holding comes from `../../career-hold/source/`, Home from `../../real-twin/source/home.html`, the shell and the marks from `../../career-marks/source/`.

| File | What it is |
| --- | --- |
| `reading.js`, `reading.css` | `Reading`: every word of the reading, its card, the sources, the line on Home. For rt-74 |
| `website.js` | `Site`: every state of the pages of a website. For rt-70 |
| `data.js` | the made-up papers and pages, and every state by its name |
| `add.html` | `?state=before`, `before-website`, `start-failed`, `here`, `unlooked`, `few`, `one`, `fresh`, `running`, `early`, `restarted`, `running-failed`, `stop-failed`, `stopped`, `limit`, `signed-out`, `offline`, `model-down`, `other`, `no-model`, `no-model-later`, `pass`, `done`, `done-failed`, `done-shut`, `nothing`, `empty`, `look`, `mirror`, `loading`, `unknown`; `&list=goes`, `held`, `close`, `failed`; `&site=ask`, `looking`, `list`, `had`, `none`, `sixty`, `one`, `notext`, `away`, `unreached`, `notype`, `taking`, `some`, `taken`, `mirror`, and `&closed` with it; `&live=1`; with `running`, `&comes=limit`, `signed_out`, `offline`, `model_down`, `other`, `no_model` (it stops while the page is open); `&fail=1` |
| `home.html` | `?state=running`, `limit`, `signed-out`, `offline`, `model-down`, `other`, `no-model-later`, `pass`, `done`, `done-failed`, `done-shut`; `&own` |

All take `?theme=dark` and `?motion=reduce`. Pressed, a paper is done every 0.9 seconds.
