import { Worker } from "node:worker_threads";

import { capsule, tag } from "@tinkered/core";
import { z } from "zod/mini";

export type EmbedSetup = {
  readonly worker: URL | null;
  readonly models: string;
  readonly ort: string;
  readonly model: string;
};

export type Embedder = {
  readonly on: boolean;
  readonly ready: () => boolean;
  readonly embed: (texts: readonly string[]) => Promise<readonly Float32Array<ArrayBuffer>[]>;
  readonly close: () => Promise<void>;
};

export type OpenEmbedder = (setup: EmbedSetup) => Embedder;

const answer = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("vectors"),
    id: z.number(),
    dim: z.number(),
    flat: z.instanceof(Float32Array),
  }),
  z.object({ kind: z.literal("failed"), id: z.number(), error: z.string() }),
  z.object({ kind: z.literal("loaded") }),
  z.object({ kind: z.literal("ready") }),
  z.object({ kind: z.literal("broken"), error: z.string() }),
]);

const opener = tag<OpenEmbedder>({
  label: "embed.open",
  default: (setup) => {
    const worker = setup.worker;
    if (!worker) {
      return {
        on: false,
        ready: () => false,
        embed: async () => [],
        close: async () => undefined,
      };
    }

    const thread = new Worker(worker, {
      workerData: { models: setup.models, ort: setup.ort, model: setup.model },
    });
    thread.unref();
    const waiting = new Map<
      number,
      { done: (v: readonly Float32Array<ArrayBuffer>[]) => void; fail: (e: Error) => void }
    >();
    let next = 0;
    let ready = false;
    const native = Promise.withResolvers<void>();

    thread.on("message", (raw: unknown) => {
      const got = answer.safeParse(raw);
      if (!got.success || got.data.kind === "broken") return;
      if (got.data.kind === "loaded") {
        native.resolve();
        return;
      }
      if (got.data.kind === "ready") {
        ready = true;
        return;
      }

      const one = waiting.get(got.data.id);
      waiting.delete(got.data.id);
      if (got.data.kind === "failed") {
        one?.fail(new Error(got.data.error));
        return;
      }

      const { dim, flat } = got.data;
      one?.done(
        Array.from({ length: flat.length / dim }, (_, i) => flat.slice(i * dim, (i + 1) * dim)),
      );
    });
    thread.on("exit", () => native.resolve());
    thread.on("error", (error: unknown) => {
      native.resolve();
      for (const one of waiting.values()) one.fail(new Error(String(error)));
      waiting.clear();
    });

    return {
      on: true,
      ready: () => ready,
      embed: (texts) =>
        new Promise((done, fail) => {
          const id = next++;
          waiting.set(id, { done, fail });
          thread.postMessage({ id, texts });
        }),
      // A thread that ends while it loads ONNX Runtime aborts the whole process.
      close: async () => {
        thread.ref();
        await native.promise;
        await thread.terminate();
      },
    };
  },
});

const worker = tag<URL | null>({ label: "embed.worker", default: null });

const models = tag<string>({ label: "embed.models", default: "" });

const ort = tag<string>({ label: "embed.ort", default: "" });

const model = tag<string>({ label: "embed.model", default: "Xenova/multilingual-e5-small" });

export const embedder = capsule({
  label: "embedder",
  config: { open: opener, worker, models, ort, model },
  hooks: {
    async start({ config, next, defer }) {
      await next();
      const door = config.open({
        worker: config.worker,
        models: config.models,
        ort: config.ort,
        model: config.model,
      });
      defer(() => door.close());
      if (door.on) void door.embed(["passage: warm"]).catch(() => undefined);
      return door;
    },
  },
});
