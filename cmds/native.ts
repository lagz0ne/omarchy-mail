const link = process.argv[2] ?? "";

if (/^mailto:/i.test(link)) {
  await import("@/native/handoff.server");
} else {
  Object.assign(globalThis, { document: {} });
  await import("@tinkered/react");
  Reflect.deleteProperty(globalThis, "document");

  await import("@/native/app");
}

export {};
