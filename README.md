# Mail

A small mail client for Omarchy: Gmail and Outlook.com in one window. It is one Bun binary:
`omarchy-mail serve` is the server (page inside) on `127.0.0.1:6245`, run as a user service;
`omarchy-mail` opens the app: it starts the server if it is down, then focuses its window or opens
one (Chromium app mode, own profile, window class `chrome-127.0.0.1__-OmarchyMail`).

Built on [Tinker](https://github.com/lagz0ne/tinkered) from the
[tinker-app](https://github.com/lagz0ne/tinker-app) template.

![Mail: instant actions, invites, live themes, and Claude reading your mail over MCP](docs/media/mail-teaser.gif)

[Watch the film](https://github.com/lagz0ne/omarchy-mail/releases/download/v0.29.0/mail-film.mp4)
· [Download for macOS, Windows or Linux](https://github.com/lagz0ne/omarchy-mail/releases/latest)
· [Website](https://lagz0ne.github.io/omarchy-mail/)

## Install

```bash
./scripts/install.sh
```

Then fill `~/.config/omarchy-mail/env` (the file says where each id comes from) and run
`systemctl --user restart omarchy-mail`. Open **Mail** from the launcher, then **Accounts** →
**Add Gmail** / **Add Outlook**.

## Use

| Keys                   |                                     |
| ---------------------- | ----------------------------------- |
| `Ctrl`/`Alt` + `1`–`9` | open the Nth mailbox in the sidebar |
| `j` / `k`              | next / previous mail                |
| `gg` / `G`             | first / last mail                   |
| `u`                    | mark unread                         |
| `i`                    | load this mail's images once        |
| `Esc`                  | back to the list                    |
| `/`                    | search                              |
| `Ctrl` + `\\`          | fold the sidebar                    |

- Accounts → Appearance: any installed Omarchy theme, or follow the desktop.
- The shield in a mail trusts its sender's domain: its images load by themselves (still through
  the proxy). Accounts → "Images load by themselves from" lists and removes them.
- Drag the edge of the sidebar or the list to resize (double-click resets). Narrow windows show
  one pane at a time.
- New mail in an inbox pops a desktop notification (`notify-send`); the first sync of an account
  stays quiet.

### Routing: which browser opens what

A link in a mail opens in a browser **and profile**, not in Mail's own window. Mail finds the
browsers you have and their profiles: Chromium, Chrome, Edge, Brave and Vivaldi (from each
one's `Local State`), Firefox, LibreWolf, Zen and Floorp (from `profiles.ini`), plus the system
default. Paths for Linux, macOS and Windows are in `browsers.catalogs` in
`src/mail/route.server.ts`; add a browser there.

- Click a link: it opens where its rule says, else in Settings → Routing → "Links open in".
- Shift-click or right-click a link: pick a browser, and remember it for that site or that
  sender. A rule for a site beats a rule for a sender.
- A mail that holds a one-time code or a sign-in link shows it under the sender: copy the code,
  open the link, or switch on "Always copy codes from …" / "Open by itself in …". From then on,
  such a mail from that sender is acted on as it arrives, with a notification.
- Settings → Routing lists every rule, and adds or removes one by hand. A sender is a domain
  (`github.com`, which also covers its subdomains) or one address.

The automatic part is guarded: only mail that arrived in the last 15 minutes, not in Spam or
Trash, once per mail, and only when the receiving server's `Authentication-Results` says DMARC
passed or a DKIM signature of the sender's own domain did. Codes are found near a code word
(many languages), sign-in links by their button text; neither needs a list of known senders.
Codes go to the clipboard with `wl-copy`, `xclip` or `xsel` (Linux), `pbcopy` (macOS) or `clip`
(Windows); with none of those the notification shows the code instead.

#### Recipes

A recipe tells Mail where one sender puts its code or sign-in link, the
way a filter list tells an ad blocker what to hide. Each one names the
senders (domains or addresses) and, if needed, words in the subject, then:

- `code`: the label before the code (`after`) and its shape (`pattern`, a
  regular expression such as `\d{6}`);
- `link`: the sites the link may go to (`host`) and words on its button (`text`);
- `none`: find nothing in this sender's mail (for shop coupons and the like).

A sender with a recipe is read only by it; other senders are guessed.
Recipes only find. Mail copies or opens by itself only for a sender you
switched on ("Always copy codes from …", or a rule naming that sender),
never for every sender, and only for fresh mail that passed DMARC or DKIM.
Built-in recipes live in `src/mail/recipes.json`. A pull request adds one.

To make your own, open a mail and press the wand in its toolbar. Then click
the sign-in link, or select the code. Mail drafts a recipe from your pick and
tries it on the newest kept mail it applies to, listing what it finds in each.
Change a field and it tries again. Save it, or move recipes between machines
with Settings › Routing › Import and "Copy your recipes as JSON".

### How new mail arrives

- IMAP accounts (Outlook, Gmail over IMAP) keep one extra connection open on the inbox in IMAP
  IDLE, so the server tells Mail about new mail as it lands.
- Gmail API accounts are asked every 15 s while the sync queue is idle and Gmail is not pausing
  us (`MAIL_QUICK_MS`, 0 turns it off); a reply with nothing new costs one small request.
- Every account is also synced in full every 2 min (`MAIL_SYNC_MS`).

## How it works

```text
Omarchy web app (Chromium --app)
   |  /rpc socket: live boxes, calls      /api/att, /api/img: files, images
omarchy-mail (bun --compile, 127.0.0.1 only)
   |-- SQLite ~/.local/share/omarchy-mail/mail.db   list rows, cursors, sources
   |-- keyring (Secret Service, "omarchy-mail")      refresh tokens
   |-- Gmail API (history)  /  IMAP (XOAUTH2)   IDLE push, 15 s quick poll, 2 min full sync
   |-- browsers' Local State / profiles.ini           link routing targets
   '-- ~/.local/state/omarchy/current/theme/colors.toml  live theme
```

- `src/mail`: the feature. `contract.ts` (board + api), `*.server.ts` (store, providers,
  OAuth, sync, render, routes), `inbox.tsx` / `reader.tsx` / `accounts.tsx` (the page).
- `src/theme`: the desktop theme as CSS variables, pushed live to the page.
- Outlook.com signs in with Thunderbird's public desktop client: Microsoft no longer lets a
  personal account register an app outside a directory, and that client grants IMAP and SMTP.
  Its sign-in returns to the bare root, `http://localhost:<port>/`. Microsoft may block it any
  time; then an own registration (in a tenant) can replace it with `MICROSOFT_CLIENT_ID`.
- A message body is sanitized (`sanitize-html`), locked by a CSP that allows only this
  server's images, and shown in a sandboxed frame with no scripts. Remote images stay off until
  you ask; then they come through a signed proxy, so senders never see your IP.

## Develop

```bash
bun run dev          # tinker dev: Vite :5173 + bun --hot :3001
bun run check:plain  # tinker check: types, rules, graph, tests, exits
bun run check:style
bun run check        # + tinker build: dist/server, with the shortcuts of dist/linked.ts
```

Telemetry goes to a local VictoriaLogs (`:9428`, JSON lines) and VictoriaTraces (`:10428`, OTLP),
run from `~/.local/share/victoria/compose.yml`. Failed or slow provider calls are logged as
`provider.*`: open http://127.0.0.1:9428/select/vmui and query `_msg:provider`.

Env: `PORT`, `MAIL_HOME`, `THEME_FILE`, `MAIL_SYNC_MS` (0 turns the loop off), `MAIL_QUICK_MS`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, and the three telemetry
keys from `.env.example`.

## Demo

`bun demo/serve.ts` runs the whole app on `127.0.0.1:6399` with an invented person, Sam, and two
accounts (a Gmail and an Outlook), about twenty mails, invites and calendars. It is the real server
scope with fake providers in place of Google, Microsoft and IMAP: nothing leaves the machine and
nothing touches your own mail or keyring. Every start begins fresh. Run it with
`TZ=Europe/London` to match the story; `DEMO_PORT`, `DEMO_HOME` and `DEMO_THEME` move it.

`node demo/record.mjs <dir>` drives it in headless Chromium (`/usr/bin/chromium`) and records one
clip per scene (`inbox`, `code`, `invite`, `calendar`, `theme`); add a scene name to record just
that one. Its MCP endpoint is `http://127.0.0.1:6399/mcp`, so Claude Code can be pointed at it with
`--mcp-config` and `--strict-mcp-config` for the "ask Claude" part.
