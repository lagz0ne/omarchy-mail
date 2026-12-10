import { readFileSync } from "node:fs";

const outfile = Bun.argv[Bun.argv.indexOf("--outfile") + 1] ?? "dist/server";

const metafile =
  Bun.argv.find((a) => a.startsWith("--metafile="))?.slice("--metafile=".length) ??
  "dist/meta.json";

const binding =
  /require\(`\.\.\/bin\/napi-v6\/\$\{process\.platform\}\/\$\{process\.arch\}\/onnxruntime_binding\.node`\)/;

const built = await Bun.build({
  entrypoints: ["cmds/host.ts", "cmds/telemetry-worker.ts", "cmds/embed-worker.ts"],
  compile: { outfile },
  bytecode: true,
  format: "esm",
  minify: true,
  sourcemap: "linked",
  metafile: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "embedding-runtime",
      setup(build) {
        build.onResolve({ filter: /^sharp$/ }, () => ({ path: "sharp", namespace: "absent" }));
        build.onLoad({ filter: /.*/, namespace: "absent" }, () => ({
          contents: "export default {};",
          loader: "js",
        }));
        build.onLoad({ filter: /transformers\.node\.mjs$/ }, (file) => ({
          contents: readFileSync(file.path, "utf8").replace(
            'requireFromHere("onnxruntime-node")',
            'require("onnxruntime-node")',
          ),
          loader: "js",
        }));
        build.onLoad({ filter: /onnxruntime-node[\\/]dist[\\/]binding\.js$/ }, (file) => {
          const source = readFileSync(file.path, "utf8");
          if (!binding.test(source)) throw new Error("onnxruntime-node binding.js changed shape");
          return {
            contents: source.replace(binding, "require(process.env.MAIL_ORT_BINDING)"),
            loader: "js",
          };
        });
      },
    },
  ],
});

if (!built.success) {
  for (const line of built.logs) console.error(line);
  process.exit(1);
}

await Bun.write(metafile, JSON.stringify(built.metafile));
console.log(`built ${built.outputs.map((o) => o.path).join(", ")}`);
