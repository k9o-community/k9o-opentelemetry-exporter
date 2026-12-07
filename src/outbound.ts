/**
 * k9o-opentelemetry-exporter: outbound OTLP/HTTP export behind the credential
 * seam.
 *
 * No code in this file reads, stores, decrypts or forwards a vendor
 * credential. Every request is handed to an injected `AuthenticatedSender`
 * which mirrors the platform oracle verb `authenticated_send(role, request)`:
 * the extension builds the canonical request (method, path-relative url,
 * non-secret headers, body); the platform attaches the credential inside its
 * own boundary, sends the request to the OTLP endpoint the install's
 * descriptor binds (the customer-chosen collector; never one the extension
 * names), and returns only the downstream response.
 *
 * `refusingSender` refuses every call with
 * OTEL_CREDENTIAL_BROKER_UNAVAILABLE and performs no network I/O; it is the default where no sender is injected.
 *
 * In the deployed functions the sender is the route sender (src/route-sender.ts): it sends a path-only request and the platform
 * attaches the operator-bound origin and credential. Limits of the platform's authenticated send:
 *  - https only, and no port: a collector must answer on 443. OTLP/HTTP's usual port, 4318, is unreachable.
 *  - credential shapes: `none`, `bearer` and `http_basic` only. A scheme word of the operator's choosing cannot be expressed.
 *
 * Operations: exportSpans (POST /v1/traces), exportMetrics (POST /v1/metrics),
 * exportLogs (POST /v1/logs). All urls are relative to the bound endpoint and
 * all use the one role `otel-exporter` (one collector endpoint).
 *
 * Retry (ported from root B's postWithRetry): a response with status 429, 502,
 * 503 or 504 is re-sent up to 3 more times with delays of 1000, 1500 and 2250
 * ms (1 s, multiplier 1.5). The wait goes through an injected `sleep`
 * (default: setTimeout), so tests never wait. Only RESPONSES are retried: an
 * error thrown by the sender (including the refusal above) propagates at once,
 * and the final non-2xx response maps to the same error as before. Not ported:
 * B's gzip `Content-Encoding` selection (a request header the platform sets).
 */

import { ExtensionError, OtelErrorCode } from "./error.ts";

// ---------------------------------------------------------------------------
// Seam
// ---------------------------------------------------------------------------

/** The exporter's own version, reported as the instrumentation scope version. A test pins it to the manifest. */
export const EXPORTER_VERSION = "1.1.1";

/** Credential role name the install descriptor binds for the OTLP exporter. */
export const OTEL_EXPORTER_ROLE = "otel-exporter";

export type SenderRequest = {
  method: string;
  /**
   * Path-relative request target (e.g. `/v1/traces`), resolved against the
   * endpoint the install binds. A sender must ignore any host.
   */
  url: string;
  headers?: Record<string, string>;
  body?: string;
};

export type SenderResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

/** Mirrors the oracle verb `authenticated_send(role, request)`. */
export interface AuthenticatedSender {
  send(role: string, request: SenderRequest): Promise<SenderResponse>;
}

/** Production default: refuses until the platform verb exists. */
export const refusingSender: AuthenticatedSender = {
  async send(): Promise<SenderResponse> {
    throw new ExtensionError(
      OtelErrorCode.CREDENTIAL_BROKER_UNAVAILABLE,
      "OTLP export requires the platform's authenticated-send verb, which is not available yet. " +
        "No request was made.",
    );
  },
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type OtelSpan = {
  traceId: string;
  spanId: string;
  name: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes?: Record<string, string | number | boolean>;
  status?: { code: number; message?: string };
};

export type OtelMetric = {
  name: string;
  description?: string;
  unit?: string;
  gauge?: { dataPoints: { asDouble: number; timeUnixNano: string; attributes?: Record<string, string> }[] };
  sum?: { dataPoints: { asDouble: number; timeUnixNano: string; attributes?: Record<string, string> }[]; isMonotonic?: boolean };
};

export type OtelLogRecord = {
  timeUnixNano: string;
  severityNumber?: number;
  severityText?: string;
  /** Log message text (sent as an OTLP stringValue body). */
  body: string;
  attributes?: Record<string, string | number | boolean>;
  traceId?: string;
  spanId?: string;
};

export type ExportResult = {
  partialSuccess?: { rejectedSpans?: number; rejectedLogRecords?: number; errorMessage?: string };
};

// ---------------------------------------------------------------------------
// Pure payload builders (OTLP JSON)
// ---------------------------------------------------------------------------

/**
 * OTLP JSON ResourceSpans envelope. The K9O platform adds resource attributes
 * at the collector layer, so the resource is empty.
 */
export function buildTracesPayload(spans: OtelSpan[]): unknown {
  return {
    resourceSpans: [
      {
        resource: { attributes: [] },
        scopeSpans: [
          {
            scope: { name: "k9o-opentelemetry-exporter", version: EXPORTER_VERSION },
            spans: spans.map((s) => ({
              traceId: s.traceId,
              spanId: s.spanId,
              name: s.name,
              startTimeUnixNano: s.startTimeUnixNano,
              endTimeUnixNano: s.endTimeUnixNano,
              attributes: s.attributes
                ? Object.entries(s.attributes).map(([k, v]) => ({
                    key: k,
                    value:
                      typeof v === "string"
                        ? { stringValue: v }
                        : typeof v === "number"
                          ? { doubleValue: v }
                          : { boolValue: v },
                  }))
                : [],
              status: s.status ?? { code: 0 },
            })),
          },
        ],
      },
    ],
  };
}

/** OTLP JSON ResourceMetrics envelope. */
export function buildMetricsPayload(metrics: OtelMetric[]): unknown {
  return {
    resourceMetrics: [
      {
        resource: { attributes: [] },
        scopeMetrics: [
          {
            scope: { name: "k9o-opentelemetry-exporter", version: EXPORTER_VERSION },
            metrics,
          },
        ],
      },
    ],
  };
}

/** OTLP JSON ResourceLogs envelope. */
export function buildLogsPayload(logs: OtelLogRecord[]): unknown {
  return {
    resourceLogs: [
      {
        resource: { attributes: [] },
        scopeLogs: [
          {
            scope: { name: "k9o-opentelemetry-exporter", version: EXPORTER_VERSION },
            logRecords: logs.map((l) => ({
              timeUnixNano: l.timeUnixNano,
              ...(l.severityNumber !== undefined ? { severityNumber: l.severityNumber } : {}),
              ...(l.severityText !== undefined ? { severityText: l.severityText } : {}),
              body: { stringValue: l.body },
              attributes: l.attributes
                ? Object.entries(l.attributes).map(([k, v]) => ({
                    key: k,
                    value:
                      typeof v === "string"
                        ? { stringValue: v }
                        : typeof v === "number"
                          ? { doubleValue: v }
                          : { boolValue: v },
                  }))
                : [],
              ...(l.traceId ? { traceId: l.traceId } : {}),
              ...(l.spanId ? { spanId: l.spanId } : {}),
            })),
          },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Retry
// ---------------------------------------------------------------------------

/** Statuses an OTLP exporter retries (OTLP/HTTP spec). */
export const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([429, 502, 503, 504]);
export const RETRY_MAX_RETRIES = 3;
export const RETRY_INITIAL_DELAY_MS = 1000;
export const RETRY_MULTIPLIER = 1.5;

export type RetryOptions = {
  /** Injected wait; defaults to a setTimeout-based sleep. */
  sleep?: (ms: number) => Promise<void>;
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * withRetry: call `fn`; while the response status is retryable and fewer than
 * RETRY_MAX_RETRIES retries were made, wait (1000, 1500, 2250 ms) and call
 * again. Returns the last response. Errors thrown by `fn` are not retried.
 */
export async function withRetry(
  fn: () => Promise<SenderResponse>,
  opts: RetryOptions = {},
): Promise<SenderResponse> {
  const sleep = opts.sleep ?? defaultSleep;
  let delay = RETRY_INITIAL_DELAY_MS;
  for (let retry = 0; ; retry++) {
    const res = await fn();
    if (!RETRYABLE_STATUSES.has(res.status) || retry >= RETRY_MAX_RETRIES) return res;
    await sleep(delay);
    delay = Math.round(delay * RETRY_MULTIPLIER);
  }
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

async function post(
  sender: AuthenticatedSender,
  path: "/v1/traces" | "/v1/metrics" | "/v1/logs",
  payload: unknown,
  label: string,
  opts: RetryOptions,
): Promise<ExportResult> {
  const body = JSON.stringify(payload);
  const res = await withRetry(
    () =>
      sender.send(OTEL_EXPORTER_ROLE, {
        method: "POST",
        url: path,
        headers: { "Content-Type": "application/json" },
        body,
      }),
    opts,
  );

  if (res.status < 200 || res.status >= 300) {
    // The collector's body is not echoed: it can carry the exported records or the collector's own account details.
    throw new ExtensionError(
      OtelErrorCode.INTERNAL_ERROR,
      `${label} ${res.status}: the collector did not accept the request.`,
      { status: res.status, path },
    );
  }

  try {
    return JSON.parse(res.body) as ExportResult;
  } catch {
    return {};
  }
}

/** exportSpans: POST /v1/traces with an OTLP JSON ResourceSpans envelope. */
export async function exportSpans(
  spans: OtelSpan[],
  sender: AuthenticatedSender = refusingSender,
  opts: RetryOptions = {},
): Promise<ExportResult> {
  return post(sender, "/v1/traces", buildTracesPayload(spans), "OTLP export error", opts);
}

/** exportMetrics: POST /v1/metrics with an OTLP JSON ResourceMetrics envelope. */
export async function exportMetrics(
  metrics: OtelMetric[],
  sender: AuthenticatedSender = refusingSender,
  opts: RetryOptions = {},
): Promise<ExportResult> {
  return post(sender, "/v1/metrics", buildMetricsPayload(metrics), "OTLP metrics export error", opts);
}

/** exportLogs: POST /v1/logs with an OTLP JSON ResourceLogs envelope. */
export async function exportLogs(
  logs: OtelLogRecord[],
  sender: AuthenticatedSender = refusingSender,
  opts: RetryOptions = {},
): Promise<ExportResult> {
  if (!Array.isArray(logs) || logs.length === 0) {
    throw new ExtensionError(OtelErrorCode.VALIDATION_ERROR, "exportLogs requires at least one log record.");
  }
  return post(sender, "/v1/logs", buildLogsPayload(logs), "OTLP logs export error", opts);
}
