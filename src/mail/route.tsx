import { useData, useRun } from "@tinkered/react";
import { z } from "zod";

import { CopyIcon, OutIcon, TrashIcon, WandIcon } from "@/ui/icons";

import {
  mailApi,
  mailBoard,
  type Opened,
  type Recipe,
  recipeShape,
  type Route,
  routeKind,
  type Target,
} from "./contract";
import { When } from "./inbox";
import { chooseLink, hideLinkMenu, linkMenu, linkRemember, rememberLink } from "./links";
import {
  closeRecipe,
  picking,
  recipeDraft,
  refineRecipe,
  saveDraftRecipe,
  startPicking,
  stopPicking,
} from "./teach";

function TargetLabel({ target }: { target: Target | undefined }) {
  if (!target) return <span>Missing browser</span>;
  if (!target.profile) return <span>{target.browser}</span>;

  return (
    <span>
      {target.browser} <b>· {target.profile}</b>
    </span>
  );
}

export function LinkMenu() {
  const menu = useData(linkMenu);
  const remember = useData(linkRemember);
  const targets = useData(mailBoard.targets.where({}));
  const choose = useRun(chooseLink);
  const hide = useRun(hideLinkMenu);
  const keep = useRun(rememberLink);
  if (!menu.url) return null;

  const host = URL.parse(menu.url)?.hostname ?? menu.url;
  const left = Math.min(menu.x, window.innerWidth - 300);
  const top = Math.min(menu.y, window.innerHeight - 80 - targets.length * 34);

  return (
    <div
      className="menu-veil"
      data-ui="link-veil"
      onClick={() => hide.run()}
      onKeyDown={(event) => {
        if (event.key === "Escape") hide.run();
      }}
    >
      <div
        className="link-menu"
        role="menu"
        aria-label={`Open ${host} in`}
        data-ui="link-menu"
        style={{ left, top }}
        onClick={(event) => event.stopPropagation()}
      >
        <small className="label" title={menu.url} data-ui="host">
          Open {host} in
        </small>
        <ul data-ui="targets">
          {targets.map((t) => (
            <li key={t.id} data-ui="target" data-key={t.id}>
              <button
                type="button"
                role="menuitem"
                className="pick"
                title={t.email || undefined}
                onClick={() => choose.run({ input: { target: t.id, remember } })}
              >
                <OutIcon />
                <TargetLabel target={t} />
              </button>
            </li>
          ))}
        </ul>
        <div className="remember" role="radiogroup" aria-label="Remember" data-ui="remember">
          {(
            [
              ["none", "Once"],
              ["host", `Always ${host}`],
              ["sender", "Always this sender"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={remember === value}
              data-ui="remember-option"
              data-key={value}
              onClick={() => keep.run({ input: value })}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="pick quiet"
          data-ui="copy-link"
          onClick={() => {
            void navigator.clipboard.writeText(menu.url);
            hide.run();
          }}
        >
          <CopyIcon />
          <span>Copy link</span>
        </button>
      </div>
    </div>
  );
}

export function Teach({ id }: { id: string }) {
  const on = useData(picking) === id;
  const start = useRun(startPicking);
  const stop = useRun(stopPicking);
  const what = on ? "Stop making a recipe" : "Make a recipe: pick the code or sign-in link";

  return (
    <button
      type="button"
      className="icon-key"
      title={what}
      aria-label={what}
      aria-pressed={on}
      data-ui="teach"
      onClick={() => (on ? stop.run() : start.run({ input: { id } }))}
    >
      <WandIcon />
    </button>
  );
}

export function Finds({ message }: { message: Opened }) {
  const { finds } = message;
  const on = useData(picking) === message.id;
  const stop = useRun(stopPicking);

  if (on) {
    return (
      <div className="finds picking" data-ui="picking">
        <WandIcon />
        <span>
          Click the sign-in link, or select the code, in this mail. Mail drafts a recipe from it.
        </span>
        <button type="button" className="link" data-ui="stop" onClick={() => stop.run()}>
          Stop
        </button>
      </div>
    );
  }
  if (!finds.code && !finds.link) return null;

  return (
    <div className="finds" data-ui="finds">
      {finds.code && <CodeFind code={finds.code} who={finds.who} by={finds.codeBy} />}
      {finds.link && (
        <SigninFind id={message.id} link={finds.link} who={finds.who} by={finds.linkBy} />
      )}
    </div>
  );
}

function FoundBy({ by }: { by: string }) {
  return (
    <small className="label" title={by ? `Found by the recipe "${by}"` : "Found by a guess"}>
      {by || "Guess"}
    </small>
  );
}

function CodeFind({ code, who, by }: { code: string; who: string; by: string }) {
  const routes = useData(mailBoard.routes.where({}));
  const copy = useRun(mailApi["code.copy"]);
  const set = useRun(mailApi["route.set"]);
  const drop = useRun(mailApi["route.drop"]);
  const rule = routes.find((r) => r.kind === "code" && r.who === who);

  return (
    <div className="find" data-ui="code">
      <FoundBy by={by} />
      <button
        type="button"
        className="find-chip"
        title="Copy the code"
        data-ui="copy"
        onClick={() => copy.run({ input: { code } })}
      >
        <b>{code}</b>
        <CopyIcon />
        {copy.isSuccess && <small>Copied</small>}
      </button>
      <button
        type="button"
        className="link"
        role="switch"
        aria-checked={rule !== undefined}
        title={`Copy codes from ${who} as soon as they arrive`}
        data-ui="auto"
        onClick={() =>
          rule
            ? drop.run({ input: { id: rule.id } })
            : set.run({ input: { kind: "code", who, host: "", target: "" } })
        }
      >
        {rule ? `Copies codes from ${who} by itself` : `Always copy codes from ${who}`}
      </button>
    </div>
  );
}

function SigninFind({
  id,
  link,
  who,
  by,
}: {
  id: string;
  link: NonNullable<Opened["finds"]["link"]>;
  who: string;
  by: string;
}) {
  const routes = useData(mailBoard.routes.where({}));
  const targets = useData(mailBoard.targets.where({}));
  const open = useRun(mailApi["link.open"]);
  const set = useRun(mailApi["route.set"]);
  const drop = useRun(mailApi["route.drop"]);
  const rule = routes.find((r) => r.kind === "signin" && r.who === who && r.host === link.host);

  return (
    <div className="find" data-ui="signin">
      <FoundBy by={by} />
      <button
        type="button"
        className="find-chip"
        title={link.url}
        data-ui="open"
        onClick={() => open.run({ input: { url: link.url, id, remember: "none" } })}
      >
        <b>{link.host}</b>
        <OutIcon />
      </button>
      <label className="find-auto" data-ui="auto">
        <span>Open by itself in</span>
        <select
          value={rule?.target ?? ""}
          onChange={(event) => {
            const target = event.currentTarget.value;
            if (target) {
              set.run({ input: { kind: "signin", who, host: link.host, target } });
            } else if (rule) {
              drop.run({ input: { id: rule.id } });
            }
          }}
        >
          <option value="">Off</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.profile ? `${t.browser} · ${t.profile}` : t.browser}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function RuleWhat({ route }: { route: Route }) {
  const who = route.who || "any sender";

  if (route.kind === "code") return <span>Copy codes from {who}</span>;
  if (route.kind === "signin") {
    return (
      <span>
        Open sign-in links to {route.host} from {who}
      </span>
    );
  }
  if (route.host && route.who) {
    return (
      <span>
        Links to {route.host} from {route.who}
      </span>
    );
  }
  if (route.host) return <span>Links to {route.host}</span>;
  return <span>Links in mail from {route.who}</span>;
}

const ruleForm = z
  .object({
    kind: routeKind,
    who: z.string().trim().toLowerCase(),
    host: z.string().trim().toLowerCase(),
    target: z.string(),
  })
  .refine((r) => r.kind === "link" || r.who !== "", {
    path: ["who"],
    message: "Codes and sign-in links need a sender: a domain such as github.com, or an address.",
  })
  .refine((r) => r.kind !== "link" || r.who !== "" || r.host !== "", {
    path: ["host"],
    message: "Give a sender or a site; for every link, pick the browser above.",
  });

function AddRule({ targets }: { targets: readonly Target[] }) {
  const set = useRun(mailApi["route.set"]);

  return (
    <form
      className="add-rule"
      aria-label="Add a rule"
      data-ui="add-rule"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = Object.fromEntries(new FormData(form));
        const rule = ruleForm.safeParse(fields);

        for (const input of form.querySelectorAll("input")) input.setCustomValidity("");
        if (!rule.success) {
          const issue = rule.error.issues[0];
          const field = form.querySelector(`input[name="${String(issue?.path[0] ?? "who")}"]`);
          if (field instanceof HTMLInputElement) {
            field.setCustomValidity(issue?.message ?? "");
            field.reportValidity();
          }
          return;
        }

        void set.runAsync({ input: rule.data }).then(() => form.reset());
      }}
    >
      <select name="kind" aria-label="What" data-ui="kind" defaultValue="link">
        <option value="link">Links open in</option>
        <option value="signin">Sign-in links open by themselves in</option>
        <option value="code">Codes are copied by themselves</option>
      </select>
      <input
        name="who"
        placeholder="from: domain or address"
        aria-label="From"
        autoComplete="off"
        data-ui="who"
      />
      <input
        name="host"
        placeholder="to site: example.com"
        aria-label="To site"
        autoComplete="off"
        data-ui="host"
      />
      <select name="target" aria-label="Browser" data-ui="target" defaultValue="system">
        {targets.map((t) => (
          <option key={t.id} value={t.id}>
            {t.profile ? `${t.browser} · ${t.profile}` : t.browser}
          </option>
        ))}
      </select>
      <button type="submit" className="key" data-ui="add" disabled={set.isPending}>
        Add
      </button>
    </form>
  );
}

export function Routing() {
  const routes = useData(mailBoard.routes.where({}));
  const targets = useData(mailBoard.targets.where({}));
  const set = useRun(mailApi["route.set"]);
  const drop = useRun(mailApi["route.drop"]);
  const fallback = routes.find((r) => r.kind === "link" && r.who === "" && r.host === "");
  const rules = routes.filter((r) => r !== fallback);

  return (
    <>
      <section className="settings" aria-label="Links open in" data-ui="default-browser">
        <small className="label">Links open in</small>
        <p className="quiet flat" data-ui="note">
          A link with no rule opens here. Shift-click or right-click a link in a mail to pick a
          browser and profile, and to remember it for that site or that sender.
        </p>
        <div className="folder-grid" data-ui="list">
          {targets.map((t) => (
            <button
              key={t.id}
              type="button"
              className="key target"
              role="radio"
              aria-checked={(fallback?.target ?? "system") === t.id}
              title={t.email || undefined}
              data-ui="target"
              data-key={t.id}
              onClick={() => set.run({ input: { kind: "link", who: "", host: "", target: t.id } })}
            >
              <TargetLabel target={t} />
              {t.email && <small>{t.email}</small>}
            </button>
          ))}
        </div>
      </section>
      <section className="settings" aria-label="Rules" data-ui="rules">
        <small className="label">Rules · {rules.length}</small>
        <AddRule targets={targets} />
        {rules.length === 0 && (
          <p className="quiet flat" data-ui="empty">
            None yet. Add one here, or let them be learned as you go: pick a browser for a link, or
            switch on a code or sign-in link in a mail. Codes and sign-in links are only acted on
            for mail that arrived in the last 15 minutes and passed its sender's DMARC or DKIM
            check.
          </p>
        )}
        <ul className="accounts" data-ui="list">
          {rules.map((r) => (
            <li key={r.id} data-ui="rule" data-key={r.id}>
              <RuleWhat route={r} />
              <small className="label">
                {r.kind !== "code" && (
                  <>
                    <TargetLabel target={targets.find((t) => t.id === r.target)} />
                    {" · "}
                  </>
                )}
                {r.hits > 0 ? (
                  <>
                    used {r.hits}× · last <When at={r.used} />
                  </>
                ) : (
                  <>
                    since <When at={r.at} />
                  </>
                )}
              </small>
              <button
                type="button"
                className="icon-key"
                title="Forget this rule"
                aria-label="Forget this rule"
                data-ui="remove"
                onClick={() => drop.run({ input: { id: r.id } })}
              >
                <TrashIcon />
              </button>
            </li>
          ))}
        </ul>
      </section>
      <Recipes />
    </>
  );
}

const list = z
  .string()
  .default("")
  .transform((v) =>
    v
      .split(/[,\s]+/)
      .map((one) => one.trim())
      .filter(Boolean),
  );

const recipeForm = z
  .object({
    id: z.string(),
    name: z.string(),
    kind: z.string(),
    from: list,
    subject: z.string().default(""),
    host: list,
    text: z.string().default(""),
    after: z.string().default(""),
    pattern: z.string().default(""),
  })
  .transform((fields, ctx) => {
    const recipe = recipeShape.safeParse(fields);
    if (recipe.success) return recipe.data;

    ctx.addIssue({ code: "custom", message: "not a recipe yet" });
    return z.NEVER;
  });

export function RecipeEditor() {
  const draft = useData(recipeDraft);
  const refine = useRun(refineRecipe);
  const save = useRun(saveDraftRecipe);
  const close = useRun(closeRecipe);
  const recipe = draft.recipe;
  if (!recipe) return null;

  const tried = draft.tried;
  const what = recipe.kind === "code" ? "a code" : recipe.kind === "link" ? "a link" : "a match";

  return (
    <aside className="recipe-editor" aria-label="Recipe" data-ui="recipe-editor">
      <form
        key={draft.made}
        className="recipe-form"
        data-ui="form"
        onChange={(event) => {
          const parsed = recipeForm.safeParse(
            Object.fromEntries(new FormData(event.currentTarget)),
          );
          if (parsed.success) refine.run({ input: parsed.data });
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = recipeForm.safeParse(
            Object.fromEntries(new FormData(event.currentTarget)),
          );
          if (parsed.success) save.run({ input: parsed.data });
        }}
      >
        <header data-ui="head">
          <WandIcon />
          <b>Recipe</b>
          <small className="label">for mail from {recipe.from.join(", ")}</small>
        </header>
        <RecipeFields recipe={recipe} />
        <footer data-ui="foot">
          <button type="submit" className="key" data-ui="save" disabled={save.isPending}>
            Save recipe
          </button>
          <button
            type="button"
            className="key quiet-key"
            data-ui="cancel"
            onClick={() => close.run()}
          >
            Cancel
          </button>
        </footer>
      </form>
      <section className="recipe-try" aria-label="Tried on your mail" data-ui="tried">
        <small className="label">
          {tried
            ? `Finds ${what} in ${tried.matched} of the ${tried.total} newest kept mails it applies to`
            : "Trying it on your mail…"}
        </small>
        <ol data-ui="rows">
          {tried?.rows.map((r) => (
            <li key={r.id} className={r.value ? "hit" : "miss"} data-ui="row" data-key={r.id}>
              <span className="subject">{r.subject || "(no subject)"}</span>
              <When at={r.date} />
              <b title={r.value}>{r.value || "no match"}</b>
            </li>
          ))}
        </ol>
      </section>
    </aside>
  );
}

function RecipeFields({ recipe }: { recipe: Recipe }) {
  return (
    <div className="recipe-fields" data-ui="fields">
      <label>
        <span>Name</span>
        <input name="name" defaultValue={recipe.name} />
      </label>
      <label>
        <span>Id</span>
        <input name="id" defaultValue={recipe.id} />
      </label>
      <label>
        <span>Finds</span>
        <select name="kind" defaultValue={recipe.kind}>
          <option value="code">A one-time code</option>
          <option value="link">A sign-in link</option>
          <option value="none">Nothing: silence this sender</option>
        </select>
      </label>
      <label>
        <span>From</span>
        <input name="from" defaultValue={recipe.from.join(", ")} placeholder="domain or address" />
      </label>
      <label>
        <span>Subject has</span>
        <input name="subject" defaultValue={recipe.subject} placeholder="any subject" />
      </label>
      {recipe.kind === "code" && (
        <>
          <label>
            <span>After</span>
            <input name="after" defaultValue={recipe.after} placeholder="the label before it" />
          </label>
          <label>
            <span>Shape</span>
            <input name="pattern" defaultValue={recipe.pattern} placeholder="\\d{6}" />
          </label>
        </>
      )}
      {recipe.kind === "link" && (
        <>
          <label>
            <span>To sites</span>
            <input name="host" defaultValue={recipe.host.join(", ")} placeholder="any site" />
          </label>
          <label>
            <span>Button has</span>
            <input name="text" defaultValue={recipe.text} placeholder="any text" />
          </label>
        </>
      )}
    </div>
  );
}

function ImportRecipes() {
  const load = useRun(mailApi["recipe.import"]);

  return (
    <form
      className="add-rule"
      aria-label="Import recipes"
      data-ui="import"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const text = new FormData(form).get("text");
        if (typeof text !== "string" || text.trim() === "") return;

        void load.runAsync({ input: { text } }).then(() => form.reset());
      }}
    >
      <input name="text" placeholder="Paste recipes (JSON) to import" aria-label="Recipes JSON" />
      <button type="submit" className="key" data-ui="import-go" disabled={load.isPending}>
        Import
      </button>
      {load.data && (
        <small className="label">
          {load.data.saved} saved{load.data.skipped ? ` · ${load.data.skipped} not valid` : ""}
        </small>
      )}
    </form>
  );
}

export function Recipes() {
  const all = useData(mailBoard.recipes.where({}));
  const drop = useRun(mailApi["recipe.drop"]);
  const mine = all.filter((r) => r.source === "mine");
  const shipped = all.filter((r) => r.source === "builtin");

  return (
    <section className="settings" aria-label="Recipes" data-ui="recipes">
      <small className="label">
        Recipes · {mine.length} yours · {shipped.length} built in
      </small>
      <p className="quiet flat" data-ui="note">
        A recipe tells Mail where a sender puts its code or sign-in link, or to find nothing in its
        mail. Recipes only find: Mail copies a code or opens a link by itself only for a sender you
        switched on. Make one from a mail with the wand in its toolbar. Mail guesses for senders
        without one. Built-in recipes live in src/mail/recipes.json; send yours there as a pull
        request.
      </p>
      <ImportRecipes />
      <ul className="accounts" data-ui="list">
        {all.map((r) => (
          <li key={r.id} data-ui="recipe" data-key={r.id}>
            <span>{r.name}</span>
            <small className="label">
              {r.kind} · {r.from.join(", ")}
              {r.source === "builtin" ? " · built in" : ""}
            </small>
            {r.source === "mine" && (
              <button
                type="button"
                className="icon-key"
                title={`Remove ${r.name}`}
                aria-label={`Remove ${r.name}`}
                data-ui="remove"
                onClick={() => drop.run({ input: { id: r.id } })}
              >
                <TrashIcon />
              </button>
            )}
          </li>
        ))}
      </ul>
      {mine.length > 0 && (
        <button
          type="button"
          className="key quiet-key"
          data-ui="export"
          onClick={() =>
            void navigator.clipboard.writeText(
              JSON.stringify(
                { recipes: mine.map(({ source: _s, at: _a, ...recipe }) => recipe) },
                null,
                2,
              ),
            )
          }
        >
          Copy your recipes as JSON
        </button>
      )}
    </section>
  );
}
