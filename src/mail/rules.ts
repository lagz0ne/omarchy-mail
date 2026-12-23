import { z } from "zod/mini";

import { recipeShape, routeKind } from "./contract";

export const ruleForm = z
  .object({
    kind: routeKind,
    who: z.string().check(z.trim(), z.toLowerCase()),
    host: z.string().check(z.trim(), z.toLowerCase()),
    target: z.string(),
  })
  .check(
    z.refine((r) => r.kind === "link" || r.who !== "", {
      path: ["who"],
      message: "Codes and sign-in links need a sender: a domain such as github.com, or an address.",
    }),
    z.refine((r) => r.kind !== "link" || r.who !== "" || r.host !== "", {
      path: ["host"],
      message: "Give a sender or a site; for every link, pick the browser above.",
    }),
  );

const list = z.pipe(
  z._default(z.string(), ""),
  z.transform((v) =>
    v
      .split(/[,\s]+/)
      .map((one) => one.trim())
      .filter(Boolean),
  ),
);

export const recipeForm = z.pipe(
  z.object({
    id: z.string(),
    name: z.string(),
    kind: z.string(),
    from: list,
    subject: z._default(z.string(), ""),
    host: list,
    text: z._default(z.string(), ""),
    after: z._default(z.string(), ""),
    pattern: z._default(z.string(), ""),
  }),
  z.transform((fields, ctx) => {
    const recipe = recipeShape.safeParse(fields);
    if (recipe.success) return recipe.data;

    ctx.issues.push({ code: "custom", message: "not a recipe yet", input: fields });
    return z.NEVER;
  }),
);
