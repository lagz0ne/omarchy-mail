import { afterEach, expect, test } from "vite-plus/test";

import { mail } from "@/mail";
import { picking, pickInMail, recipeDraft } from "@/mail/teach";
import { postDraft, pressDraft, richText, styleDraft, writeDraft } from "@/native/draft";
import {
  addRule,
  copyRecipes,
  dragGroup,
  dropGroup,
  editPasted,
  editRule,
  endLook,
  grabGroup,
  importRecipes,
  pasted,
  pickGroup,
  ruleDraft,
} from "@/native/forms";
import {
  dragAccount,
  dragPane,
  dropAccount,
  dropPane,
  grabAccount,
  grabPane,
} from "@/native/panes";
import { answerMail, openMail } from "@/native/place";
import { accounts, pinned, rows, seats, seeTop } from "@/native/rows";
import { editRecipe, flipPicking, recipeFields, saveRecipe } from "@/native/teach";
import { openWindow } from "@/native/window";
import { draft, groupOrder, layout, railOpen, tryLook } from "@/ui";

import { until } from "./support/mail-world";
import { closeAll, open } from "./support/native-world";

afterEach(closeAll);

test("a rule without a sender or site is refused, a full one is saved", async () => {
  const w = await open();
  expect(await w.app.run(addRule)).toBe("refused");
  expect(w.app.resolve(ruleDraft).fault).toContain("sender or a site");

  expect(w.app.run(editRule, { input: { host: "Example.com" } }).fault).toBe("");
  const rules = w.app.resolve(mail.board.routes.where({}));
  rules.watch(() => undefined);
  const said = await w.app.run(addRule);
  expect(said).not.toBe("refused");
  expect(w.app.resolve(ruleDraft).host).toBe("");
  await until(() => rules.get().some((r) => r.host === "example.com"));
});

test("pasted recipes are read, counted and copied back out", async () => {
  const w = await open();
  expect(await w.app.run(importRecipes)).toBe(0);
  expect(w.app.run(editPasted, { input: { text: "nonsense" } })).toBe(8);
  expect(await w.app.run(importRecipes)).toBe(0);
  expect(w.app.resolve(pasted).text).toBe("");

  expect(w.app.run(copyRecipes)).toBe(0);
  expect(w.ran).toEqual([["wl-copy"]]);
});

test("grouping moves by drag and flips by click", async () => {
  const w = await open();
  const order = () => w.app.resolve(groupOrder).order;
  expect(order()).toEqual(["date", "none", "sender"]);

  w.app.run(grabGroup, { input: { item: "sender", y: 200 } });
  expect(w.app.run(dragGroup, { input: { item: "sender", y: 195 } })).toBe("same");
  w.app.run(dragGroup, { input: { item: "sender", y: 175 } });
  expect(order()).toEqual(["date", "sender", "none"]);
  expect(w.app.run(dropGroup)).toBe(true);

  w.app.run(pickGroup, { input: { item: "none" } });
  expect(order()[0]).toBe("none");
  w.app.run(pickGroup, { input: { item: "sender" } });
  expect(order().indexOf("sender")).toBeLessThan(order().indexOf("none"));
});

test("leaving a tile ends its own preview only", async () => {
  const w = await open();
  w.app.run(tryLook, { input: { theme: "nord" } });
  expect(w.app.run(endLook, { input: { name: "gruvbox" } })).toBe("other");
  expect(w.app.run(endLook, { input: { name: "nord" } })).toBe("ended");
  expect(w.app.run(endLook, { input: { name: "nord" } })).toBe("other");
});

test("a pane follows the pointer within limits, and a second press resets it", async () => {
  const w = await open();
  const was = w.app.resolve(layout).list;
  expect(await w.app.run(dragPane, { input: { pane: "list", x: 9 } })).toBe(0);
  expect(w.app.run(grabPane, { input: { pane: "list", x: 500 } })).toBe(was);
  expect(await w.app.run(dragPane, { input: { pane: "list", x: 540 } })).toBe(was + 40);
  expect(w.app.run(dropPane)).toMatchObject({ list: was + 40 });

  w.app.run(grabPane, { input: { pane: "list", x: 540 } });
  expect(w.app.run(grabPane, { input: { pane: "list", x: 540 } })).toBe(400);

  w.app.run(grabPane, { input: { pane: "rail", x: 170 } });
  expect(await w.app.run(dragPane, { input: { pane: "rail", x: 20 } })).toBe(0);
  expect(w.app.resolve(railOpen)).toBe(false);
});

test("an account is carried past its neighbour, a small shake is not a drag", async () => {
  const w = await open();
  const list = w.app.resolve(accounts({}));
  list.watch(() => undefined);
  await w.signIn("microsoft");
  await until(() => list.get().length === 2);

  w.app.run(openWindow);
  const [one = "", two = ""] = list.get().map((a) => a.id);
  const at = w.app.resolve(seats).accounts;
  at.set(one, { id: 1 }).set(two, { id: 2 });
  w.boxes.set(1, { y: 100, height: 40 }).set(2, { y: 140, height: 40 });

  expect(w.app.run(dragAccount, { input: { y: 175 } })).toBe("still");
  expect(w.app.run(grabAccount, { input: { id: one, y: 110 } })).toBe(one);
  expect(w.app.run(dragAccount, { input: { y: 112 } })).toBe("still");
  expect(w.app.run(dragAccount, { input: { y: 175 } })).toBe("moved");
  expect(list.get().map((a) => a.id)).toEqual([two, one]);
  expect(w.app.run(dropAccount)).toBe(true);
  expect(w.app.run(dropAccount)).toBe(false);
});

test("the heading of the first visible mail is pinned", async () => {
  const w = await open();
  const head = w.app.resolve(pinned({ box: "all" }));
  expect(w.app.run(seeTop, { input: { box: "all" } })).toBe("absent");

  w.app.run(openWindow);
  w.app.resolve(seats).list = { id: 7 };
  expect(w.app.run(seeTop, { input: { box: "all" } })).toBe("moved");
  expect(head.get()).toBe(null);
  w.scrolled.at = 1;
  expect(w.app.run(seeTop, { input: { box: "all" } })).toBe("moved");
  expect(w.app.run(seeTop, { input: { box: "all" } })).toBe("same");
  expect(head.get()).toBe(w.app.resolve(rows({ box: "all" })).get().items[0]);
});

test("marks wrap the word being written and become html", async () => {
  const w = await open();
  expect(w.app.run(styleDraft, { input: { style: "bold" } })).toBe("");

  await w.app.run(openMail, { input: { id: w.first } });
  w.app.run(answerMail, { input: { mode: "reply" } });

  w.app.run(writeDraft, { input: { text: "see you" } });
  expect(w.app.run(styleDraft, { input: { style: "bold" } })).toBe("see **you**");
  expect(w.app.resolve(draft).html).toContain("<strong>you</strong>");
  expect(w.app.resolve(richText({})).get()).toBe("see **you**");
  expect(w.app.run(styleDraft, { input: { style: "bullets" } })).toBe("- see **you**");

  const press = { ctrl: true, shift: false };
  expect(await w.app.run(pressDraft, { input: { ...press, key: "z" } })).toBe("none");
  expect(await w.app.run(pressDraft, { input: { ...press, key: "i" } })).toBe("done");
  expect(await w.app.run(postDraft)).not.toBe("unready");
});

test("a recipe is drafted from a mail, edited and saved", async () => {
  const w = await open();
  await w.app.run(openMail, { input: { id: w.first } });
  expect(w.app.run(flipPicking)).toBe(w.first);
  expect(w.app.run(flipPicking)).toBe(true);
  expect(w.app.resolve(picking)).toBe("");
  expect(await w.app.run(saveRecipe)).toBe("");

  const pick = { kind: "code", value: "482913", before: "Your code is" } as const;
  await w.app.run(pickInMail, { input: { id: w.first, pick } });
  const fields = w.app.resolve(recipeFields({}));
  expect(fields.get()?.kind).toBe("code");
  expect(await w.app.run(editRecipe, { input: { name: "id", value: "" } })).toBe("unfinished");
  expect(fields.get()?.id).toBe("");
  await w.app.run(editRecipe, { input: { name: "id", value: "my-code" } });
  expect(await w.app.run(saveRecipe)).toBe("my-code");
  expect(w.app.resolve(recipeDraft).recipe).toBe(null);
});
