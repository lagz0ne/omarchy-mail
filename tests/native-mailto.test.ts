import { afterEach, expect, test } from "vite-plus/test";

import { mail } from "@/mail";
import { hopes } from "@/mail/hope";
import { writeDraft } from "@/native/draft";
import { composeTo, readMailto } from "@/native/mailto";
import { goTo } from "@/native/place";
import { accounts } from "@/native/rows";
import { draft } from "@/ui";

import { until } from "./support/mail-world";
import { closeAll, open } from "./support/native-world";

afterEach(closeAll);

test("a mailto link is read: plus signs stay, header breaks go, bad escapes survive", async () => {
  const w = await open();
  const read = (url: string) => w.app.run(readMailto, { input: { url } });

  expect(
    read("mailto:a+b@x.org?to=c@x.org&cc=d@x.org&subject=A%0D%0ABcc:%20e&body=1%0D%0A2"),
  ).toEqual({
    to: "a+b@x.org, c@x.org",
    cc: "d@x.org",
    subject: "A Bcc: e",
    text: "1\n2",
  });
  expect(read("MAILTO:?SUBJECT=100%")).toEqual({ to: "", cc: "", subject: "100%", text: "" });
  expect(read("https://x.org")).toEqual({ to: "", cc: "", subject: "", text: "" });
});

const withAccounts = async () => {
  const w = await open();
  w.app.resolve(accounts({})).watch(() => undefined);
  return w;
};

test("a link starts a new draft, and leaves one being written alone", async () => {
  const w = await withAccounts();
  const path = (url: string) => ({ input: { path: `/compose?mailto=${encodeURIComponent(url)}` } });
  expect(await w.app.run(goTo, path("mailto:ada@x.org?subject=Hi&body=Hello"))).toBe("started");
  expect(w.app.resolve(draft)).toMatchObject({
    phase: "editing",
    mode: "new",
    to: "ada@x.org",
    subject: "Hi",
    text: "Hello",
  });

  expect(await w.app.run(composeTo, { input: { url: "mailto:bob@x.org" } })).toBe("busy");
  expect(w.app.resolve(draft).to).toBe("ada@x.org");
  expect(w.app.resolve(hopes).notice.text).toContain("discard your draft");

  w.app.run(writeDraft, { input: { text: "" } });
  expect(await w.app.run(composeTo, { input: { url: "mailto:bob@x.org" } })).toBe("started");
  expect(w.app.resolve(draft).to).toBe("bob@x.org");
});

test("the server passes the link on and brings the window forward", async () => {
  const w = await withAccounts();
  w.world.window = true;
  const to = "/compose?mailto=mailto%3Aada%40x.org";
  expect(await w.app.run(mail.api["app.show"], { input: { to } })).toEqual({
    shown: to,
    window: "focused",
  });
  await until(() => w.app.resolve(draft).to === "ada@x.org");

  w.world.window = false;
  expect(await w.app.run(mail.api["app.show"], { input: { to: "/calendar" } })).toMatchObject({
    window: "opened",
  });
});
