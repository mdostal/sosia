# The pieces of career-hold

`node .pHive/design/career-hold/source/build.mjs` makes the four pages, `node .../source/shoot.mjs` the pictures and every check. The marks, the shell and the style come from `../../career-marks/source/`, the groups of Settings from `../../real-twin/source/settings.html`.

| File | What it is |
| --- | --- |
| `hold.js`, `hold.css` | `Hold`: every word about holding, the one button, the message when it was not saved, the part of an opened paper. For rt-55 and for brief C (`Hold.does`) |
| `back.js` | `Back`: the report and the question. For rt-44 |
| `add.html` | `?state=some`, `none`, `forty`, `look`, `look-none`, `look-stopped`, `loading`, `list-failed`, `mirror`; `&open=timetable&as=free`, `held`, `health`, `someone`, `unsure`, `unlooked`; `&from=quote`; `&fail=1`; `&slow=1` |
| `states.html` | every state in its three places |
| `settings.html` | `?state=offer`, `counting`, `not-counted`, `report`, `few`, `asked`, `running`, `failed`, `none`, `device`, `mirror`; `&fail=1`; `&count=fail` |
| `gone-back.html` | `?state=done`, `again`, `again-failed`, `device`; `&fail=1` |

All take `?theme=dark` and `?motion=reduce`. Every button that belongs to this drawing works.

```js
const h = { state: "held", by: "words", reason: "tax" }, p = { id: 7, name: "year-end-form-2025.pdf", says: "64 lines" };
Hold.cell(p, h, null);   // the state in a line of "Added lately"
Hold.does(h);            // in the list before "Read my papers"
Hold.button(p, h, null); // Let it go
Hold.said(p, h, "held"); // for the status line
```
