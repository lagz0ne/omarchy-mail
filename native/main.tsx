Object.assign(globalThis, { document: {} });
await import("@tinkered/react");
Reflect.deleteProperty(globalThis, "document");

await import("./app");

export {};
