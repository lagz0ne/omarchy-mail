const link = process.argv[2] ?? "";

if (/^mailto:/i.test(link)) {
  await import("@/native/handoff.server");
} else {
  await import("@/native/app");
}

export {};
