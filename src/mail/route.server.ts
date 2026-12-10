import { join } from "node:path";

import { capsule, operation, tag } from "@tinkered/core";
import { z } from "zod";

import { origin } from "./config.server";
import { mailApi, mailBoard, routeKind } from "./contract";
import { notifier } from "./notify.server";
import { anchorsOf, mailParts, recipeFinds } from "./recipe.server";
import { findMessage, store } from "./store.server";

export type Browser = {
  readonly id: string;
  readonly name: string;
  readonly family: "chromium" | "firefox";
  readonly bins: readonly string[];
  readonly dir: string;
};

const home = tag<string>({ label: "browsers.home" });

const platform = tag<string>({ label: "browsers.platform", default: "linux" });

const catalogs = tag<Readonly<Record<string, readonly Browser[]>>>({
  label: "browsers.catalogs",
  default: {
    linux: [
      {
        id: "chromium",
        name: "Chromium",
        family: "chromium",
        bins: ["chromium", "chromium-browser"],
        dir: ".config/chromium",
      },
      {
        id: "chrome",
        name: "Chrome",
        family: "chromium",
        bins: ["google-chrome-stable", "google-chrome"],
        dir: ".config/google-chrome",
      },
      {
        id: "edge",
        name: "Edge",
        family: "chromium",
        bins: ["microsoft-edge-stable", "microsoft-edge"],
        dir: ".config/microsoft-edge",
      },
      {
        id: "brave",
        name: "Brave",
        family: "chromium",
        bins: ["brave", "brave-browser"],
        dir: ".config/BraveSoftware/Brave-Browser",
      },
      {
        id: "vivaldi",
        name: "Vivaldi",
        family: "chromium",
        bins: ["vivaldi-stable", "vivaldi"],
        dir: ".config/vivaldi",
      },
      {
        id: "firefox",
        name: "Firefox",
        family: "firefox",
        bins: ["firefox"],
        dir: ".mozilla/firefox",
      },
      {
        id: "librewolf",
        name: "LibreWolf",
        family: "firefox",
        bins: ["librewolf"],
        dir: ".librewolf",
      },
      { id: "zen", name: "Zen", family: "firefox", bins: ["zen-browser", "zen"], dir: ".zen" },
      { id: "floorp", name: "Floorp", family: "firefox", bins: ["floorp"], dir: ".floorp" },
    ],
    darwin: [
      {
        id: "chrome",
        name: "Chrome",
        family: "chromium",
        bins: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
        dir: `Library/Application Support/Google/Chrome`,
      },
      {
        id: "edge",
        name: "Edge",
        family: "chromium",
        bins: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
        dir: `Library/Application Support/Microsoft Edge`,
      },
      {
        id: "brave",
        name: "Brave",
        family: "chromium",
        bins: ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
        dir: `Library/Application Support/BraveSoftware/Brave-Browser`,
      },
      {
        id: "chromium",
        name: "Chromium",
        family: "chromium",
        bins: ["/Applications/Chromium.app/Contents/MacOS/Chromium"],
        dir: `Library/Application Support/Chromium`,
      },
      {
        id: "vivaldi",
        name: "Vivaldi",
        family: "chromium",
        bins: ["/Applications/Vivaldi.app/Contents/MacOS/Vivaldi"],
        dir: `Library/Application Support/Vivaldi`,
      },
      {
        id: "firefox",
        name: "Firefox",
        family: "firefox",
        bins: ["/Applications/Firefox.app/Contents/MacOS/firefox"],
        dir: `Library/Application Support/Firefox`,
      },
    ],
    win32: [
      {
        id: "chrome",
        name: "Chrome",
        family: "chromium",
        bins: [
          "C:/Program Files/Google/Chrome/Application/chrome.exe",
          "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
        ],
        dir: "AppData/Local/Google/Chrome/User Data",
      },
      {
        id: "edge",
        name: "Edge",
        family: "chromium",
        bins: [
          "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
          "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
        ],
        dir: "AppData/Local/Microsoft/Edge/User Data",
      },
      {
        id: "brave",
        name: "Brave",
        family: "chromium",
        bins: ["C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe"],
        dir: "AppData/Local/BraveSoftware/Brave-Browser/User Data",
      },
      {
        id: "vivaldi",
        name: "Vivaldi",
        family: "chromium",
        bins: ["~/AppData/Local/Vivaldi/Application/vivaldi.exe"],
        dir: "AppData/Local/Vivaldi/User Data",
      },
      {
        id: "firefox",
        name: "Firefox",
        family: "firefox",
        bins: ["C:/Program Files/Mozilla Firefox/firefox.exe"],
        dir: "AppData/Roaming/Mozilla/Firefox",
      },
    ],
  },
});

const openers = tag<Readonly<Record<string, readonly string[]>>>({
  label: "browsers.openers",
  default: {
    linux: ["xdg-open"],
    darwin: ["open"],
    win32: ["rundll32", "url.dll,FileProtocolHandler"],
  },
});

const reader = tag<(path: string) => Promise<string | null>>({
  label: "browsers.read",
  default: async (path) => {
    const file = Bun.file(path);
    return (await file.exists()) ? file.text() : null;
  },
});

const finder = tag<(bin: string) => boolean>({
  label: "browsers.which",
  default: (bin) => Bun.which(bin) !== null,
});

const spawner = tag<(argv: readonly string[]) => void>({
  label: "browsers.spawn",
  default: (argv) => {
    Bun.spawn([...argv], { stdio: ["ignore", "ignore", "ignore"] }).unref();
  },
});

export const browsers = capsule({
  label: "browsers",
  config: {
    home: home.required,
    platform,
    catalogs,
    openers,
    read: reader,
    which: finder,
    spawn: spawner,
  },
  hooks: {
    async start({ config, next }) {
      await next();
      return {
        home: config.home,
        read: config.read,
        which: config.which,
        spawn: config.spawn,
        catalog: config.catalogs[config.platform] ?? [],
        system: config.openers[config.platform] ?? ["xdg-open"],
      };
    },
  },
});

export type Copy = (text: string, commands: readonly (readonly string[])[]) => Promise<boolean>;

const copier = tag<Copy>({
  label: "clipboard.copy",
  default: async (text, commands) => {
    for (const argv of commands.filter(([bin]) => bin !== undefined && Bun.which(bin) !== null)) {
      const child = Bun.spawn([...argv], {
        stdin: new Blob([text]),
        stdout: "ignore",
        stderr: "ignore",
      });
      if ((await child.exited) === 0) return true;
    }
    return false;
  },
});

const copyCommands = tag<Readonly<Record<string, readonly (readonly string[])[]>>>({
  label: "clipboard.commands",
  default: {
    linux: [["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]],
    darwin: [["pbcopy"]],
    win32: [["clip"]],
  },
});

export const clipboard = capsule({
  label: "clipboard",
  config: { copy: copier, platform, commands: copyCommands },
  hooks: {
    async start({ config, next }) {
      await next();
      const commands = config.commands[config.platform] ?? [];
      return { copy: (text: string) => config.copy(text, commands) };
    },
  },
});

const localState = z
  .string()
  .transform((text, ctx): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      ctx.addIssue({ code: "custom", message: "not JSON" });
      return z.NEVER;
    }
  })
  .pipe(
    z.object({
      profile: z.object({
        info_cache: z.record(
          z.string(),
          z.object({
            name: z.string().catch(""),
            user_name: z.string().catch(""),
          }),
        ),
      }),
    }),
  );

const chromiumProfiles = operation({
  label: "route.profiles.chromium",
  input: z.string(),
  run: (_, { input }) => {
    const state = localState.safeParse(input);
    const profiles = state.success ? Object.entries(state.data.profile.info_cache) : [];
    return profiles
      .toSorted(([a], [b]) => (a === "Default" ? -1 : b === "Default" ? 1 : a.localeCompare(b)))
      .map(([dir, p]) => ({ dir, name: p.name || dir, email: p.user_name }));
  },
});

const iniProfile = z.object({ Name: z.string().min(1), Default: z.string().optional() });

const firefoxProfiles = operation({
  label: "route.profiles.firefox",
  input: z.string(),
  run: (_, { input }) =>
    input
      .split(/^\[/m)
      .filter((block) => /^Profile\d+\]/.test(block))
      .map((block) =>
        Object.fromEntries(
          block
            .split(/\r?\n/)
            .slice(1)
            .map((line) => line.split("="))
            .filter((pair) => pair.length >= 2)
            .map(([key = "", ...value]) => [key.trim(), value.join("=").trim()]),
        ),
      )
      .flatMap((fields) => {
        const profile = iniProfile.safeParse(fields);
        return profile.success ? [profile.data] : [];
      })
      .toSorted((a, b) => Number(b.Default === "1") - Number(a.Default === "1"))
      .map((p) => ({ dir: p.Name, name: p.Name, email: "" })),
});

const systemTarget = {
  id: "system",
  browser: "System default",
  profile: "",
  email: "",
  bin: "",
  dir: "",
  family: "system",
};

export const listTargets = operation({
  label: "route.targets",
  input: z.object({}),
  depends: { browsers, chromiumProfiles, firefoxProfiles },
  run: async ({ browsers: b, chromiumProfiles, firefoxProfiles }) => {
    const found = await Promise.all(
      b.catalog.map(async (browser) => {
        const bin = browser.bins
          .map((one) => (one.startsWith("~/") ? join(b.home, one.slice(2)) : one))
          .find((one) => b.which(one));
        if (!bin) return [];

        const chromium = browser.family === "chromium";
        const file = join(b.home, browser.dir, chromium ? "Local State" : "profiles.ini");
        const text = (await b.read(file)) ?? "";
        const profiles = (chromium ? chromiumProfiles : firefoxProfiles).run({ input: text });
        return profiles.map((p) => ({
          id: `${browser.id}/${p.dir}`,
          browser: browser.name,
          profile: p.name,
          email: p.email,
          bin,
          dir: p.dir,
          family: browser.family,
        }));
      }),
    );
    return [systemTarget, ...found.flat()];
  },
});

export const loadTargets = operation({
  label: "route.targets.load",
  input: z.object({}),
  depends: { listTargets },
  run: async ({ listTargets }) =>
    (await listTargets.run({ input: {} })).map(({ id, browser, profile, email }) => ({
      id,
      browser,
      profile,
      email,
    })),
});

export const launch = operation({
  label: "route.launch",
  input: z.object({ target: z.string(), url: z.string() }),
  depends: { browsers, listTargets },
  run: async ({ browsers: b, listTargets }, { input }) => {
    const found = (await listTargets.run({ input: {} })).find((t) => t.id === input.target);
    if (!found || found.id === "system") {
      b.spawn([...b.system, input.url]);
      return found ? ("opened" as const) : ("fallback" as const);
    }

    const profile =
      found.family === "firefox" ? ["-P", found.dir] : [`--profile-directory=${found.dir}`];
    b.spawn([found.bin, ...profile, input.url]);
    return "opened" as const;
  },
});

const routeRow = z.object({
  id: z.string(),
  kind: routeKind,
  who: z.string(),
  host: z.string(),
  target: z.string(),
  at: z.number(),
  used: z.number(),
  hits: z.number(),
});

export const loadRoutes = operation({
  label: "route.load",
  input: z.object({}),
  depends: { db: store },
  run: ({ db }) =>
    z.array(routeRow).parse(db.query("select * from routes order by kind, who, host").all()),
});

export const putRoute = operation({
  label: "route.put",
  input: z.object({
    kind: routeKind,
    who: z.string(),
    host: z.string(),
    target: z.string(),
    at: z.number(),
  }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    const who = input.who.trim().toLowerCase();
    const host = input.host.trim().toLowerCase();
    const id = `${input.kind}|${who}|${host}`;
    db.query(
      `insert into routes (id, kind, who, host, target, at) values ($id, $kind, $who, $host, $target, $at)
       on conflict (id) do update set target = excluded.target, at = excluded.at`,
    ).run({
      $id: id,
      $kind: input.kind,
      $who: who,
      $host: host,
      $target: input.target,
      $at: input.at,
    });
    return id;
  },
});

export const dropRoute = operation({
  label: "route.drop",
  input: z.object({ id: z.string() }),
  depends: { db: store },
  run: ({ db }, { input }) =>
    db.query("delete from routes where id = $id").run({ $id: input.id }).changes > 0,
});

const useRoute = operation({
  label: "route.use",
  input: z.object({ id: z.string(), at: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) => {
    db.query("update routes set used = $at, hits = hits + 1 where id = $id").run({
      $id: input.id,
      $at: input.at,
    });
  },
});

export const domainOf = operation({
  label: "route.domainOf",
  input: z.string(),
  run: (_, { input }) => input.trim().toLowerCase().split("@").at(-1) ?? "",
});

const fitOf = operation({
  label: "route.fit",
  input: z.object({ rule: z.string(), names: z.array(z.string()) }),
  run: (_, { input }) => {
    if (input.rule === "") return 0;

    const at = input.names.findIndex((n) => n === input.rule || n.endsWith(`.${input.rule}`));
    return at < 0 ? -1 : input.names.length - at;
  },
});

export const matchRoute = operation({
  label: "route.match",
  input: z.object({ kind: routeKind, from: z.string(), host: z.string() }),
  depends: { loadRoutes, domainOf, fitOf },
  run: ({ loadRoutes, domainOf, fitOf }, { input }) => {
    const address = input.from.trim().toLowerCase();
    const names = [address, domainOf.run({ input: address })];
    const host = [input.host.toLowerCase()];

    const fits = loadRoutes
      .run({ input: {} })
      .filter((route) => route.kind === input.kind)
      .map((route) => ({
        route,
        who: fitOf.run({ input: { rule: route.who, names } }),
        site: fitOf.run({ input: { rule: route.host, names: host } }),
      }))
      .filter((f) => f.who > (input.kind === "link" ? -1 : 0) && f.site >= 0)
      .map((f) => ({ route: f.route, score: f.site * 4 + f.who }));

    const [best] = fits.toSorted((a, b) => b.score - a.score || b.route.at - a.route.at);
    return best?.route ?? null;
  },
});

const keyword = tag<RegExp>({
  label: "route.codeWords",
  default:
    /(?<![\p{L}\p{N}])(codes?|otp|passcode|pin|token|one[- ]time|verification|security code|código|codigo|codice|kod|kode|koodi|kód|κωδικός|код|mã|รหัส|رمز|קוד)(?![\p{L}\p{N}])|验证码|驗證碼|認証コード|確認コード|인증\s?번호|인증\s?코드/iu,
});

const candidate = tag<RegExp>({
  label: "route.codeShape",
  default:
    /(?<![\w$€£¥#.,:/-])(\d{3}[ -]\d{3}|\d{4,8}|[A-Z0-9]{3,5}-[A-Z0-9]{3,5}|[A-Z0-9]{6,8})(?![\w.,:/%-])/g,
});

const codeNear = operation({
  label: "route.codeNear",
  input: z.array(z.string()),
  depends: { candidate },
  run: ({ candidate }, { input }) => {
    const codes = input.flatMap((piece) => [...piece.matchAll(candidate)].map((m) => m[1] ?? ""));
    const code = codes.find((c) => /\d/.test(c) && !/^(19|20)\d\d$/.test(c)) ?? "";
    return /^\d{3}[ -]\d{3}$/.test(code) ? code.replaceAll(/[ -]/g, "") : code;
  },
});

export const codeIn = operation({
  label: "route.codeIn",
  input: z.object({ subject: z.string(), text: z.string() }),
  depends: { keyword, codeNear },
  run: ({ keyword, codeNear }, { input }) => {
    const lines = [input.subject, ...input.text.split(/\r?\n/).slice(0, 80)].map((l) =>
      l.replaceAll(/\s+/g, " ").trim(),
    );

    for (const [at, line] of lines.entries()) {
      const hit = keyword.exec(line);
      if (!hit) continue;

      const code = codeNear.run({ input: [line.slice(hit.index), ...lines.slice(at + 1, at + 3)] });
      if (code) return code;
    }
    return "";
  },
});

const signinWords = tag<RegExp>({
  label: "route.signinWords",
  default:
    /(?<![\p{L}\p{N}])(sign[- ]?in|log[- ]?in|login|magic link|secure link|verify (your )?(email|device|account|login|sign)|confirm (your )?(email|account|sign|login)|anmelden|einloggen|anmeldung|se connecter|connexion|iniciar sesión|iniciar sesion|inicia sesión|entrar|fazer login|accedi|accesso|inloggen|aanmelden|zaloguj|войти|вход|đăng nhập|xác nhận|xác minh|giriş yap|masuk)(?![\p{L}\p{N}])|ログイン|サインイン|登录|登入|로그인/iu,
});

const signinButton = tag<RegExp>({
  label: "route.signinButton",
  default:
    /^\s*((sign|log)[- ]?in|login|verify|confirm|continue|anmelden|einloggen|bestätigen|se connecter|connexion|confirmer|iniciar sesión|confirmar|verificar|entrar|accedi|conferma|inloggen|bevestigen|zaloguj|войти|подтвердить|đăng nhập|xác nhận|xác minh|giriş yap|masuk|ログイン|サインイン|確認|登录|登入|确认|로그인)(?![\p{L}\p{N}])/iu,
});

const notSignin = tag<RegExp>({
  label: "route.notSignin",
  default: /unsubscribe|preferences|privacy|support|help|terms|policy|mailto:/i,
});

export const signinIn = operation({
  label: "route.signinIn",
  input: z.object({ subject: z.string(), text: z.string(), html: z.string() }),
  depends: { signinWords, signinButton, notSignin, anchorsOf },
  run: ({ signinWords, signinButton, notSignin, anchorsOf }, { input }) => {
    if (!signinWords.test(`${input.subject}\n${input.text}`)) return null;

    const found = anchorsOf
      .run({ input: input.html })
      .find(
        (a) =>
          /^https:\/\//i.test(a.url) &&
          !notSignin.test(a.url) &&
          a.text.length <= 40 &&
          signinButton.test(a.text) &&
          URL.canParse(a.url),
      );
    if (!found) return null;

    const url = new URL(found.url);
    return { url: url.href, host: url.hostname.toLowerCase(), text: found.text };
  },
});

export const findsOf = operation({
  label: "route.finds",
  input: z.object({ mime: z.instanceof(Uint8Array) }),
  depends: { mailParts, recipeFinds, codeIn, signinIn, domainOf },
  run: async ({ mailParts, recipeFinds, codeIn, signinIn, domainOf }, { input }) => {
    const mail = await mailParts.run({ input: { mime: input.mime } });
    const known = recipeFinds.run({ input: mail });
    const { subject, text, html } = mail;

    const code = known.codeSet
      ? known.code
      : { value: codeIn.run({ input: { subject, text } }), by: "" };
    const link = known.linkSet
      ? known.link
      : { found: signinIn.run({ input: { subject, text, html } }), by: "" };
    return {
      who: domainOf.run({ input: mail.from }),
      code: code.value,
      codeBy: code.by,
      link: link.found && { url: link.found.url, host: link.found.host, text: link.found.text },
      linkBy: link.by,
    };
  },
});

const headOf = operation({
  label: "route.head",
  input: z.instanceof(Uint8Array),
  run: (_, { input }) => {
    const raw = new TextDecoder().decode(input.subarray(0, 64 * 1024));
    const end = raw.search(/\r?\n\r?\n/);
    return (end < 0 ? raw : raw.slice(0, end)).replaceAll(/\r?\n[ \t]+/g, " ").split(/\r?\n/);
  },
});

export const verified = operation({
  label: "route.verified",
  input: z.object({ mime: z.instanceof(Uint8Array), domain: z.string() }),
  depends: { headOf },
  run: ({ headOf }, { input }) => {
    const head = headOf.run({ input: input.mime });
    const line = head.find((l) => /^authentication-results:/i.test(l)) ?? "";
    if (/\bdmarc=pass\b/i.test(line)) return true;

    const from = input.domain.toLowerCase();
    return [...line.matchAll(/\bdkim=pass\b[^;]*?header\.d=([\w.-]+)/gi)].some((m) => {
      const signer = (m[1] ?? "").toLowerCase();
      return signer.includes(".") && (signer === from || from.endsWith(`.${signer}`));
    });
  },
});

const freshFor = tag<number>({ label: "route.freshFor", default: 15 * 60_000 });

const firedBefore = operation({
  label: "route.fired",
  input: z.object({ account: z.string(), pid: z.string(), what: z.string(), at: z.number() }),
  depends: { db: store },
  run: ({ db }, { input }) =>
    db
      .query("insert or ignore into fired values ($account, $pid, $what, $at)")
      .run({ $account: input.account, $pid: input.pid, $what: input.what, $at: input.at })
      .changes === 0,
});

export const targetName = operation({
  label: "route.targetName",
  input: z.string(),
  depends: { listTargets },
  run: async ({ listTargets }, { input }) => {
    const found = (await listTargets.run({ input: {} })).find((t) => t.id === input);
    if (!found) return "the system browser";
    return found.profile ? `${found.browser} · ${found.profile}` : found.browser;
  },
});

const wantedBy = operation({
  label: "route.wanted",
  input: z.string(),
  depends: { loadRoutes, domainOf, fitOf },
  run: ({ loadRoutes, domainOf, fitOf }, { input }) => {
    const names = [input.toLowerCase(), domainOf.run({ input })];
    return loadRoutes
      .run({ input: {} })
      .some(
        (r) =>
          r.kind !== "link" && r.who !== "" && fitOf.run({ input: { rule: r.who, names } }) > 0,
      );
  },
});

const copyFound = operation({
  label: "route.copyFound",
  input: z.object({ rule: z.string(), code: z.string(), domain: z.string(), at: z.number() }),
  depends: { clipboard, notifier, useRoute },
  run: async ({ clipboard, notifier, useRoute }, { input }) => {
    const copied = await clipboard.copy(input.code);
    useRoute.run({ input: { id: input.rule, at: input.at } });
    const title = copied ? `Code ${input.code} copied` : `Code ${input.code}`;
    await notifier.send({ title, body: `From ${input.domain}`, url: "" });
    return copied;
  },
});

const openFound = operation({
  label: "route.openFound",
  input: z.object({
    rule: z.string(),
    target: z.string(),
    url: z.string(),
    host: z.string(),
    at: z.number(),
  }),
  depends: { launch, targetName, notifier, useRoute },
  run: async ({ launch, targetName, notifier, useRoute }, { input }) => {
    await launch.run({ input: { target: input.target, url: input.url } });
    useRoute.run({ input: { id: input.rule, at: input.at } });
    await notifier.send({
      title: `Signed in through ${input.host}`,
      body: `Opened in ${await targetName.run({ input: input.target })}`,
      url: "",
    });
  },
});

const signinRuleFor = operation({
  label: "route.signinRule",
  input: z.object({ from: z.string(), link: z.object({ host: z.string() }).nullable() }),
  depends: { matchRoute },
  run: ({ matchRoute }, { input }) => {
    if (!input.link) return null;

    const route = matchRoute.run({
      input: { kind: "signin", from: input.from, host: input.link.host },
    });
    return route && { id: route.id, target: route.target };
  },
});

const rulesFor = operation({
  label: "route.rulesFor",
  input: z.object({
    from: z.string(),
    code: z.string(),
    link: z.object({ host: z.string() }).nullable(),
  }),
  depends: { matchRoute, signinRuleFor },
  run: ({ matchRoute, signinRuleFor }, { input }) => {
    const code = input.code
      ? matchRoute.run({ input: { kind: "code", from: input.from, host: "" } })
      : null;
    const signin = signinRuleFor.run({ input: { from: input.from, link: input.link } });

    const what = (["none", "copied", "opened", "both"] as const)[(code ? 1 : 0) + (signin ? 2 : 0)];
    return { codeRule: code?.id ?? "", signinRule: signin, what: what ?? "none" };
  },
});

const perform = operation({
  label: "route.perform",
  input: z.object({
    code: z.string(),
    codeRule: z.string(),
    link: z.object({ url: z.string(), host: z.string() }).nullable(),
    signinRule: z.object({ id: z.string(), target: z.string() }).nullable(),
    domain: z.string(),
    at: z.number(),
  }),
  depends: { copyFound, openFound },
  run: async ({ copyFound, openFound }, { input }) => {
    const { domain, at, link, signinRule } = input;
    if (input.codeRule) {
      await copyFound.run({ input: { rule: input.codeRule, code: input.code, domain, at } });
    }
    if (link && signinRule) {
      const { id: rule, target } = signinRule;
      await openFound.run({ input: { rule, target, url: link.url, host: link.host, at } });
    }
  },
});

const actOnFinds = operation({
  label: "route.act",
  input: z.object({
    account: z.string(),
    pid: z.string(),
    from: z.string(),
    mime: z.instanceof(Uint8Array),
    at: z.number(),
  }),
  depends: { findsOf, rulesFor, verified, firedBefore, domainOf, perform, notifier },
  run: async (deps, { input }) => {
    const finds = await deps.findsOf.run({ input: { mime: input.mime } });
    const rules = deps.rulesFor.run({
      input: { from: input.from, code: finds.code, link: finds.link },
    });
    if (rules.what === "none") return rules.what;

    const domain = deps.domainOf.run({ input: input.from });
    const ok = deps.verified.run({ input: { mime: input.mime, domain } });
    const key = { account: input.account, pid: input.pid, at: input.at };
    if (deps.firedBefore.run({ input: { ...key, what: ok ? rules.what : "unverified" } })) {
      return "done" as const;
    }

    if (!ok) {
      await deps.notifier.send({
        title: `Not done by itself: ${domain} is not verified`,
        body: "The mail did not pass its sender checks, so its code or link was left alone.",
        url: "",
      });
      return "unverified" as const;
    }

    await deps.perform.run({
      input: {
        code: finds.code,
        codeRule: rules.codeRule,
        link: finds.link,
        signinRule: rules.signinRule,
        domain,
        at: input.at,
      },
    });
    return rules.what;
  },
});

const skipKinds = tag<readonly string[]>({ label: "route.skipKinds", default: ["spam", "trash"] });

const skipped = operation({
  label: "route.skipped",
  input: z.object({ account: z.string(), folder: z.string() }),
  depends: { db: store, skipKinds },
  run: ({ db, skipKinds }, { input }) => {
    const found = z
      .object({ kind: z.string() })
      .nullable()
      .parse(
        db
          .query("select kind from folders where account = $account and id = $folder")
          .get({ $account: input.account, $folder: input.folder }),
      );
    return found !== null && skipKinds.includes(found.kind);
  },
});

export const arrive = operation({
  label: "route.arrive",
  input: z.object({ account: z.string(), pid: z.string(), mime: z.instanceof(Uint8Array) }),
  depends: {
    findMessage,
    skipped,
    wantedBy,
    actOnFinds,
    freshFor,
    invalidate: mailBoard.invalidate,
  },
  run: async (deps, { input, clock }) => {
    const { findMessage, skipped, wantedBy, actOnFinds, freshFor, invalidate } = deps;
    const found = findMessage.run({ input: { account: input.account, pid: input.pid } });
    if (!found) return "none" as const;

    const at = clock.currentTimeMillis();
    if (at - found.date > freshFor) return "stale" as const;
    if (skipped.run({ input: { account: input.account, folder: found.folder } })) {
      return "skipped" as const;
    }
    if (!wantedBy.run({ input: found.from_addr })) return "none" as const;

    const done = await actOnFinds.run({ input: { ...input, from: found.from_addr, at } });
    if (done !== "none") await invalidate.run({ input: { routes: {} } });
    return done;
  },
});

const rememberRoute = operation({
  label: "link.remember",
  input: z.object({
    remember: z.enum(["none", "host", "sender"]),
    from: z.string(),
    host: z.string(),
    target: z.string(),
    at: z.number(),
  }),
  depends: { domainOf, putRoute, invalidate: mailBoard.invalidate },
  run: async ({ domainOf, putRoute, invalidate }, { input }) => {
    if (input.remember === "none") return "";

    const who = input.remember === "sender" ? domainOf.run({ input: input.from }) : "";
    const host = input.remember === "host" ? input.host : "";
    const id = putRoute.run({
      input: { kind: "link", who, host, target: input.target, at: input.at },
    });
    await invalidate.run({ input: { routes: {} } });
    return id;
  },
});

const senderOf = operation({
  label: "link.sender",
  input: z.string(),
  depends: { findMessage },
  run: ({ findMessage }, { input }) => {
    const at = input.indexOf(":");
    if (at <= 0) return "";

    const found = findMessage.run({
      input: { account: input.slice(0, at), pid: input.slice(at + 1) },
    });
    return found?.from_addr ?? "";
  },
});

const openRouted = operation({
  label: "link.routed",
  input: z.object({ from: z.string(), host: z.string(), url: z.string(), at: z.number() }),
  depends: { matchRoute, useRoute, launch },
  run: async ({ matchRoute, useRoute, launch }, { input }) => {
    const route = matchRoute.run({ input: { kind: "link", from: input.from, host: input.host } });
    if (!route) {
      await launch.run({ input: { target: "system", url: input.url } });
      return { target: "system", how: "default" as const };
    }

    await launch.run({ input: { target: route.target, url: input.url } });
    useRoute.run({ input: { id: route.id, at: input.at } });
    const learned = route.who !== "" || route.host !== "";
    return { target: route.target, how: learned ? ("route" as const) : ("default" as const) };
  },
});

export const openLink = operation({
  label: "link.open.do",
  input: mailApi["link.open"].input,
  depends: { senderOf, rememberRoute, openRouted, launch },
  run: async (deps, { input, clock }) => {
    const url = URL.parse(input.url);
    if (!url || !/^https?:$/.test(url.protocol)) return { kind: "refused" as const };

    const from = deps.senderOf.run({ input: input.id });
    const host = url.hostname.toLowerCase();
    const at = clock.currentTimeMillis();
    if (!input.target) {
      const routed = await deps.openRouted.run({ input: { from, host, url: url.href, at } });
      return { kind: "opened" as const, ...routed };
    }

    const target = input.target;
    await deps.rememberRoute.run({ input: { remember: input.remember, from, host, target, at } });
    await deps.launch.run({ input: { target, url: url.href } });
    return { kind: "opened" as const, target, how: "chosen" as const };
  },
});

export const setRoute = operation({
  label: "route.set.do",
  input: mailApi["route.set"].input,
  depends: { putRoute, invalidate: mailBoard.invalidate },
  run: async ({ putRoute, invalidate }, { input, clock }) => {
    if (input.kind !== "link" && input.who.trim() === "") {
      return { kind: "refused" as const, reason: "no-sender" as const };
    }

    const id = putRoute.run({ input: { ...input, at: clock.currentTimeMillis() } });
    await invalidate.run({ input: { routes: {} } });
    return { kind: "set" as const, id };
  },
});

export const unsetRoute = operation({
  label: "route.drop.do",
  input: mailApi["route.drop"].input,
  depends: { dropRoute, invalidate: mailBoard.invalidate },
  run: async ({ dropRoute, invalidate }, { input }) => {
    if (!dropRoute.run({ input })) return { kind: "gone" as const, id: input.id };

    await invalidate.run({ input: { routes: {} } });
    return { kind: "dropped" as const };
  },
});

export const openSignIn = operation({
  label: "signin.open.do",
  input: mailApi["signin.open"].input,
  depends: { browsers, origin },
  run: ({ browsers: b, origin }, { input }) => {
    b.spawn([...b.system, `${origin}/oauth/start/${input.provider}`]);
    return { kind: "opened" as const };
  },
});

export const copyCode = operation({
  label: "code.copy.do",
  input: mailApi["code.copy"].input,
  depends: { clipboard },
  run: async ({ clipboard }, { input }) => {
    const copied = await clipboard.copy(input.code);
    return copied ? { kind: "copied" as const } : { kind: "unavailable" as const };
  },
});
