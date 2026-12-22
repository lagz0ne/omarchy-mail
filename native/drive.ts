import { launch } from "@gpuix/react/automation";

export const start = (path: string, env: Record<string, string> = {}) =>
  launch({
    command: "bun",
    args: ["native/main.tsx", path],
    env: { GPUIX_BACKGROUND: "1", MAIL_URL: "http://127.0.0.1:6399", ...env },
  });
