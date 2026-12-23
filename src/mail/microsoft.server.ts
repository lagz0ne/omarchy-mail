import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { clients, origin } from "./config.server";
import { sendJson } from "./net.server";
import { refreshed, signedIn, whoFrom } from "./provider.server";

const login = tag<string>({
  label: "microsoft.login",
  default: "https://login.microsoftonline.com/consumers/oauth2/v2.0",
});

const scopes = tag<string>({
  label: "microsoft.scopes",
  default: [
    "offline_access",
    "openid",
    "email",
    "profile",
    "https://outlook.office.com/IMAP.AccessAsUser.All",
    "https://outlook.office.com/SMTP.Send",
  ].join(" "),
});

const calendarScopes = tag<string>({
  label: "microsoft.calendarScopes",
  default: "offline_access https://graph.microsoft.com/Calendars.ReadWrite",
});

const tokens = z.object({
  access_token: z.string(),
  expires_in: z.number(),
  refresh_token: z.optional(z.string()),
  id_token: z.optional(z.string()),
});

const microsoftClient = operation({
  label: "microsoft.client",
  depends: { clients, origin },
  run: ({ clients, origin }, { raise }) => {
    const own = clients.microsoft;
    if (!own) return raise("NotConfigured", { provider: "microsoft" });

    const url = new URL("/", origin);
    url.hostname = "localhost";
    return { ...own, redirect: url.href.replace(/\/$/, "") };
  },
});

export const microsoftAuthUrl = operation({
  label: "microsoft.authUrl",
  input: z.object({ state: z.string(), challenge: z.string() }),
  depends: { microsoftClient, login, scopes, calendarScopes },
  run: ({ microsoftClient, login, scopes, calendarScopes }, { input }) => {
    const own = microsoftClient.run();
    const url = new URL(`${login}/authorize`);
    url.search = new URLSearchParams({
      client_id: own.id,
      redirect_uri: own.redirect,
      response_type: "code",
      response_mode: "query",
      scope: `${scopes} ${calendarScopes}`,
      prompt: "select_account",
      code_challenge: input.challenge,
      code_challenge_method: "S256",
      state: input.state,
    }).toString();
    return url.href;
  },
});

export const microsoftExchange = operation({
  label: "microsoft.exchange",
  input: z.object({ code: z.string(), verifier: z.string() }),
  depends: { microsoftClient, sendJson, whoFrom, login, scopes },
  run: async ({ microsoftClient, sendJson, whoFrom, login, scopes }, { input, clock, raise }) => {
    const own = microsoftClient.run();
    const got = tokens.parse(
      await sendJson.run({
        input: {
          shape: tokens,
          url: `${login}/token`,
          method: "POST",
          form: {
            client_id: own.id,
            scope: scopes,
            code: input.code,
            code_verifier: input.verifier,
            grant_type: "authorization_code",
            redirect_uri: own.redirect,
          },
        },
      }),
    );
    if (!got.refresh_token) return raise("NoRefreshToken", { provider: "microsoft" });

    const who = whoFrom.run({ input: { token: got.id_token ?? "", provider: "microsoft" } });
    return signedIn.parse({
      refresh: got.refresh_token,
      access: got.access_token,
      expires: clock.currentTimeMillis() + got.expires_in * 1000,
      email: who.email,
      name: who.name,
    });
  },
});

export const microsoftRefresh = operation({
  label: "microsoft.refresh",
  input: z.object({ refresh: z.string(), aim: z.optional(z.enum(["mail", "calendar"])) }),
  depends: { microsoftClient, sendJson, login, scopes, calendarScopes },
  run: async ({ microsoftClient, sendJson, login, scopes, calendarScopes }, { input, clock }) => {
    const own = microsoftClient.run();
    const got = tokens.parse(
      await sendJson.run({
        input: {
          shape: tokens,
          url: `${login}/token`,
          method: "POST",
          form: {
            client_id: own.id,
            scope: input.aim === "calendar" ? calendarScopes : scopes,
            refresh_token: input.refresh,
            grant_type: "refresh_token",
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
