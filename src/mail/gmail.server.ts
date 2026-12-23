import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { origin } from "./config.server";
import { sendJson } from "./net.server";
import { refreshed, signedIn, whoFrom } from "./provider.server";

const client = tag<{ readonly id: string; readonly secret: string }>({
  label: "gmail.client",
  default: {
    id: "406964657835-aq8lmia8j95dhl1a2bvharmfk3t1hgqj.apps.googleusercontent.com",
    secret: "kSmqreRr0qwBWJgbf5Y-PjSU",
  },
});

const authorize = tag<string>({
  label: "gmail.authorize",
  default: "https://accounts.google.com/o/oauth2/auth",
});

const tokenUrl = tag<string>({
  label: "gmail.token",
  default: "https://www.googleapis.com/oauth2/v3/token",
});

const scopes = tag<string>({
  label: "gmail.scopes",
  default: ["https://mail.google.com/", "openid", "email", "profile"].join(" "),
});

const tokens = z.object({
  access_token: z.string(),
  expires_in: z.number(),
  refresh_token: z.optional(z.string()),
  id_token: z.optional(z.string()),
});

const redirectOf = operation({
  label: "gmail.redirect",
  depends: { origin },
  run: ({ origin }) => new URL("/", origin).href.replace(/\/$/, ""),
});

export const gmailAuthUrl = operation({
  label: "gmail.authUrl",
  input: z.object({ state: z.string(), challenge: z.string() }),
  depends: { client, authorize, scopes, redirectOf },
  run: ({ client, authorize, scopes, redirectOf }, { input }) => {
    const url = new URL(authorize);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: client.id,
      scope: scopes,
      state: input.state,
      code_challenge_method: "S256",
      code_challenge: input.challenge,
      access_type: "offline",
      prompt: "consent",
      redirect_uri: redirectOf.run(),
    }).toString();
    return url.href;
  },
});

export const gmailExchange = operation({
  label: "gmail.exchange",
  input: z.object({ code: z.string(), verifier: z.string() }),
  depends: { client, tokenUrl, sendJson, whoFrom, redirectOf },
  run: async ({ client, tokenUrl, sendJson, whoFrom, redirectOf }, { input, clock, raise }) => {
    const got = tokens.parse(
      await sendJson.run({
        input: {
          shape: tokens,
          url: tokenUrl,
          method: "POST",
          form: {
            client_id: client.id,
            client_secret: client.secret,
            grant_type: "authorization_code",
            code: input.code,
            redirect_uri: redirectOf.run(),
            code_verifier: input.verifier,
          },
        },
      }),
    );
    if (!got.refresh_token) return raise("NoRefreshToken", { provider: "gmail" });

    const who = whoFrom.run({ input: { token: got.id_token ?? "", provider: "gmail" } });
    return signedIn.parse({
      refresh: got.refresh_token,
      access: got.access_token,
      expires: clock.currentTimeMillis() + got.expires_in * 1000,
      email: who.email,
      name: who.name,
    });
  },
});

export const gmailRefresh = operation({
  label: "gmail.refresh",
  input: z.object({ refresh: z.string() }),
  depends: { client, tokenUrl, sendJson },
  run: async ({ client, tokenUrl, sendJson }, { input, clock }) => {
    const got = tokens.parse(
      await sendJson.run({
        input: {
          shape: tokens,
          url: tokenUrl,
          method: "POST",
          form: {
            client_id: client.id,
            client_secret: client.secret,
            grant_type: "refresh_token",
            refresh_token: input.refresh,
          },
        },
      }),
    );
    return refreshed.parse({
      access: got.access_token,
      expires: clock.currentTimeMillis() + got.expires_in * 1000,
      refresh: got.refresh_token,
    });
  },
});
