import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";

import { z } from "zod/mini";

import natives from "./ort-files.gen";

const setup = z
  .object({ models: z.string(), ort: z.string(), model: z.string() })
  .parse(workerData);

const shipped = Object.entries(natives);

if (process.env.NODE_ENV === "production" && shipped.length) {
  mkdirSync(setup.ort, { recursive: true });
  for (const [name, from] of shipped) {
    const to = join(setup.ort, name);
    if (!existsSync(to)) writeFileSync(to, readFileSync(from));
  }
  process.env.MAIL_ORT_BINDING = join(setup.ort, "onnxruntime_binding.node");
}

const { pipeline, env } = await import("@huggingface/transformers");
parentPort?.postMessage({ kind: "loaded" });

env.cacheDir = setup.models;
const extract = pipeline("feature-extraction", setup.model, { device: "cpu", dtype: "q8" });

const asked = z.object({ id: z.number(), texts: z.array(z.string()) });

parentPort?.on("message", (raw: unknown) => {
  const job = asked.parse(raw);
  extract
    .then((run) => run(job.texts, { pooling: "mean", normalize: true }))
    .then((out) => {
      const dim = out.dims.at(-1) ?? 0;
      const flat = Float32Array.from(out.data);
      parentPort?.postMessage({ kind: "vectors", id: job.id, dim, flat }, [flat.buffer]);
    })
    .catch((error: unknown) =>
      parentPort?.postMessage({ kind: "failed", id: job.id, error: String(error) }),
    );
});

try {
  await extract;
  parentPort?.postMessage({ kind: "ready" });
} catch (error) {
  parentPort?.postMessage({ kind: "broken", error: String(error) });
}
