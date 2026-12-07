import { describe, expect, test } from "bun:test";
import {
  exportSpans,
  exportMetrics,
  exportLogs,
  withRetry,
  buildLogsPayload,
  buildTracesPayload,
  refusingSender,
  OTEL_EXPORTER_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
  type OtelSpan,
  type OtelMetric,
  type OtelLogRecord,
  EXPORTER_VERSION,
} from "../src/outbound.ts";
import { ExtensionError } from "../src/error.ts";

type Call = { role: string; request: SenderRequest };

function fakeSender(res: Partial<SenderResponse> = {}): { sender: AuthenticatedSender; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    sender: {
      async send(role, request) {
        calls.push({ role, request });
        return { status: 200, headers: {}, body: "{}", ...res };
      },
    },
  };
}

async function code(p: Promise<unknown>): Promise<ExtensionError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ExtensionError);
    return e as ExtensionError;
  }
  throw new Error("expected rejection");
}

const NO_WAIT = { sleep: async (_ms: number) => {} };

const SPAN: OtelSpan = {
  traceId: "aaaaaaaaaaaaaaaa",
  spanId: "bbbbbbbb",
  name: "test.operation",
  startTimeUnixNano: "1715000000000000000",
  endTimeUnixNano: "1715000000100000000",
  attributes: { "service.name": "test", "http.status_code": 200, cached: true },
};

const METRIC: OtelMetric = {
  name: "k9o.requests",
  unit: "1",
  sum: { dataPoints: [{ asDouble: 3, timeUnixNano: "1715000000000000000" }], isMonotonic: true },
};

const LOG: OtelLogRecord = {
  timeUnixNano: "1715000000000000000",
  severityNumber: 9,
  severityText: "INFO",
  body: "hello",
  attributes: { "service.name": "test", n: 3, ok: true },
  traceId: "aaaaaaaaaaaaaaaa",
  spanId: "bbbbbbbb",
};

function expectNoCredential(r: SenderRequest) {
  expect(r.url.includes("://")).toBe(false);
  expect(r.headers).toEqual({ "Content-Type": "application/json" });
  const names = Object.keys(r.headers!).map((h) => h.toLowerCase());
  expect(names).not.toContain("authorization");
  expect(names.some((n) => n.includes("api-key"))).toBe(false);
}

describe("role", () => {
  test("is otel-exporter", () => {
    expect(OTEL_EXPORTER_ROLE).toBe("otel-exporter");
  });
});

describe("exportSpans request shape", () => {
  test("POST /v1/traces, json header only, OTLP ResourceSpans body", async () => {
    const { sender, calls } = fakeSender({ body: JSON.stringify({ partialSuccess: { rejectedSpans: 0 } }) });
    const out = await exportSpans([SPAN], sender);
    expect(out).toEqual({ partialSuccess: { rejectedSpans: 0 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.role).toBe("otel-exporter");
    const r = calls[0]!.request;
    expect(r.method).toBe("POST");
    expect(r.url).toBe("/v1/traces");
    expectNoCredential(r);
    expect(JSON.parse(r.body!)).toEqual({
      resourceSpans: [
        {
          resource: { attributes: [] },
          scopeSpans: [
            {
              scope: { name: "k9o-opentelemetry-exporter", version: EXPORTER_VERSION },
              spans: [
                {
                  traceId: "aaaaaaaaaaaaaaaa",
                  spanId: "bbbbbbbb",
                  name: "test.operation",
                  startTimeUnixNano: "1715000000000000000",
                  endTimeUnixNano: "1715000000100000000",
                  attributes: [
                    { key: "service.name", value: { stringValue: "test" } },
                    { key: "http.status_code", value: { doubleValue: 200 } },
                    { key: "cached", value: { boolValue: true } },
                  ],
                  status: { code: 0 },
                },
              ],
            },
          ],
        },
      ],
    });
  });

  test("span without attributes gets [], explicit status is kept", () => {
    const { attributes: _drop, ...bare } = SPAN;
    const p = buildTracesPayload([{ ...bare, status: { code: 2, message: "boom" } }]) as {
      resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<Record<string, unknown>> }> }>;
    };
    const s = p.resourceSpans[0]!.scopeSpans[0]!.spans[0]!;
    expect(s["attributes"]).toEqual([]);
    expect(s["status"]).toEqual({ code: 2, message: "boom" });
  });
});

describe("exportMetrics request shape", () => {
  test("POST /v1/metrics with OTLP ResourceMetrics body", async () => {
    const { sender, calls } = fakeSender();
    await exportMetrics([METRIC], sender);
    const r = calls[0]!.request;
    expect(r.method).toBe("POST");
    expect(r.url).toBe("/v1/metrics");
    expectNoCredential(r);
    expect(JSON.parse(r.body!)).toEqual({
      resourceMetrics: [
        {
          resource: { attributes: [] },
          scopeMetrics: [
            { scope: { name: "k9o-opentelemetry-exporter", version: EXPORTER_VERSION }, metrics: [METRIC] },
          ],
        },
      ],
    });
  });
});

describe("response and error mapping", () => {
  test("non-2xx -> OTEL_INTERNAL_ERROR keeping the legacy message shapes", async () => {
    const t = await code(exportSpans([SPAN], fakeSender({ status: 401, body: "denied" }).sender));
    expect(t.code).toBe("OTEL_INTERNAL_ERROR");
    expect(t.message).toBe("OTLP export error 401: the collector did not accept the request.");
    expect(t.details?.["status"]).toBe(401);
    const m = await code(exportMetrics([METRIC], fakeSender({ status: 503, body: "busy" }).sender, NO_WAIT));
    expect(m.code).toBe("OTEL_INTERNAL_ERROR");
    expect(m.message).toBe("OTLP metrics export error 503: the collector did not accept the request.");
  });

  test("status boundaries: 199 and 300 are errors, 204 is success", async () => {
    for (const status of [199, 300]) {
      expect((await code(exportSpans([SPAN], fakeSender({ status }).sender))).code).toBe("OTEL_INTERNAL_ERROR");
    }
    expect(await exportSpans([SPAN], fakeSender({ status: 204, body: "" }).sender)).toEqual({});
  });

  test("2xx with a non-JSON or empty body is an empty result, not an error", async () => {
    expect(await exportSpans([SPAN], fakeSender({ body: "<html>" }).sender)).toEqual({});
    expect(await exportMetrics([METRIC], fakeSender({ body: "" }).sender)).toEqual({});
  });
});

describe("refusingSender (production default)", () => {
  test("rejects with OTEL_CREDENTIAL_BROKER_UNAVAILABLE and makes no fetch", async () => {
    const realFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      return new Response("{}");
    }) as unknown as typeof fetch;
    try {
      const direct = await code(refusingSender.send(OTEL_EXPORTER_ROLE, { method: "POST", url: "/v1/traces" }));
      expect(direct.code).toBe("OTEL_CREDENTIAL_BROKER_UNAVAILABLE");
      expect(direct.message).toContain("authenticated-send");

      for (const p of [
        exportSpans([SPAN], refusingSender),
        exportSpans([SPAN]),
        exportMetrics([METRIC]),
        exportLogs([LOG]),
        exportLogs([LOG], refusingSender),
      ]) {
        expect((await code(p)).code).toBe("OTEL_CREDENTIAL_BROKER_UNAVAILABLE");
      }
      expect(fetchCalls).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("exportLogs request shape and validation", () => {
  test("POST /v1/logs on the otel-exporter role with an OTLP ResourceLogs body", async () => {
    const { sender, calls } = fakeSender({ body: JSON.stringify({ partialSuccess: { rejectedLogRecords: 0 } }) });
    await exportLogs([LOG], sender);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.role).toBe("otel-exporter");
    const r = calls[0]!.request;
    expect(r.method).toBe("POST");
    expect(r.url).toBe("/v1/logs");
    expectNoCredential(r);
    expect(JSON.parse(r.body!)).toEqual({
      resourceLogs: [
        {
          resource: { attributes: [] },
          scopeLogs: [
            {
              scope: { name: "k9o-opentelemetry-exporter", version: EXPORTER_VERSION },
              logRecords: [
                {
                  timeUnixNano: "1715000000000000000",
                  severityNumber: 9,
                  severityText: "INFO",
                  body: { stringValue: "hello" },
                  attributes: [
                    { key: "service.name", value: { stringValue: "test" } },
                    { key: "n", value: { doubleValue: 3 } },
                    { key: "ok", value: { boolValue: true } },
                  ],
                  traceId: "aaaaaaaaaaaaaaaa",
                  spanId: "bbbbbbbb",
                },
              ],
            },
          ],
        },
      ],
    });
  });

  test("optional fields are omitted, attributes default to []", () => {
    const p = buildLogsPayload([{ timeUnixNano: "1", body: "b" }]) as {
      resourceLogs: Array<{ scopeLogs: Array<{ logRecords: Array<Record<string, unknown>> }> }>;
    };
    expect(p.resourceLogs[0]!.scopeLogs[0]!.logRecords[0]).toEqual({
      timeUnixNano: "1",
      body: { stringValue: "b" },
      attributes: [],
    });
  });

  test("empty and non-array input is rejected with OTEL_VALIDATION_ERROR before any send", async () => {
    const { sender, calls } = fakeSender();
    for (const bad of [[], undefined as unknown as OtelLogRecord[]]) {
      expect((await code(exportLogs(bad, sender))).code).toBe("OTEL_VALIDATION_ERROR");
    }
    expect(calls).toHaveLength(0);
  });

  test("non-2xx maps like the other exports; result parsed from a 2xx JSON body", async () => {
    const e = await code(exportLogs([LOG], fakeSender({ status: 400, body: "bad" }).sender));
    expect(e.code).toBe("OTEL_INTERNAL_ERROR");
    expect(e.message).toBe("OTLP logs export error 400: the collector did not accept the request.");
    expect(e.details).toEqual({ status: 400, path: "/v1/logs" });
    expect(await exportLogs([LOG], fakeSender({ body: "" }).sender)).toEqual({});
    const ok = { partialSuccess: { rejectedLogRecords: 2 } };
    expect(await exportLogs([LOG], fakeSender({ body: JSON.stringify(ok) }).sender)).toEqual(ok);
  });
});

describe("retry with backoff (injected sleep)", () => {
  function scripted(statuses: number[]) {
    const calls: SenderRequest[] = [];
    const sender: AuthenticatedSender = {
      async send(_role, request) {
        calls.push(request);
        const status = statuses[Math.min(calls.length - 1, statuses.length - 1)]!;
        return { status, headers: {}, body: status < 300 ? '{"partialSuccess":{}}' : "later" };
      },
    };
    return { sender, calls };
  }
  function sleeper() {
    const waits: number[] = [];
    return { waits, opts: { sleep: async (ms: number) => void waits.push(ms) } };
  }

  test("retries 429/502/503/504 with delays 1000, 1500, 2250 and a final error", async () => {
    for (const status of [429, 502, 503, 504]) {
      const { sender, calls } = scripted([status]);
      const { waits, opts } = sleeper();
      const e = await code(exportSpans([SPAN], sender, opts));
      expect(calls).toHaveLength(4);
      expect(waits).toEqual([1000, 1500, 2250]);
      expect(e.code).toBe("OTEL_INTERNAL_ERROR");
      expect(e.message).toBe(`OTLP export error ${status}: the collector did not accept the request.`);
    }
  });

  test("stops as soon as a response is not retryable, re-sending the same request", async () => {
    const { sender, calls } = scripted([503, 503, 200]);
    const { waits, opts } = sleeper();
    expect(await exportMetrics([METRIC], sender, opts)).toEqual({ partialSuccess: {} });
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([1000, 1500]);
    expect(calls[1]).toEqual(calls[0]!);
    expect(calls[2]!.url).toBe("/v1/metrics");
  });

  test("applies to exportLogs too", async () => {
    const { sender, calls } = scripted([502, 200]);
    const { waits, opts } = sleeper();
    await exportLogs([LOG], sender, opts);
    expect(calls).toHaveLength(2);
    expect(waits).toEqual([1000]);
  });

  test("non-retryable statuses (400, 401, 413, 500, 301) are sent once without waiting", async () => {
    for (const status of [400, 401, 413, 500, 301]) {
      const { sender, calls } = scripted([status]);
      const { waits, opts } = sleeper();
      await code(exportSpans([SPAN], sender, opts));
      expect(calls).toHaveLength(1);
      expect(waits).toEqual([]);
    }
    const { sender, calls } = scripted([200]);
    const { waits, opts } = sleeper();
    await exportSpans([SPAN], sender, opts);
    expect(calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  test("a thrown sender error is not retried and keeps its typed code", async () => {
    let n = 0;
    const waits: number[] = [];
    const sender: AuthenticatedSender = {
      async send() {
        n++;
        throw new ExtensionError("OTEL_CREDENTIAL_BROKER_UNAVAILABLE", "x");
      },
    };
    const e = await code(exportSpans([SPAN], sender, { sleep: async (ms) => void waits.push(ms) }));
    expect(e.code).toBe("OTEL_CREDENTIAL_BROKER_UNAVAILABLE");
    expect(n).toBe(1);
    expect(waits).toEqual([]);
  });

  test("withRetry returns the last response and is usable directly", async () => {
    let n = 0;
    const waits: number[] = [];
    const res = await withRetry(
      async () => ({ status: 429, headers: {}, body: String(++n) }),
      { sleep: async (ms) => void waits.push(ms) },
    );
    expect(res.body).toBe("4");
    expect(waits).toEqual([1000, 1500, 2250]);
  });

  test("default sleep really waits (setTimeout), one retry then success", async () => {
    const realSetTimeout = globalThis.setTimeout;
    const seen: number[] = [];
    globalThis.setTimeout = ((fn: () => void, ms?: number) => {
      seen.push(ms ?? 0);
      return realSetTimeout(fn, 0);
    }) as unknown as typeof setTimeout;
    try {
      const { sender } = scripted([503, 200]);
      await exportSpans([SPAN], sender);
      expect(seen).toEqual([1000]);
    } finally {
      globalThis.setTimeout = realSetTimeout;
    }
  });
});

describe("collector body and scope version", () => {
  test("a non-2xx collector body never appears in the error", async () => {
    const e = await code(exportSpans([SPAN], fakeSender({ status: 400, body: "token=SECRET-IN-BODY account=acme" }).sender));
    expect(e.message).not.toContain("SECRET-IN-BODY");
    expect(JSON.stringify(e.details)).not.toContain("SECRET-IN-BODY");
  });

  test("the scope version is the manifest version", async () => {
    const { manifest } = await import("../manifest.ts");
    expect(EXPORTER_VERSION).toBe(manifest.version);
    const spans = JSON.stringify(buildTracesPayload([SPAN]));
    expect(spans).toContain(`"version":"${EXPORTER_VERSION}"`);
    expect(spans).not.toContain('"version":"1.0.0"');
  });
});
