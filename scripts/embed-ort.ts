import { Glob } from "bun";

const dir = `node_modules/onnxruntime-node/bin/napi-v6/${process.platform}/${process.arch}/`;
const root = new URL(`../${dir}`, import.meta.url);
const names = [...new Glob("*").scanSync(Bun.fileURLToPath(root))].sort();

const lines = names.map((n, i) => `import f${i} from "../${dir}${n}" with { type: "file" };`);
const table = names.map((n, i) => `  ${JSON.stringify(n)}: f${i},`);

await Bun.write(
  new URL("../cmds/ort-files.gen.ts", import.meta.url),
  [
    "// Written by scripts/embed-ort.ts. Do not edit.",
    "// @ts-nocheck: each import is a native file to embed, not a module.",
    ...lines,
    "",
    `export default {${table.length ? `\n${table.join("\n")}\n` : ""}} as unknown as Record<string, string>;`,
    "",
  ].join("\n"),
);
