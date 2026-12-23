import { z } from "zod/mini";

const nonzeroId = /[1-9a-f]/;

const attribute = z.strictObject({
  key: z.string().check(z.maxLength(256)),
  value: z.strictObject({ stringValue: z.string().check(z.maxLength(2048)) }),
});

export const span = z.strictObject({
  side: z.enum(["server", "browser", "ssr", "worker"]),
  traceId: z.string().check(
    z.regex(/^[0-9a-f]{32}$/),
    z.refine((id) => nonzeroId.test(id)),
  ),
  spanId: z.string().check(
    z.regex(/^[0-9a-f]{16}$/),
    z.refine((id) => nonzeroId.test(id)),
  ),
  parentSpanId: z.optional(z.string().check(z.regex(/^[0-9a-f]{16}$/))),
  flags: z.union([z.literal(0), z.literal(1)]),
  name: z.string().check(z.maxLength(256)),
  kind: z.literal(1),
  startTimeUnixNano: z.string().check(z.regex(/^\d{1,20}$/)),
  endTimeUnixNano: z.string().check(z.regex(/^\d{1,20}$/)),
  attributes: z.array(attribute).check(z.maxLength(32)),
  events: z
    .array(
      z.strictObject({
        name: z.string().check(z.maxLength(256)),
        timeUnixNano: z.string().check(z.regex(/^\d{1,20}$/)),
        attributes: z.array(attribute).check(z.maxLength(32)),
      }),
    )
    .check(z.maxLength(32)),
  status: z.strictObject({
    code: z.union([z.literal(1), z.literal(2)]),
    message: z.optional(z.string().check(z.maxLength(2048))),
  }),
});

export const logRecord = z.strictObject({
  time: z.int().check(z.nonnegative()),
  level: z.int().check(z.minimum(10), z.maximum(60)),
  msg: z.string().check(z.maxLength(2048)),
  service: z.string().check(z.minLength(1), z.maxLength(128)),
  side: z.enum(["server", "browser", "ssr", "worker"]),
  traceId: z.optional(z.string().check(z.regex(/^[0-9a-f]{32}$/))),
  spanId: z.optional(z.string().check(z.regex(/^[0-9a-f]{16}$/))),
  attributes: z.optional(
    z.record(z.string().check(z.maxLength(256)), z.string().check(z.maxLength(2048))),
  ),
});

export const telemetryBatch = z
  .strictObject({
    traces: z.array(span).check(z.maxLength(64)),
    logs: z.array(logRecord).check(z.maxLength(64)),
  })
  .check(z.refine((batch) => batch.traces.length + batch.logs.length <= 64));
