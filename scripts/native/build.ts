import { dirname, join } from "node:path";

const root = Bun.fileURLToPath(new URL("../..", import.meta.url));

const libraries: Record<string, string> = {
  "linux-x64": "linux-x64-gnu",
  "darwin-arm64": "darwin-arm64",
  "win32-x64": "win32-x64-msvc",
  "win32-arm64": "win32-arm64-msvc",
};

const target = libraries[`${process.platform}-${process.arch}`];

if (!target) throw new Error(`gpuix has no library for ${process.platform}-${process.arch}`);

const windows = { hideConsole: true, title: "Mail", icon: join(root, "assets/icon.ico") };

const outfile = process.argv[2] ?? join(root, "dist/omarchy-mail-native");

const built = await Bun.build({
  entrypoints: [join(root, "cmds/native.ts")],
  minify: { syntax: true },
  compile: { outfile, ...(process.platform === "win32" ? { windows } : {}) },
  plugins: [
    {
      name: "one-file",
      setup: (build) => {
        build.onLoad({ filter: /@gpuix[\\/]native[\\/]index\.js$/ }, async ({ path }) => {
          const source = await Bun.file(path).text();
          const local = `./gpuix-native.${target}.node`;
          const lookup = `require('${local}')`;
          if (!source.includes(lookup)) throw new Error("gpuix moved its native library");

          const library = join(dirname(path), `../native-${target}`, local);
          const linked = `import embedded from ${JSON.stringify(library)};\n`;
          return { contents: linked + source.replace(lookup, "embedded"), loader: "js" };
        });
      },
    },
  ],
});

for (const log of built.logs) console.error(log);

console.log(built.success ? `Built ${outfile}` : "The build failed");

process.exit(built.success ? 0 : 1);
