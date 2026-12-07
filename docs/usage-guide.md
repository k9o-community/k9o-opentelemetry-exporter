# OpenTelemetry Exporter usage guide

Tasks in the order you do them. For orientation, see the [README](README.md); for every field and error, see the [API reference](api-reference.md). Placeholders are listed in the README.

For: integrators and operators. This documentation describes version `1.1.1`.

## Contents

1. [Bind the collector and its credential](#1-bind-the-collector-and-its-credential)
2. [Export spans](#2-export-spans)
3. [Export metrics](#3-export-metrics)
4. [Export log records](#4-export-log-records)
5. [Read the result and handle a failure](#5-read-the-result-and-handle-a-failure)
6. [Change the collector or the credential](#6-change-the-collector-or-the-credential)
7. [Stop it and remove it](#7-stop-it-and-remove-it)
8. [Follow the data end to end](#8-follow-the-data-end-to-end)

## 1. Bind the collector and its credential

**Goal**: Give the role `otel-exporter` a collector origin and a credential shape, so the three functions have somewhere to send.

**Before you start**:

- The extension is installed in the project and consent is given for `egress.authenticated_send` on the role `otel-exporter`.
- You are the operator who binds roles. The extension has no field for the collector or the credential, so this step happens in the platform's binding, not in a call.
- The collector answers OTLP/HTTP on `https`, port 443. OTLP's usual port, 4318, is unreachable.
- You know what the collector expects: no header, a bearer token, or HTTP basic. A scheme word of your own choosing, for example `api-key <value>`, cannot be expressed.

**Steps**:

1. Write the collector's origin as `https://` and a host, with no port: `<collector-origin>`. The snippet checks the form.
2. Choose the shape: `none`, `bearer` or `http_basic`.
3. Enter the origin, the shape and, for `bearer` or `http_basic`, the credential in the platform's binding for `otel-exporter`.

`snippets/illustrative/check-origin.ts`

Illustrative: shows the shape of the check. Replace the placeholders for your project.

```ts
// Checks that a collector origin has the form the platform's authenticated send can reach:
// https, and no port other than 443. OTLP/HTTP's usual port, 4318, is not reachable.

function checkCollectorOrigin(origin: string): string[] {
  const problems: string[] = [];
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return ["The origin is not a URL."];
  }
  if (url.protocol !== "https:") problems.push("Use https. Plain http is not sent.");
  if (url.port !== "") problems.push("Leave the port out. Only 443 is reachable.");
  return problems;
}

const problems = checkCollectorOrigin("<collector-origin>");
console.log(problems.length === 0 ? "The origin has the right form." : problems.join("\n"));
```

**Check**: Task 2 returns a result and not `OTEL_CREDENTIAL_BROKER_UNAVAILABLE`.

**When it goes wrong**:

- `OTEL_CREDENTIAL_BROKER_UNAVAILABLE` with `platform <status>` in the message: the platform's route refused the send. Check the binding of `otel-exporter`.
- `OTEL_INTERNAL_ERROR` with 401 or 403: the collector refused the credential. Check the shape and the value.

**Next**: export spans (task 2).

## 2. Export spans

**Goal**: Get a batch of spans into the collector.

**Before you start**:

- The binding of task 1 is in place.
- You have a project API key in your environment as `K9O_API_KEY`.

**Steps**:

1. Build the payload with one field, `spans`, an array. Each span needs `traceId`, `spanId`, `name`, `startTimeUnixNano` and `endTimeUnixNano`, and may carry `attributes` (string, number or boolean values) and `status` (`code` and an optional `message`). Times are strings of nanoseconds.
2. Invoke the function `export_spans` with that payload, as the snippet shows.
3. Read the answer. It is the collector's OTLP answer, for example `{ "partialSuccess": {} }`, or `{}` when the collector sent no JSON.

`snippets/illustrative/export_spans.ts` (curl: `snippets/illustrative/export_spans.sh`)

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```ts
// Illustrative: shows the shape of the call. Replace the placeholders for your project.

import { createClient } from "@k9o/core";

const k9o = createClient({
  baseUrl: "<gateway-url>",
  apiKey: process.env.K9O_API_KEY,
  orgSlug: "<org-slug>",
  projectSlug: "<project-slug>",
});

const result = await k9o.extensions.get("opentelemetry-exporter").functions.exportSpans({
  spans: [
    {
      traceId: "<trace-id>",
      spanId: "<span-id>",
      name: "<span-name>",
      startTimeUnixNano: "<start-time-nanos>",
      endTimeUnixNano: "<end-time-nanos>",
      attributes: { "http.route": "/orders", "retry.count": 0, cached: false },
    },
  ],
});
console.log(result);
```

**Check**: The spans appear in the collector's backend under their trace ids. The collector shows them on its own schedule; the extension does not read them back.

**When it goes wrong**:

- `OTEL_VALIDATION_ERROR`, `Payload field "spans" must be an array.`: the payload has no `spans` array. Nothing was sent.
- `OTEL_INTERNAL_ERROR`: the collector answered outside 200 to 299. See task 5.

**Next**: export metrics (task 3).

## 3. Export metrics

**Goal**: Get a batch of metrics into the collector.

**Before you start**: The same as task 2, for the function `export_metrics`.

**Steps**:

1. Build the payload with one field, `metrics`, an array. Each metric is placed in the batch as you wrote it. The extension reads no field of it, so write it in OTLP JSON: `name`, optional `description` and `unit`, and a `gauge` or a `sum` with `dataPoints` that carry `asDouble`, `timeUnixNano` and optional `attributes`.
2. Invoke the function `export_metrics` with it.

`snippets/illustrative/export_metrics.ts` (curl: `snippets/illustrative/export_metrics.sh`)

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```ts
// Illustrative: shows the shape of the call. Replace the placeholders for your project.

import { createClient } from "@k9o/core";

const k9o = createClient({
  baseUrl: "<gateway-url>",
  apiKey: process.env.K9O_API_KEY,
  orgSlug: "<org-slug>",
  projectSlug: "<project-slug>",
});

const result = await k9o.extensions.get("opentelemetry-exporter").functions.exportMetrics({
  metrics: [
    {
      name: "<metric-name>",
      unit: "1",
      sum: {
        isMonotonic: true,
        dataPoints: [{ asDouble: 42, timeUnixNano: "<time-nanos>", attributes: { queue: "orders" } }],
      },
    },
  ],
});
console.log(result);
```

**Check**: The metric appears in the collector's backend with the data point you sent.

**When it goes wrong**:

- `OTEL_VALIDATION_ERROR`, `Payload field "metrics" must be an array.`: send the array under `metrics`.
- `OTEL_INTERNAL_ERROR` with a 400 from the collector: the collector refused a metric. The extension does not check the shape, and the error carries the status without the collector's body, so read the collector's own logs for what it did not accept.

**Next**: export log records (task 4).

## 4. Export log records

**Goal**: Get a batch of log records into the collector.

**Before you start**: The same as task 2, for the function `export_logs`.

**Steps**:

1. Build the payload with one field, `logs`, an array of at least one record. Each record needs `timeUnixNano` and `body` (a string). It may carry `severityNumber`, `severityText`, `attributes` (string, number or boolean values), `traceId` and `spanId`.
2. Invoke the function `export_logs` with it.

`snippets/illustrative/export_logs.ts` (curl: `snippets/illustrative/export_logs.sh`)

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```ts
// Illustrative: shows the shape of the call. Replace the placeholders for your project.

import { createClient } from "@k9o/core";

const k9o = createClient({
  baseUrl: "<gateway-url>",
  apiKey: process.env.K9O_API_KEY,
  orgSlug: "<org-slug>",
  projectSlug: "<project-slug>",
});

const result = await k9o.extensions.get("opentelemetry-exporter").functions.exportLogs({
  logs: [
    {
      timeUnixNano: "<time-nanos>",
      severityNumber: 9,
      severityText: "INFO",
      body: "<log-message>",
      attributes: { component: "billing" },
      traceId: "<trace-id>",
      spanId: "<span-id>",
    },
  ],
});
console.log(result);
```

**Check**: The records appear in the collector's backend, linked to their trace when you sent `traceId`.

**When it goes wrong**:

- `OTEL_VALIDATION_ERROR`, `exportLogs requires at least one log record.`: `logs` is empty. Send a record.
- `OTEL_VALIDATION_ERROR`, `Payload field "logs" must be an array.`: send the array under `logs`.

**Next**: handle the outcomes in code (task 5).

## 5. Read the result and handle a failure

**Goal**: Tell an accepted batch from a partial acceptance, a collector refusal, a refused payload and a send that did not complete.

**Before you start**: Tasks 2 to 4 describe the payloads. A call has two kinds of outcome: a result (the collector answered 2xx) and an error with a code.

**Steps**:

1. Pass the function's result to `interpret`. An empty object means the collector answered 2xx with no JSON body, or with an empty one.
2. Pass a raised error to `interpretError`. The extension has already retried a collector answer of 429, 502, 503 or 504 up to 3 more times, so an `OTEL_INTERNAL_ERROR` with one of those statuses means all four attempts failed. Calling again starts a new round.

`snippets/illustrative/handle-result.ts`

Illustrative: shows the shape of the handling. Replace the placeholders for your project.

```ts
// Handling the outcomes of the functions export_spans, export_metrics and export_logs.

type ExportResult = {
  partialSuccess?: { rejectedSpans?: number; rejectedLogRecords?: number; errorMessage?: string };
};

type FunctionError = { code?: string; message?: string; details?: Record<string, unknown> };

function interpret(result: ExportResult): void {
  const partial = result.partialSuccess;
  if (partial === undefined) {
    console.log("The collector accepted the request.");
    return;
  }
  // The collector accepted the request and may have rejected some items.
  console.warn("Partial success:", JSON.stringify(partial));
}

function interpretError(error: FunctionError): void {
  switch (error.code) {
    case "OTEL_VALIDATION_ERROR":
      console.error("The payload was refused and nothing was sent:", error.message);
      break;
    case "OTEL_INTERNAL_ERROR":
      // The collector answered outside 200 to 299. details.status holds the status, details.path the path.
      console.error("The collector refused the batch:", error.message, error.details);
      break;
    case "OTEL_CREDENTIAL_BROKER_UNAVAILABLE":
      // The platform's authenticated send did not complete. No collector response was received.
      console.error("The send did not complete:", error.message, error.details);
      break;
    default:
      console.error(error.code, error.message);
  }
}

export { interpret, interpretError };
```

**Check**: With a good batch, `interpret` logs the accepted line. With a payload that has no array, `interpretError` logs the validation line and the collector received nothing.

**When it goes wrong**:

- `partialSuccess` with a rejected count: the collector took part of the batch. The extension does not resend the rejected items.
- `OTEL_INTERNAL_ERROR` with 429, 502, 503 or 504: the collector stayed unavailable through the retries. Wait, then send the batch again.
- `OTEL_INTERNAL_ERROR` with 400, 401, 403 or 413: a retry with the same batch and binding fails again. Fix the batch or the credential.

**Next**: change the collector or credential (task 6).

## 6. Change the collector or the credential

**Goal**: Send to a different collector, or after you rotate the credential.

**Before you start**: You are the operator who binds roles, and you hold the new origin or credential.

**Steps**:

1. Change the binding of `otel-exporter` in the platform: the origin, the shape or the credential.
2. Send the next call. Nothing in the extension or in your callers changes, because they name neither.

**Check**: The next batch appears in the new collector.

**When it goes wrong**:

- The batch still reaches the old collector: the binding was not changed for this project.
- A new collector that needs a header scheme word of its own choosing cannot be bound. Use none, bearer or http basic.

**Next**: stop and remove (task 7).

## 7. Stop it and remove it

**Goal**: Stop the extension sending and leave nothing behind.

**Steps**:

1. Stop the callers that invoke the three functions.
2. Uninstall the extension from the project.

**Check**: No further request reaches the collector from the project through this extension.

**Data removed**: The extension stores nothing, so nothing in the project needs removal. Batches already sent stay in the collector. Delete them there under your own retention policy. The operator's credential for `otel-exporter` is held by the platform; rotate or revoke it at the collector if you no longer want it valid.

## 8. Follow the data end to end

**What arrives**: A payload from a caller: an array of spans, metrics or log records.

**Where it is stored**: Nowhere in the project. The extension has no table and writes no audit event.

**What leaves**: One request to the platform's own route per attempt, carrying the plugin token, the method, the path (`/v1/traces`, `/v1/metrics` or `/v1/logs`), the `Content-Type` header and the JSON envelope. The platform attaches the credential and sends the request to the origin the operator bound, over `https` on port 443. The extension holds no credential and names no host.

**What comes back**: The collector's status and body. A 2xx body that is JSON comes back as the result. A 2xx body that is empty or not JSON comes back as `{}`. Any other status becomes `OTEL_INTERNAL_ERROR`.
