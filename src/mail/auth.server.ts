import { data, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { provider } from "./contract";
import { gmailAuthUrl, gmailExchange, gmailRefresh } from "./gmail.server";
import { googleAuthUrl, googleExchange, googleRefresh } from "./google.server";
import { keyring } from "./keyring.server";
import { microsoftAuthUrl, microsoftExchange, microsoftRefresh } from "./microsoft.server";

const pending = data({
  label: "auth.pending",
  mode: "keyed",
  parse: z.object({ state: z.string(), provider, verifier: z.string(), at: z.number() }),
  key: (p) => ({ state: p.state }),
});

const access = data({
  label: "auth.access",
  mode: "keyed",
  parse: z.object({ account: z.string(), token: z.string(), expires: z.number() }),
  key: (a) => ({ account: a.account }),
});

const pendingFor = tag<number>({ label: "auth.pendingFor", default: 10 * 60_000 });

const challengeOf = operation({
  label: "auth.challenge",
  input: z.string(),
  run: (_, { input }) => new Bun.CryptoHasher("sha256").update(input).digest("base64url"),
});

export const beginSignIn = operation({
  label: "auth.begin",
  input: z.object({ provider }),
  depends: {
    list: pending.atScope.controller,
    challengeOf,
    googleAuthUrl,
    microsoftAuthUrl,
    gmailAuthUrl,
  },
  run: (
    { list, challengeOf, googleAuthUrl, microsoftAuthUrl, gmailAuthUrl },
    { input, random, clock },
  ) => {
    const state = random.uuid();
    const verifier = `${random.uuid()}-${random.uuid()}`;
    const challenge = challengeOf.run({ input: verifier });

    const call = { input: { state, challenge } };
    let url: string;
    switch (input.provider) {
      case "google":
        url = googleAuthUrl.run(call);
        break;
      case "microsoft":
        url = microsoftAuthUrl.run(call);
        break;
      case "gmail":
        url = gmailAuthUrl.run(call);
        break;
    }
    list.set({ state, provider: input.provider, verifier, at: clock.currentTimeMillis() });
    return url;
  },
});

const exchangeBy = operation({
  label: "auth.exchangeBy",
  input: z.object({ provider, code: z.string(), verifier: z.string() }),
  depends: { googleExchange, microsoftExchange, gmailExchange },
  run: async ({ googleExchange, microsoftExchange, gmailExchange }, { input }) => {
    const call = { input: { code: input.code, verifier: input.verifier } };
    switch (input.provider) {
      case "google":
        return googleExchange.run(call);
      case "microsoft":
        return microsoftExchange.run(call);
      case "gmail":
        return gmailExchange.run(call);
    }
  },
});

export const finishSignIn = operation({
  label: "auth.finish",
  input: z.object({ state: z.string(), code: z.string() }),
  depends: {
    list: pending.atScope.controller,
    tokens: access.atScope.controller,
    vault: keyring,
    exchangeBy,
    pendingFor,
  },
  run: async (deps, { input, clock }) => {
    const found = deps.list.of({ state: input.state }).get();
    if (!found) return { kind: "unknown" as const };
    deps.list.delete({ state: input.state });
    if (clock.currentTimeMillis() - found.at > deps.pendingFor) return { kind: "unknown" as const };
    const call = { input: { code: input.code, verifier: found.verifier } };

    const got = await deps.exchangeBy.run({ input: { provider: found.provider, ...call.input } });
    const prefix = { google: "g", microsoft: "m", gmail: "t" }[found.provider];
    const id = `${prefix}-${new Bun.CryptoHasher("sha256")
      .update(got.email.toLowerCase())
      .digest("hex")
      .slice(0, 10)}`;
    await deps.vault.set(`refresh:${id}`, got.refresh);
    deps.tokens.set({ account: id, token: got.access, expires: got.expires });
    return {
      kind: "signed" as const,
      id,
      provider: found.provider,
      email: got.email,
      name: got.name,
    };
  },
});

const aim = z.enum(["mail", "calendar"]);

const refreshBy = operation({
  label: "auth.refreshBy",
  input: z.object({ provider, refresh: z.string(), aim: z.optional(aim) }),
  depends: { googleRefresh, microsoftRefresh, gmailRefresh },
  run: async ({ googleRefresh, microsoftRefresh, gmailRefresh }, { input }) => {
    const call = { input: { refresh: input.refresh } };
    switch (input.provider) {
      case "google":
        return googleRefresh.run(call);
      case "microsoft":
        return microsoftRefresh.run({ input: { refresh: input.refresh, aim: input.aim } });
      case "gmail":
        return gmailRefresh.run(call);
    }
  },
});

export const accessToken = operation({
  label: "auth.token",
  input: z.object({ account: z.string(), provider, aim: z.optional(aim) }),
  depends: { tokens: access.atScope.controller, vault: keyring, refreshBy },
  run: async ({ tokens, vault, refreshBy }, { input, clock, raise }) => {
    const separate = input.aim === "calendar" && input.provider === "microsoft";
    const key = separate ? `${input.account}#calendar` : input.account;
    const kept = tokens.of({ account: key }).get();
    if (kept && kept.expires - 60_000 > clock.currentTimeMillis()) return kept.token;
    const refresh = await vault.get(`refresh:${input.account}`);
    if (!refresh) return raise("SignedOut", { account: input.account });

    const got = await refreshBy.run({
      input: { provider: input.provider, refresh, aim: separate ? "calendar" : undefined },
    });
    if (got.refresh) await vault.set(`refresh:${input.account}`, got.refresh);
    tokens.set({ account: key, token: got.access, expires: got.expires });
    return got.access;
  },
});

export const forgetTokens = operation({
  label: "auth.forget",
  input: z.object({ account: z.string() }),
  depends: { tokens: access.atScope.controller, vault: keyring },
  run: async ({ tokens, vault }, { input }) => {
    tokens.delete({ account: input.account });
    tokens.delete({ account: `${input.account}#calendar` });
    await vault.delete(`refresh:${input.account}`);
  },
});
