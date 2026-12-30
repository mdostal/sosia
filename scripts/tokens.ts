// The design tokens: .pHive/brand/tokens.json made into web/src/tokens.css,
// and what scripts/check-tokens looks for. No dependency on purpose.

export interface Token {
  value: string | number | (string | number)[];
  type: string;
  description?: string;
  $extensions?: {
    sosia?: {
      /** The value with less motion. */
      lessMotion?: string;
      /** A distance is never more than this part of the window. */
      atMost?: string;
      /** The word css has for this curve. */
      css?: string;
    };
  };
}
type Group = Record<string, Token>;
export interface Pair {
  on: string;
  use: string;
  atLeast: number;
}
/** A brand font from a Fontsource package: its files are named <package>-<subset>-<weight>-<style>.woff2. */
export interface FontFace {
  family: string;
  package: string;
  weights: number[];
  italic: number[];
  /** Subset name to the letters in it, as a unicode-range. */
  subsets: Record<string, string>;
}
export interface Tokens {
  color: { light: Group; dark: Group };
  typography: Group;
  spacing: Group;
  "border-radius": Group;
  minimum: Group;
  motion: Record<"duration" | "easing" | "distance" | "scale" | "hand", Group>;
  $extensions: { sosia: { contrast: Pair[]; fonts?: { faces: FontFace[] } } };
}

type Declarations = [name: string, value: string][];
interface Block {
  selector: string;
  /** The @media around it. */
  media?: string;
  declarations: Declarations;
}

const LESS_MOTION = "(prefers-reduced-motion: reduce)";

function cssValue(token: Token): string {
  const { value, type } = token;
  const { atMost, css } = token.$extensions?.sosia ?? {};
  if (css) return css;
  if (type === "cubicBezier" && Array.isArray(value)) return `cubic-bezier(${value.join(", ")})`;
  if (type === "fontFamily" && Array.isArray(value)) return value.map((name) => (/^(?:serif|sans-serif|system-ui)$/.test(String(name)) ? name : `"${name}"`)).join(", ");
  return atMost ? `min(${value}, ${atMost})` : String(value);
}

/** Sizes of letters are in rem, so they grow with the text size set in the browser. 1rem is 16px. */
const textSize = (token: Token) => `${parseFloat(String(token.value)) / 16}rem`;

const named = (prefix: string, group: Group, value = cssValue): Declarations => Object.entries(group).map(([name, token]) => [`--${prefix}${name}`, value(token)]);

function motion(tokens: Tokens, less = false): Declarations {
  const all = Object.values(tokens.motion).flatMap((group) => Object.entries(group));
  if (!less) return all.map(([name, token]) => [`--mo-${name}`, cssValue(token)]);
  return all.flatMap(([name, token]): Declarations => {
    const value = token.$extensions?.sosia?.lessMotion;
    return value === undefined ? [] : [[`--mo-${name}`, value]];
  });
}

function blocks(tokens: Tokens): Block[] {
  const colours = (theme: "light" | "dark"): Declarations => [["color-scheme", theme], ...named("", tokens.color[theme])];
  const sizes = Object.entries(tokens.typography).map(([name, token]): [string, string] =>
    name.startsWith("scale-") ? [`--text-${name.slice("scale-".length)}`, textSize(token)] : [`--${name}`, cssValue(token)],
  );
  const { text, ...minimum } = tokens.minimum;
  return [
    { selector: ':root, [data-theme="light"]', declarations: colours("light") },
    { selector: ':root:not([data-theme="light"])', media: "(prefers-color-scheme: dark)", declarations: colours("dark") },
    { selector: '[data-theme="dark"]', declarations: colours("dark") },
    {
      selector: ":root",
      declarations: [
        ...sizes,
        ...(text ? named("min-", { text }, textSize) : []),
        ...named("min-", minimum),
        ...named("space-", tokens.spacing),
        ...named("radius-", tokens["border-radius"]),
        ...motion(tokens),
      ],
    },
    { selector: ':root:not([data-motion="full"])', media: LESS_MOTION, declarations: motion(tokens, true) },
    { selector: ':root[data-motion="reduce"]', declarations: motion(tokens, true) },
  ];
}

/** Every woff2 file the faces name, as Vite resolves it from web/: "@fontsource/<name>/files/<file>". */
export function fontFiles(tokens: Tokens): { face: FontFace; subset: string; weight: number; style: "normal" | "italic"; url: string }[] {
  return (tokens.$extensions.sosia.fonts?.faces ?? []).flatMap((face) =>
    Object.keys(face.subsets).flatMap((subset) =>
      [...face.weights.map((weight) => [weight, "normal"] as const), ...face.italic.map((weight) => [weight, "italic"] as const)].map(([weight, style]) => ({
        face,
        subset,
        weight,
        style,
        url: `${face.package}/files/${face.package.slice(face.package.lastIndexOf("/") + 1)}-${subset}-${weight}-${style}.woff2`,
      })),
    ),
  );
}

/** One @font-face per file. The window serves the files itself; until one has come, the fallback in the stack is shown. */
function fontFaces(tokens: Tokens): string[] {
  return fontFiles(tokens).map(
    ({ face, subset, weight, style, url }) =>
      `@font-face {\n  font-family: "${face.family}";\n  font-style: ${style};\n  font-weight: ${weight};\n  font-display: swap;\n  src: url("${url}") format("woff2");\n  unicode-range: ${face.subsets[subset]};\n}\n`,
  );
}

/** The whole of web/src/tokens.css. */
export function toCss(tokens: Tokens): string {
  const body = blocks(tokens).map(({ selector, media, declarations }) => {
    const pad = media ? "  " : "";
    const rule = `${pad}${selector} {\n${declarations.map(([name, value]) => `${pad}  ${name}: ${value};\n`).join("")}${pad}}\n`;
    return media ? `@media ${media} {\n${rule}}\n` : rule;
  });
  return `/* Made from .pHive/brand/tokens.json by scripts/check-tokens --write. Do not edit by hand.
   The theme follows the computer; data-theme="light" or "dark" overrides it, on <html> or on one part of a page.
   The --mo- names are those of motion.css, which has the classes. */
${[...fontFaces(tokens), ...body].join("\n")}`;
}

/** The rules of a style sheet without strings that hold braces; @media one level deep. */
function parse(css: string): Block[] {
  const found: Block[] = [];
  const open: string[] = [];
  let text = "";
  const tidy = (part: string) => part.replace(/\s+/g, " ").trim();
  const keep = () => {
    const at = text.indexOf(":");
    const selector = open.at(-1);
    if (at > 0 && selector !== undefined && !selector.startsWith("@")) {
      const media = open.find((name) => name.startsWith("@media"))?.slice("@media".length).trim();
      let block = found.find((known) => known.selector === selector && known.media === media);
      if (!block) found.push((block = { selector, ...(media ? { media } : {}), declarations: [] }));
      block.declarations.push([text.slice(0, at).trim(), tidy(text.slice(at + 1))]);
    }
    text = "";
  };
  for (const char of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (char === "{") {
      open.push(tidy(text));
      text = "";
    } else if (char === ";") keep();
    else if (char === "}") {
      keep();
      open.pop();
    } else text += char;
  }
  return found;
}

const place = ({ selector, media }: Block) => (media ? `${selector} in @media ${media}` : selector);

/** What the browser would use for a name in a block: the last one wins. */
const valuesOf = (block: Block | undefined) => new Map(block?.declarations ?? []);

/** Every token whose value in tokens.css is not the one in tokens.json. */
export function compareCss(tokens: Tokens, css: string): string[] {
  const problems: string[] = [];
  const expected = blocks(tokens);
  const actual = parse(css);
  const same = (a: Block) => (b: Block) => a.selector === b.selector && a.media === b.media;
  for (const block of expected) {
    const values = valuesOf(actual.find(same(block)));
    for (const [name, value] of block.declarations) {
      const has = values.get(name);
      if (has !== value) problems.push(`${name} (${place(block)}) is ${value} in tokens.json, ${has ?? "missing"} here`);
    }
  }
  for (const block of actual) {
    const known = valuesOf(expected.find(same(block)));
    for (const name of valuesOf(block).keys()) if (!known.has(name)) problems.push(`${name} (${place(block)}) is not in tokens.json`);
  }
  if (!problems.length && css !== toCss(tokens)) problems.push("the values agree, but the file is not as made: run scripts/check-tokens --write");
  return problems;
}

/** Every --mo- token that motion.css sets to another value: whichever file comes last would win. */
export function compareMotion(tokens: Tokens, css: string): string[] {
  const rules = parse(css);
  const curves = new Set(Object.entries(tokens.motion.easing).flatMap(([name, token]) => (token.$extensions?.sosia?.css ? [`--mo-${name}`] : [])));
  return blocks(tokens).flatMap((block) => {
    const values = valuesOf(rules.find((rule) => rule.selector === block.selector && rule.media === block.media));
    return block.declarations.flatMap(([name, value]) => {
      // motion.css writes ease-out and linear out, so those two have no name there.
      if (!name.startsWith("--mo-") || (curves.has(name) && !values.has(name))) return [];
      const has = values.get(name);
      return has === value ? [] : [`${name} (${place(block)}) is ${value} in tokens.json, ${has ?? "missing"} here`];
    });
  });
}

function luminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return NaN;
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2, from 1 to 21. NaN when a colour is not written as #rrggbb. */
export function contrastRatio(a: string, b: string): number {
  const [one, two] = [luminance(a), luminance(b)];
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

/** Every listed pair below its limit, in light or dark. A pair that cannot be measured fails too. */
export function checkContrast(tokens: Tokens): string[] {
  const pairs = tokens.$extensions.sosia.contrast;
  if (!pairs.length) return ["tokens.json lists no contrast pairs"];
  return (["light", "dark"] as const).flatMap((theme) =>
    pairs.flatMap(({ on, use, atLeast }) => {
      const ratio = contrastRatio(String(tokens.color[theme][use]?.value), String(tokens.color[theme][on]?.value));
      if (ratio >= atLeast) return [];
      // Rounded down, so 4.497 is not reported as 4.50.
      return [`${theme}: ${use} on ${on} ${Number.isNaN(ratio) ? "cannot be measured" : `is ${(Math.floor(ratio * 100) / 100).toFixed(2)}`}, needs ${atLeast}`];
    }),
  );
}
