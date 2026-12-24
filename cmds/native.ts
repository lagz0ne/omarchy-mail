const link = process.argv[2] ?? "";

const { TZ } = process.env;

/** A compiled app on Windows follows TZ only once code has set it (Bun 1.5.0). */
if (TZ) process.env.TZ = TZ;

if (/^mailto:/i.test(link)) {
  await import("@/native/handoff.server");
} else {
  await import("@/native/app");
}

export {};
