import { z } from "zod";

import { recipeShape, routeKind } from "./contract";

export const ruleForm = z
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

const list = z
  .string()
  .default("")
  .transform((v) =>
    v
      .split(/[,\s]+/)
      .map((one) => one.trim())
      .filter(Boolean),
  );

export const recipeForm = z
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
