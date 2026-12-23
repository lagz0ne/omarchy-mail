import { operation } from "@tinkered/core";
import { z } from "zod/mini";

import { meta } from "./store.server";

export const signedIn = z.object({
  refresh: z.string(),
  access: z.string(),
  expires: z.number(),
  email: z.string(),
  name: z.string(),
});

export const refreshed = z.object({
  access: z.string(),
  expires: z.number(),
  refresh: z.optional(z.string()),
});

export const pulled = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("full"),
    rows: z.array(meta),
    removed: z.array(z.string()),
    cursor: z.string(),
    floor: z.number(),
  }),
  z.object({
    kind: z.literal("delta"),
    rows: z.array(meta),
    removed: z.array(z.string()),
    cursor: z.string(),
  }),
  z.object({ kind: z.literal("reset") }),
]);

export type Pulled = z.infer<typeof pulled>;

export const pullInput = z.object({ access: z.string(), cursor: z.nullable(z.string()) });

const claims = z.object({
  email: z.optional(z.string()),
  preferred_username: z.optional(z.string()),
  name: z.optional(z.string()),
});

export const whoFrom = operation({
  label: "oauth.who",
  input: z.object({ token: z.string(), provider: z.string() }),
  run: (_, { input, raise }) => {
    const part = input.token.split(".")[1] ?? "";
    const found = claims.safeParse(JSON.parse(Buffer.from(part, "base64url").toString() || "{}"));
    const email = found.success ? (found.data.email ?? found.data.preferred_username) : undefined;
    if (!email) return raise("NoIdentity", { provider: input.provider });

    return { email, name: (found.success && found.data.name) || email };
  },
});
