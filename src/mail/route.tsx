import { useData, useRun } from "@tinkered/react";

import { CopyIcon, OutIcon, WandIcon } from "@/ui/icons";

import { mailApi, mailBoard, type Opened, type Recipe, type Target } from "./contract";
import { When } from "./inbox";
import { chooseLink, hideLinkMenu, linkMenu, linkRemember, rememberLink } from "./links";
import { recipeForm } from "./rules";
import {
  closeRecipe,
  picking,
  recipeDraft,
  refineRecipe,
  saveDraftRecipe,
  startPicking,
  stopPicking,
} from "./teach";

export function TargetLabel({ target }: { target: Target | undefined }) {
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
