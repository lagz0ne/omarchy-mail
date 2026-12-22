import { dirname, join } from "node:path";

const root = new URL("../..", import.meta.url).pathname;

const outfile = process.argv[2] ?? join(root, "dist/omarchy-mail-native");

const lookups = [
  ['require(import_path9.default.join(packageRoot, "package.json"))', "package.json"],
  ['require(import_path20.default.join(packageRoot, "browsers.json"))', "browsers.json"],
] as const;

const built = await Bun.build({
  entrypoints: [join(root, "cmds/native.ts")],
  external: ["chromium-bidi/*"],
  minify: { syntax: true },
  compile: { outfile },
  plugins: [
    {
      name: "one-file",
      setup: (build) => {
        build.onLoad({ filter: /@gpuix\/native\/index\.js$/ }, async ({ path }) => {
          const source = await Bun.file(path).text();
          const local = "./gpuix-native.linux-x64-gnu.node";
          const lookup = `require('${local}')`;
          if (!source.includes(lookup)) throw new Error("gpuix moved its native library");

          const library = join(dirname(path), "../native-linux-x64-gnu", local);
          const linked = `import embedded from ${JSON.stringify(library)};\n`;
          return { contents: linked + source.replace(lookup, "embedded"), loader: "js" };
        });
        build.onLoad({ filter: /playwright-core\/lib\/coreBundle\.js$/ }, async ({ path }) => {
          const source = { text: await Bun.file(path).text() };
          for (const [lookup, name] of lookups) {
            if (!source.text.includes(lookup)) throw new Error(`Playwright moved ${name}`);

            const json = await Bun.file(join(dirname(path), "..", name)).text();
            source.text = source.text.replace(lookup, () => `(${json})`);
          }
          return { contents: source.text, loader: "js" };
        });
      },
    },
  ],
});

for (const log of built.logs) console.error(log);

console.log(built.success ? `Built ${outfile}` : "The build failed");

process.exit(built.success ? 0 : 1);
