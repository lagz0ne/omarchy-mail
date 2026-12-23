export const tabs = ["accounts", "folders", "routing", "appearance", "privacy"] as const;

export type Tab = (typeof tabs)[number];

export const parts = ["theme", "font", "grouping", "conversations"] as const;

export type Part = (typeof parts)[number];
