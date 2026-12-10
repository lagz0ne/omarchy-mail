# Design guideline

Mail is a Swiss reading tool. Type, alignment and quiet surfaces carry the
layout; color and icons are signals, not decoration. Every rule below has a
token in `src/style.css`. A new element uses the tokens; it never adds a raw
number.

## 1. Scale

Spacing is a 2px grid with seven steps. Pick the smallest step that keeps the
group readable.

| token   | px  | use                                        |
| ------- | --- | ------------------------------------------ |
| `--s-1` | 2   | between rows in a list, icon to badge      |
| `--s-2` | 4   | between buttons in a toolbar, chip gaps    |
| `--s-3` | 6   | icon to its text, pane gap                 |
| `--s-4` | 8   | inside a chip or row (block), list padding |
| `--s-5` | 12  | inside a row (inline), card header block   |
| `--s-6` | 16  | card inline padding, section gaps          |
| `--s-7` | 24  | page padding                               |

Panes sit `--s-3` apart. A card pads `--s-5 --s-6`.

## 2. Type

One family (theme font, Nimbus Sans / Helvetica). Five sizes, no others.

| token       | px  | weight  | use                             |
| ----------- | --- | ------- | ------------------------------- |
| `--t-title` | 22  | 700     | box title (h1)                  |
| `--t-head`  | 15  | 700     | message subject (h2)            |
| `--t-body`  | 13  | 400/700 | rows, rail, buttons             |
| `--t-meta`  | 12  | 400     | snippet, recipients, file names |
| `--t-label` | 11  | 600     | labels, dates, counts, sizes    |

- Sentence case everywhere; no all caps, no letter-spaced caps.
- Numbers that line up (dates, sizes, counts) use tabular figures.
- Unread is weight 700, never a different size.

## 3. Icons

- Stroke icons on a 24 grid, stroke 1.6, round caps.
- `--i-md` 14px: rail, toolbars, palette. `--i-sm` 12px: inside rows, chips,
  footer. Nothing larger than 14.
- An icon is always the same color as its text unless it states a kind (folder
  kinds in the rail). The selected item's icon turns `--warm`.
- An icon that does something has a title with its key: `Archive (e)`.

## 4. Controls

| control                   | height | radius   | rest                           | hover         |
| ------------------------- | ------ | -------- | ------------------------------ | ------------- |
| icon button (`.icon-key`) | 26     | `--r-md` | transparent in toolbars        | `--veil-1`    |
| text button (`.key`)      | 28     | `--r-md` | `--surface-2`                  | `--surface-3` |
| chip (file, alias)        | 22/18  | `--r-sm` | `--surface-2` / hue wash       | `--surface-3` |
| link button (`.link`)     | text   | none     | `--text-2`, underline fades in | `--fg`        |

- A toolbar is a row of transparent icon buttons, `--s-1` apart, groups split
  by a 1px `--soft-line`. Pressed buttons scale to 0.94.
- Focus is a 2px `--ring` outline, 1px offset, on everything clickable.
- **Optical centre.** Nimbus Sans has a tall ascent, so text in a squircle sat
  high. Every control label is trimmed to its cap height
  (`text-box: trim-both cap alphabetic`), so flex centring centres the
  letters, not the line box. A native `<select>` ignores the trim and gets a
  2px top nudge instead.

## 5. Color, layers and overlays

- **Edges, shadcn-style.** A border is a solid light neutral mixed from the
  theme (`--edge` = fg 10% into bg, `--edge-soft` 6%), never a dark alpha
  line. Shadows are layered and faint (`--shadow` ≈ shadow-sm,
  `--shadow-float` ≈ shadow-lg) and tinted with `--shade`: the foreground
  mixed into the background on light themes, the darkest background on dark
  ones. Never black as the colour an edge fades through. Glass gets a 1px top
  highlight (`--glass-light`).
- **Radii follow height.** Small controls use `--r-ctl` (the theme radius,
  capped at 8px), so a large squircle radius never eats a 24px row.
- Surfaces step up from `--canvas` → `--surface` (cards) → `--surface-2`
  (controls). Text: `--fg`, `--text-2`, `--text-3`.
- **Veils, not fills.** Hover and selection are translucent washes of the
  foreground over whatever is below: `--veil-1` (6%) on hover, `--veil-2`
  (10%) plus a 1px `--glass-line` inset when selected. They work on any theme
  and any surface without new colors.
- **Glass for floating things.** Anything that floats above content (hover
  preview, reader footer, palette) is `--glass` (surface at 74%) with
  `backdrop-filter: blur(18–24px) saturate(1.6)`, a 1px `--glass-line` and
  `--shadow-float`. Floating things never take pointer focus unless they hold
  controls.
- Edges of scroll areas fade out with a mask instead of a hard cut.
- `--warm` means "needs you": unread, the selected row bar, sync errors. Never
  a fill, never "images blocked".
- Theme hues identify folder kinds and accounts; only as small marks.

## 6. Faces

Every person, sender and account has a face: a square image clipped to the
theme's squircle.

- **Known source first.** For a company address the server fetches the icon
  of the sender's organisation (`news@mail.shop.example` → `shop.example`):
  the best `<link rel=icon>` / apple-touch-icon on its homepage, else
  `/favicon.ico`. Kept 30 days in the `icons` table, misses too.
- **Personal mail domains** (gmail.com, outlook.com, …) never use the site
  icon: the person gets a drawn face.
- **Drawn faces** (`face.draw`) are the library for everything unrecognised:
  the organisation picks the hue family, the local part picks the motif and a
  small hue shift, the display name gives the initial. So the same sender
  always gets the same face, `noreply@` and `billing@` of one company look
  related but distinct, and different companies differ.
- **Accounts** use their domain's icon, or their provider's (Gmail,
  Outlook) when the domain is personal.
- Sizes: `xs` 14 (rows), `sm` 18 (rail head), `md` 26 (collapsed rail,
  preview), `lg` 34 (reader).

## 7. Accounts and destinations

- The account's face is its indicator everywhere: rail head, collapsed rail,
  "All inboxes" (a stack of the faces), rows, reader. Text labels are not
  repeated next to it.
- Rows in a mixed box (All inboxes, search) end with the account face under
  the date. In one account's box nothing is shown, except for aliases.
- **Alias mail is special**: a chip with the account face and the alias's
  local part (`duc.dnr`), washed in the account hue with a hue outline. In the
  reader the alias is highlighted inside the recipients.
- An alias is an address the account has sent from (its Sent folder) or a
  `+tag` of its address.

## 8. Sidebar

- "All inboxes" leads, then one section per account: face, local part in
  bold, `@domain` dimmed, a chevron that appears on hover.
- An account's folders sit indented under its head, no guide line: the folder
  icons already line them up. Collapsing animates the height
  (`grid-template-rows: 1fr → 0fr`).
- Dragging the rail's edge stops at its narrowest width (140px); dragging on
  past 96px folds it, and dragging a folded rail's edge out unfolds it.
- Collapsed, the rail is a column of account faces; the current one gets a
  ring, a failing one a warm dot.

## 9. Lists and hover preview

- Row: sender + date, subject + destination, snippet. Unread: warm dot,
  700 weight, warm date. Selected: `--veil-2`, a warm bar that springs in,
  `--s-2` from the row's edge (absolute, so it never moves the text).
- Grouping is an ordered list of levels (one date level: day, week or month;
  and sender), picked in order in Settings; the tiles show the order. The first
  level's heads are sticky, the next ones are plain sub-heads aligned with the
  row text.
- **Hover preview.** Resting on a row for 420ms opens a glass card beside the
  list with the sender's face, subject and the first lines of the mail
  (links, image markers and spacer lines removed, 8 lines). Moving to the next
  row while one is open switches in 60ms. Scrolling, clicking or typing closes
  it. Fetching the preview keeps the mail's source, so opening it after is
  instant.

## 10. Reader

1. **Head**: subject with the toolbar; then the sender block: `lg` face, name,
   address, date; below it the account face and recipients.
2. **Body**: the mail on white, inset `--s-3`.
3. **Foot**: a floating glass bar centred at the bottom, over the mail:
   attachment chips on the left, the image notice on the right, split by a
   glass line. Hidden when empty; the mail body keeps 84px bottom padding so
   nothing is covered at the end.

Image notice: `▢ 12 images hidden · Show · Always from example.com`,
`▢ Images shown · Always from …`, `✓ Images from example.com · Stop`.

**Full width** (`f`, or the expand button; `Esc` leaves): the sidebar and list
fold away (columns animate to 0), the reader takes the window and the mail is
zoomed 1.08.

## 11. Motion

Short, and never in the way.

- Durations: `--dur-1` 120ms (hover color), `--dur-2` 180ms (fades,
  overlays), `--dur-3` 260ms (layout: panes, folders, full width).
- Easing: `--ease` (fast out, soft land) for most; `--spring` (a `linear()`
  spring with a small overshoot) for things that move into place: the
  selection bar, the preview card, the footer, face hover.
- Entrances use `@starting-style`, so nothing needs JS to animate in.
- Page changes from the sidebar (another box, Accounts) use a view
  transition. The root never cross-fades (a half-transparent root shows white
  through); only the named list and reader do: old out in 90ms, new in 180ms,
  snapshots `object-fit: cover` from the top left so nothing stretches.
- **Full width never animates layout.** The `widen` capsule runs the toggle
  inside a view transition (type `wide`): sidebar and list slide out, the
  reader's snapshot widens and reveals the new layout crisply. Grid columns,
  widths and iframe zoom are set once, not transitioned.
- Verify motion with a CDP screencast: no frame may jump toward white, and
  no frame may show a blank or sliver reader.
- Opening a mail never waits on an animation: the new mail is drawn at
  once, then its head and body fade up (180ms, body 30ms later).
- **Actions never wait on the server.** Archive, trash, spam, move, star and
  mark read/unread go through `src/mail/hope.ts`: the change shows at once (an
  overlay of hoped-for ids in `mail.hopes`), the provider call runs behind it,
  and the overlay is dropped only after the list has re-read the store. A row
  that leaves fades and slides right (180ms), then its height closes (260ms);
  a group head whose rows all left closes with them. If the server says no,
  the overlay goes, the row opens again (height first, then fade) and a glass
  toast at the foot of the list says what failed; it fades by itself after 6s
  (hover holds it).
- The open row already reads as read while it is open; the reader does not
  wait for the mark to come back.
- A new star pops in with the spring.
- `prefers-reduced-motion` turns all of it off.

## 12. Performance

Measured by clicking through mails with a CDP script (click → subject
painted, CPU profile, trace):

- Opening an unread mail must not wait on the provider. It is marked read
  locally and the provider call goes to the job queue; if that call fails the
  mark is rolled back.
- A navigation must not re-render the list. `Go` subscribes to a boolean
  ("am I current"), rows and dates are memoised.
- No view transition on mail or box switches. It holds the old frame, and a
  fade-out/fade-in of a whole panel is a blink.
- **A switch never commits an empty list.** The box route's loader waits until
  the new box has rows (or faults, or 250ms for a truly empty box), and the
  route keeps no cached match (`gcTime: 0`), because TanStack otherwise shows
  a cached match at once and reloads behind it. Cards stay opaque; only
  their content eases in from 60%, never from 0.
- Off-screen rows skip layout and paint (`content-visibility: auto`).
- Date formatters are built once (`ui.dates` resource), not per row.
- Verify with the flamechart (CDP trace + CPU profile of the switch) and a
  screencast: per frame, the list and reader regions must never drop to an
  empty card.

|                                     | before     | after    |
| ----------------------------------- | ---------- | -------- |
| open an unread mail                 | 270–1035ms | 12–120ms |
| open a read mail                    | 27–77ms    | 12–90ms  |
| date formatting CPU per 10 switches | 120ms      | ~0       |

## 13. Empty, pending and failed

- One short sentence in `--text-3`, padded like the content it replaces.
- A failure says what failed in a label in `--warm`, then what happens next.

## Review, round 1 (2026-11-28)

Each item checked against the rules above. "Changed" lists what moved to meet
them.

| item                     | was                                                 | now                                                                                                             |
| ------------------------ | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Icons                    | 16px, stroke 1.75; clip 13, chevron 12              | 14px default, 12px in rows/chips/footer, chevron 11, stroke 1.6                                                 |
| Icon buttons             | 30px                                                | 26px; text buttons 28px                                                                                         |
| Pane gap                 | 8px                                                 | 6px (`--s-3`)                                                                                                   |
| Rail                     | 224px wide, items 7/10 padding, gap 11              | 208px, items 5/8, gap 8; collapsed 52px                                                                         |
| Account head             | dot colored by provider (two accounts shared blue)  | dot in the account's own hue                                                                                    |
| Collapsed account        | gradient initial by provider                        | flat initial tinted with the account hue                                                                        |
| Box title                | 30px h1, 18px top padding                           | 22px, 12px                                                                                                      |
| Message row              | padding 9/14/10/22, unread dot with glow halo       | 7/12/8/20, plain 6px dot; empty snippet line collapses                                                          |
| Row destination          | none                                                | right column under the date: ● account label, ○ alias address; always in mixed boxes, alias only in one account |
| Row markers              | clip in accent color, star 12px                     | clip `--text-3` 12px, star 12px yellow                                                                          |
| Gmail snippets           | showed `&#39;` and `&amp;`                          | entities decoded at the boundary                                                                                |
| Reader head              | long subject pushed the toolbar off screen          | subject ellipsizes (`minmax(0, 1fr)`), toolbar always visible                                                   |
| Subject                  | 18px                                                | 15px                                                                                                            |
| Sender line              | name + recipients + date                            | + alias marked in recipients, "in ● account"                                                                    |
| Attachments              | 28px chips in the head, wrapping                    | 22px chips in the reader foot, one line, side scroll, name ellipsis                                             |
| Remote images            | warm-filled pill "▢ 12" + shield button with domain | footer notice: "▢ 12 images hidden · Show · Always from domain"; no fill, no warm                               |
| Trusted sender           | shield button pressed state                         | "✓ Images from domain · Stop"                                                                                   |
| Body inset               | 10px                                                | 6px                                                                                                             |
| Accounts / settings page | 28/32 padding, 12/16 rows                           | 24 padding, 8/12 rows                                                                                           |
| Palette                  | 15px input, 8/10 picks                              | `--t-head` input, 6/8 picks                                                                                     |

Still open:

- Search rows and All inboxes rely on hue to tell accounts apart; in the Swiss
  theme the hues are greys, so the label text carries the distinction.
- Alias detection learns from the Sent folder; a Gmail alias you never sent
  from is only found once its Sent folder has been opened (or via `+tag`).
- Outlook rows have no snippet (IMAP pull fetches none).

## Review, round 2 (2026-11-28)

| item                      | was                                  | now                                                               |
| ------------------------- | ------------------------------------ | ----------------------------------------------------------------- |
| Text in squircles         | sat ~1px high                        | trimmed to cap height                                             |
| Mail switch               | up to 1s on unread mail              | ≤120ms, provider mark queued                                      |
| Account indicator in rows | `● outlook.sg` text                  | account face only; alias chip only for aliases                    |
| Rail accounts             | 6px dot + full address, folders flat | face + local part, folders on a hue guide line, animated collapse |
| Collapsed rail            | letter tiles                         | account faces with ring / warning dot                             |
| Hover / selection         | solid surface fills                  | translucent veils                                                 |
| Hover on a mail           | nothing                              | glass preview card with the first lines                           |
| Sender in reader          | nothing                              | face from the sender's site, or a drawn face                      |
| Attachments / images      | footer bar                           | floating glass bar over the mail                                  |
| Full width                | none                                 | `f` / button, animated                                            |
| Motion                    | none                                 | hovers, springs, entrances, page view transitions                 |
| GitHub-style tables       | broke words letter by letter         | `overflow-wrap: break-word` in the mail frame                     |

## Review, round 3 (2026-11-28)

| item           | was                                                     | now                                                       |
| -------------- | ------------------------------------------------------- | --------------------------------------------------------- |
| Full width     | grid/width/zoom transitions, janky; then a blank reader | view transition, one layout; reader grid fixed            |
| Mailbox switch | whole screen flashed white                              | root not animated, list/reader fade                       |
| Edges          | dark alpha borders, black-based shadows                 | solid light neutral borders, theme-tinted layered shadows |
| Account head   | 30px, squircle radius ~15px clipped by the fade mask    | 24px, radius ≤ 8px, mask kept off resting content         |
| Number badges  | text high in the pill                                   | trimmed to cap height                                     |

## Component ids

Every component and container carries `data-ui` (and `data-key` for list entries); see AGENTS.md. A new component without one is not done. Alt+Shift shows and copies the address (src/ui/inspect.ts).

## Customization galleries

Every Appearance category is the same shape: the icon rail, one narrow gallery column of square tiles, and the preview (which never moves). A category is a `Gallery` of `Tile`s (src/mail/accounts.tsx): a picture on top (swatch, "Aa" in the font, or a small drawing of what the option does), the name below, the longer note as the tooltip. Hover previews it, click picks it. A new category adds a rail icon and a `Gallery`; it does not invent another layout.

## Calendar

Mail shows the calendar where it meets mail; it is not a calendar app.

- **Invite card** (`InviteCard`, src/mail/calendar.tsx) sits at the top of an invite's sheet: a day tile (month in warm, day number), the title, local times with the organiser's time beside them when their zone differs, then repeats, place, Join, and who is coming. Yes / Maybe / No is a segmented control; the picked one lifts. A cancelled invite strikes its title and shows no answers.
- **Answers never wait.** Picking one shows at once (`hopeAnswer`, src/mail/hope.ts) and goes back with a notice if the provider refuses. An account whose calendar is not allowed yet shows "Connect calendar" instead, which signs in again.
- **Calendar page** (`/calendar`, rail entry above Settings) is an agenda, not a grid: one list per day with sticky day heads (today in warm), one row per event with time, a calendar-coloured bar, title, place, and on the right only what needs you (an answer that is not yes, a Join button, the account). The event happening now is raised; past ones dim; declined ones are struck through. Accounts that need connecting are listed at the top.
- Rows and cards fade and rise in with `@starting-style`; nothing jumps.
