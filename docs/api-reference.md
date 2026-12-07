# OpenTelemetry Exporter API reference

Everything OpenTelemetry Exporter exposes. Checked against `manifest.ts`, `src/background.ts`, `src/handlers.ts`, `src/outbound.ts`, `src/route-sender.ts`, `src/error.ts`, `src/main.ts` and the tests in `test/`. Extension version `1.1.1`. For orientation, see the [README](README.md).

## Contents

1. [Functions](#1-functions)
2. [Routes and webhooks](#2-routes-and-webhooks)
3. [Tables](#3-tables)
4. [Schedules](#4-schedules)
5. [Settings](#5-settings)
6. [Events the extension writes](#6-events-the-extension-writes)
7. [Errors](#7-errors)

## 1. Functions

The extension declares three functions, all with runtime `bun`, tier `sandbox` and entry point `src/background.ts`, under runtime tier `wasm`. One invoke server serves them. A function is invoked at `POST /@<project-slug>/functions/opentelemetry-exporter_<function_name>/invoke`. The code names no role or scope that a caller needs.

Each function reads one array from the payload, builds an OTLP JSON envelope and hands one request to the platform's authenticated send under the role `otel-exporter`. The request has the method `POST`, a path-only target, the header `Content-Type: application/json` and the JSON body. The extension holds no credential and names no host: the operator binds the collector's origin and picks the credential shape (`none`, `bearer` or `http_basic`), and the platform attaches the credential. The collector must answer over `https` on port 443.

All three return the same result: the collector's JSON answer, parsed, when the status is from 200 to 299 and the body is JSON, and `{}` when the body is empty or is not JSON.

| Field | Type | Notes |
|---|---|---|
| `partialSuccess` | object | Present when the collector sends it. |
| `partialSuccess.rejectedSpans` | number | Items the collector rejected, as the collector reports them. |
| `partialSuccess.rejectedLogRecords` | number | The same for log records. |
| `partialSuccess.errorMessage` | string | The collector's message. |

The extension returns whatever JSON the collector sent. The fields above are the ones its result type names.

The three functions share these rules:

- The payload field must be an array. Anything else, a missing field, a non-object payload or a payload that is `null`, is refused with `OTEL_VALIDATION_ERROR` before any send.
- A response with status 429, 502, 503 or 504 is sent again, up to 3 more times, after waits of 1000, 1500 and 2250 ms. The same request is re-sent. After the last attempt the final response is handled like any other.
- Only responses are retried. An error raised by the platform's send, including `OTEL_CREDENTIAL_BROKER_UNAVAILABLE`, is returned at once.
- A final status outside 200 to 299 is returned as `OTEL_INTERNAL_ERROR`.
- No payload field other than the one listed for the function is read.
- The envelope's resource is `{ "attributes": [] }` and its scope is `{ "name": "k9o-opentelemetry-exporter", "version": "1.1.1" }`.

### `export_spans`

Sends a batch of spans as `POST /v1/traces`.

| | |
|---|---|
| Called by | any caller the gateway allows to invoke the function; the code checks no role |
| Needs | the role `otel-exporter` bound by the operator; no credential and no Vault secret in the caller |
| Idempotent | no. Each call sends the batch again, and the collector decides what a repeat means. |
| Limits | none set by the extension; at most 4 requests per call |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `spans` | array of span | yes | none | An empty array is sent as an empty batch. The extension does not check the items. |

A span:

| Field | Type | Required | Notes |
|---|---|---|---|
| `traceId` | string | yes | Sent as given. |
| `spanId` | string | yes | Sent as given. |
| `name` | string | yes | Sent as given. |
| `startTimeUnixNano` | string | yes | Nanoseconds since the Unix epoch, as a string. Sent as given. |
| `endTimeUnixNano` | string | yes | The same. |
| `attributes` | object | no | Each entry becomes `{ key, value }`. A string becomes `stringValue`, a number becomes `doubleValue` and any other value becomes `boolValue`. When absent, `attributes` is `[]`. |
| `status` | object | no | `{ code, message? }`, sent as given. When absent, `{ "code": 0 }`. |

Spans are placed in `resourceSpans[0].scopeSpans[0].spans`.

**Output**: the result above.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| `OTEL_VALIDATION_ERROR` | set by the gateway | `spans` is missing or not an array | Send the array. |
| `OTEL_INTERNAL_ERROR` | set by the gateway | The collector's final status is outside 200 to 299 | Read the status in the message. |
| `OTEL_CREDENTIAL_BROKER_UNAVAILABLE` | set by the gateway | The platform's authenticated send did not complete | Ask the operator to check the binding of `otel-exporter`. |

**Example**: `snippets/illustrative/export_spans.ts`, `snippets/illustrative/export_spans.sh`

### `export_metrics`

Sends a batch of metrics as `POST /v1/metrics`.

| | |
|---|---|
| Called by | any caller the gateway allows to invoke the function; the code checks no role |
| Needs | the role `otel-exporter` bound by the operator |
| Idempotent | no. Each call sends the batch again. |
| Limits | none set by the extension; at most 4 requests per call |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `metrics` | array of metric | yes | none | An empty array is sent as an empty batch. Each item is placed in the batch unchanged. |

A metric, as the extension's type names it:

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | string | yes | |
| `description` | string | no | |
| `unit` | string | no | |
| `gauge` | object | no | `{ dataPoints: [{ asDouble, timeUnixNano, attributes? }] }`. `attributes` is an object of string values. |
| `sum` | object | no | `{ dataPoints: [...], isMonotonic? }`, with data points as for `gauge`. |

The extension reads no field of a metric. It serialises each item as you send it, so write the item in OTLP JSON.

Metrics are placed in `resourceMetrics[0].scopeMetrics[0].metrics`.

**Output**: the result above.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| `OTEL_VALIDATION_ERROR` | set by the gateway | `metrics` is missing or not an array | Send the array. |
| `OTEL_INTERNAL_ERROR` | set by the gateway | The collector's final status is outside 200 to 299 | Read the status in the message. |
| `OTEL_CREDENTIAL_BROKER_UNAVAILABLE` | set by the gateway | The platform's authenticated send did not complete | Ask the operator to check the binding of `otel-exporter`. |

**Example**: `snippets/illustrative/export_metrics.ts`, `snippets/illustrative/export_metrics.sh`

### `export_logs`

Sends a batch of log records as `POST /v1/logs`.

| | |
|---|---|
| Called by | any caller the gateway allows to invoke the function; the code checks no role |
| Needs | the role `otel-exporter` bound by the operator |
| Idempotent | no. Each call sends the batch again. |
| Limits | at least 1 record; at most 4 requests per call |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `logs` | array of log record | yes | none | At least one record. |

A log record:

| Field | Type | Required | Notes |
|---|---|---|---|
| `timeUnixNano` | string | yes | Nanoseconds since the Unix epoch, as a string. |
| `body` | string | yes | Sent as `body: { stringValue }`. |
| `severityNumber` | number | no | Omitted from the request when absent. |
| `severityText` | string | no | Omitted from the request when absent. |
| `attributes` | object | no | Converted as for spans. When absent, `[]`. |
| `traceId` | string | no | Omitted when absent or empty. |
| `spanId` | string | no | Omitted when absent or empty. |

Records are placed in `resourceLogs[0].scopeLogs[0].logRecords`.

**Output**: the result above.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| `OTEL_VALIDATION_ERROR` | set by the gateway | `logs` is missing, is not an array, or is empty | Send at least one record. |
| `OTEL_INTERNAL_ERROR` | set by the gateway | The collector's final status is outside 200 to 299 | Read the status in the message. |
| `OTEL_CREDENTIAL_BROKER_UNAVAILABLE` | set by the gateway | The platform's authenticated send did not complete | Ask the operator to check the binding of `otel-exporter`. |

**Example**: `snippets/illustrative/export_logs.ts`, `snippets/illustrative/export_logs.sh`

## 2. Routes and webhooks

None. The manifest declares no runtime API surface, no Console surface and no webhook ingress, and the package registers no route handler. Only the three functions are callable.

## 3. Tables

None. The package has no migration and creates no table.

## 4. Schedules

None. The extension declares no schedule and no hook.

## 5. Settings

The extension declares no install setting and reads no request value that changes behaviour. The retry values are fixed in the code:

| Name | Value | Notes |
|---|---|---|
| Retried statuses | 429, 502, 503, 504 | Not configurable. |
| Retries | 3 | After the first attempt, so 4 requests at most. |
| Waits | 1000, 1500, 2250 ms | The first is 1000 ms and each next wait is 1.5 times the last, rounded. |

Permission the manifest declares:

| Domain | Action | Qualifier |
|---|---|---|
| `egress` | `authenticated_send` | `otel-exporter` |

Credential requirement the manifest declares:

| Role | Issuer | Default shape | Allowed shapes | Purpose |
|---|---|---|---|---|
| `otel-exporter` | `operator-endpoint` | `bearer` | `none`, `bearer`, `http_basic` | Sends OTLP spans, metrics and log records to the collector the operator binds, with the credential shape the operator picks. |

The operator binds the collector's origin (`https`, port 443) and chooses the shape at install, including `none` for a collector that needs no header. The extension sends no `Authorization` header of its own and sets no header other than `Content-Type`. The reach of the platform's authenticated send is limited:

- `https` only, and no port: the collector must answer on 443. Port 4318 is unreachable.
- Three shapes only. A header scheme word of the operator's own choosing cannot be expressed.

## 6. Events the extension writes

None. The extension writes no audit event.

## 7. Errors

The extension raises three codes. Each error carries the code, a message and, for two of them, details. The HTTP status is set by the gateway that runs the function; the extension does not set one.

### `OTEL_VALIDATION_ERROR`

The payload was refused and nothing was sent. A retry with the same payload fails again.

| Message | Meaning |
|---|---|
| `Payload field "spans" must be an array.` | `export_spans` got no array under `spans`. |
| `Payload field "metrics" must be an array.` | `export_metrics` got no array under `metrics`. |
| `Payload field "logs" must be an array.` | `export_logs` got no array under `logs`. |
| `exportLogs requires at least one log record.` | `logs` is an empty array. |

### `OTEL_INTERNAL_ERROR`

The collector answered, after any retries, with a status below 200 or from 300 up. The details hold `status` (the number) and `path` (`/v1/traces`, `/v1/metrics` or `/v1/logs`). The message is the label, the status and a fixed sentence: `<label> <status>: the collector did not accept the request.` The collector's response body is in neither the message nor the details.

| Message begins | Function |
|---|---|
| `OTLP export error <status>: ` | `export_spans` |
| `OTLP metrics export error <status>: ` | `export_metrics` |
| `OTLP logs export error <status>: ` | `export_logs` |

A status of 429, 502, 503 or 504 here means all four attempts got that kind of answer. Other statuses are not retried and a repeat with the same batch and binding gives the same answer.

### `OTEL_CREDENTIAL_BROKER_UNAVAILABLE`

The platform's authenticated send did not complete, and no collector response was received. The message reads `The platform's authenticated send did not complete (<reason>). No collector response was received.` The reasons:

| Reason | Meaning | Details |
|---|---|---|
| `platform <status>` | The platform's route answered with a status outside 200 to 299. | `platformStatus` and `platformCode`; the code is the platform's, or null when none was sent. The platform's message is never copied into the error. |
| `unreadable_reply` | The platform's answer held no numeric status. | none |
| `bad_target` | The request target was not a single-slash path without a host, scheme, backslash, control character or dot segment. | none. The extension builds its own paths, so a caller does not meet this reason. |

The error is not retried by the extension. A repeat can succeed once the cause at the platform or the binding is fixed.

The package's `install` function also raises this code with a message about the credential service, and always. Nothing registers `install`, so no caller receives that form.

### Errors with no `OTEL_` code

A call whose frame carries no base URL, project slug or plugin token fails with a plain error, `dispatch context incomplete: the frame carries no baseUrl, projectSlug or pluginToken`. It carries no code. Invoke the functions through the gateway.
