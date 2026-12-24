import { readFileSync } from "node:fs";

import type { BunPlugin } from "bun";

const binding =
  /require\(`\.\.\/bin\/napi-v6\/\$\{process\.platform\}\/\$\{process\.arch\}\/onnxruntime_binding\.node`\)/;

const plugin: BunPlugin = {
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
};

export default plugin;
