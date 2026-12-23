import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import type { Row } from "./contract";
import { embedder } from "./embed.server";
import { depthOf, loadMessages, nearestChunks, rankSearch, vectorCoverage } from "./store.server";

export const queryVector = operation({
  label: "meaning.query",
  input: z.string(),
  depends: { embedder },
  run: async ({ embedder }, { input }) => {
    if (!input.trim() || !embedder.ready()) return null;

    const [vec] = await embedder.embed([`query: ${input}`]);
    return vec ?? null;
  },
});

export const loadBox = operation({
  label: "meaning.box",
  input: z.object({
    box: z.string(),
    order: z.optional(z.enum(["-date"])),
    limit: z.optional(z.int().check(z.minimum(1), z.maximum(500))),
  }),
  depends: { loadMessages, queryVector, rankSearch, depthOf },
  run: async ({ loadMessages, queryVector, rankSearch, depthOf }, { input }): Promise<Row[]> => {
    if (!input.box.startsWith("search:")) {
      const limit = input.limit ?? depthOf.run({ input: input.box });
      return loadMessages.run({ input: { ...input, limit } });
    }

    const q = input.box.slice(7);
    const vec = await queryVector.run({ input: q }).catch(() => null);
    return rankSearch.run({ input: { box: input.box, q, vec, limit: input.limit ?? 100 } });
  },
});

const passages = tag<number>({ label: "meaning.passages", default: 12 });

export const nearestMail = operation({
  label: "meaning.nearest",
  input: z.object({
    q: z.string(),
    limit: z.optional(z.number()),
    account: z.optional(z.string()),
  }),
  depends: { embedder, queryVector, nearestChunks, vectorCoverage, passages },
  run: async (deps, { input }) => {
    const coverage = deps.vectorCoverage.run();
    if (!deps.embedder.on) return { kind: "off" as const, coverage };

    const vec = await deps.queryVector.run({ input: input.q });
    if (!vec) return { kind: "loading" as const, coverage };

    const found = deps.nearestChunks.run({
      input: { vec, limit: input.limit ?? deps.passages, account: input.account },
    });
    return { kind: "found" as const, coverage, found };
  },
});
