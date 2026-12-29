# The Sosia logo

Two people face each other: you on the left, your twin on the right. What you both know rises between them as a book. The space under the noses is the decanter the opening film pours into.

The owner picked it on 2026-12-28 (candidate 12 of direction 1) and wants it **exactly as drawn**. Never redraw, smooth, straighten or simplify a shape. `source/shapes.json` is the master; `build.mjs` makes every other file from it.

## Which file

| For | File |
| --- | --- |
| A light page | `color/logo-color.svg` |
| A dark page | `color/logo-color-dark.svg` |
| One colour, light page or print | `mono/logo-black.svg` |
| One colour, dark page or a photo | `mono/logo-white.svg` |
| Browser tab | `favicon/favicon.svg` (follows light and dark), `favicon/favicon.ico` |
| App and phone icon | `favicon/app-icon.svg`, `app-icon-1024.png`, `apple-touch-icon-180.png` |
| Profile picture, shared links, header | `social/` |
| The opening | `film/` |

## Colours

| Part | Light | Dark |
| --- | --- | --- |
| You | `#f6bb35` | `#f2b632` |
| The twin | `#0d5257` | `#20696c` |
| The book, maroon, the lead colour | `#a0123c` | `#ff93ac` |

## Rules

- **Air:** keep free space around it of at least the width of one upper page, about a tenth of the logo's width.
- **Size:** at least 24 px wide on a screen and 8 mm in print. Only the browser tab goes smaller.
- **The name** beside it is Alegreya ExtraBold.
- You are always on the left, the twin always on the right. Do not mirror it.
- Do not recolour a part, add an outline, a shadow or a gradient, tilt it, or fill the decanter in a still picture.
- On a photo or a busy background, use one colour.

## The opening film

`film/film.js` draws it live from `film/shapes.js`: `SosiaFilm(svg, SOSIA_SHAPES, { film: "A", dark, aspect })` gives `render(seconds)` and `duration`. `aspect` is the width of the svg element divided by its height; the element may fill a window of any shape. The last frame is the logo. The two MP4 files are the same film, 1080 by 1080, without sound. When it plays, and what happens with less motion: `opening` in `../motion.yaml`.
