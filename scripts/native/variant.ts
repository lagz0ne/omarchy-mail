// Changes one kind of content in the whole app, to time the rest (this branch only).
const kinds: Record<string, string> = {
  "as it is": "",
  "same words": 'if (type === "text") p.children = "mail";',
  "one weight": "delete s.fontWeight;",
  "no family": "delete s.fontFamily;",
  "words not cut": "delete s.whiteSpace; delete s.textOverflow; delete s.overflow;",
  "no line height": "delete s.lineHeight;",
  "no pictures": 'if (type === "img") type = "div";',
  "no icons": 'if (type === "svg") { type = "div"; delete p.source; }',
  "no roles": 'delete p.role; delete p["aria-label"];',
  "no hover": "delete s.hover; delete s.active; delete s.cursor;",
  "no shadows": "delete s.boxShadow;",
  "no round corners": "for (const k of Object.keys(s)) if (/radius/i.test(k)) delete s[k];",
};

const name = process.argv[2] ?? "";

const kind = kinds[name];

if (kind === undefined) throw new Error(`No kind ${name}`);

const code = `import * as real from "react/jsx-runtime";
import { jsxDEV as dev } from "react/jsx-dev-runtime";
const change = (type, props) => {
  if (typeof type !== "string") return [type, props];
  const p = { ...props };
  const s = p.style ? { ...p.style } : {};
  ${kind}
  if (p.style) p.style = s;
  return [type, p];
};
export const Fragment = real.Fragment;
export const jsx = (type, props, key) => real.jsx(...change(type, props), key);
export const jsxs = (type, props, key) => real.jsxs(...change(type, props), key);
export const jsxDEV = (type, props, key, ...rest) => dev(...change(type, props), key, ...rest);
`;

for (const file of ["jsx-runtime.js", "jsx-dev-runtime.js"]) {
  await Bun.write(new URL(`../../node_modules/@gpuix/react/${file}`, import.meta.url), code);
}
