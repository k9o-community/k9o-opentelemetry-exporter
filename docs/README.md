# OpenTelemetry Exporter

OpenTelemetry Exporter runs three sandbox functions that send a batch of OTLP/HTTP spans, metrics or log records to the collector the operator binds at install. It connects to the collector in one direction: the extension builds the request, and the platform attaches the credential and sends it. The extension never holds the credential and never names a host.

This page is for evaluators, integrators and operators. For tasks in order, read [usage-guide.md](usage-guide.md). For every function, field and error, read [api-reference.md](api-reference.md). This documentation describes version `1.1.1`.

## Contents

1. [Quick start](#1-quick-start)
2. [What it does and does not do](#2-what-it-does-and-does-not-do)
3. [Requirements](#3-requirements)
4. [Install and configure](#4-install-and-configure)
5. [Troubleshooting](#5-troubleshooting)
6. [What it stores and where it sends data](#6-what-it-stores-and-where-it-sends-data)
7. [Limits](#7-limits)
8. [Placeholders](#8-placeholders)
9. [Where to go next](#9-where-to-go-next)

## 1. Quick start

Install the extension and consent to its permission ([section 4](#4-install-and-configure)), and have the operator bind the collector for the role `otel-exporter`. Then send one span:

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```ts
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
    },
  ],
});
console.log(result);
```

The result is the collector's OTLP answer as an object. The first task of the [usage guide](usage-guide.md) checks the binding. The second sends one span.

Each function has a Platform SDK sample (`.ts`) and a curl sample (`.sh`) in [snippets/illustrative/](snippets/illustrative/).

## 2. What it does and does not do

It does:

- Declare three functions: `export_spans`, `export_metrics` and `export_logs`. Each takes a JSON payload and returns the collector's OTLP answer as an object.
- Send `export_spans` as `POST /v1/traces`, `export_metrics` as `POST /v1/metrics` and `export_logs` as `POST /v1/logs`, each with a JSON body and the header `Content-Type: application/json`.
- Read the batch from one payload field: `spans`, `metrics` or `logs`. The field must be an array.
- Wrap the batch in an OTLP JSON envelope (`resourceSpans`, `resourceMetrics` or `resourceLogs`) with an empty resource and the scope name `k9o-opentelemetry-exporter`.
- Send every request through the platform's authenticated send under the role `otel-exporter`. The request carries a path only. The operator's binding supplies the collector's origin, and the platform attaches the credential.
- Retry a response with status 429, 502, 503 or 504 up to 3 more times, after waits of 1000, 1500 and 2250 ms.
- Return a collector answer outside 200 to 299 as the error `OTEL_INTERNAL_ERROR`, with the status in the message. The collector's body is not included.

It does not:

- Hold a credential or a collector address. The operator binds both for the role `otel-exporter`, and the extension has no field for either.
- Reach a collector on port 4318, or on any port other than 443, and it does not send over plain HTTP. The platform's authenticated send takes `https` and port 443 only.
- Express a header scheme word of the operator's own choosing, for example `api-key <value>`. The role offers three shapes: none, bearer and http basic.
- Collect telemetry. It sends the batch a caller puts in the payload and reads no span, metric or log from anywhere else.
- Set resource attributes. The envelope carries an empty resource, so add resource information in the collector or inside each item.
- Compress a body. It sends plain JSON and sets no `Content-Encoding`.
- Retry an error raised before a response arrives, for example a refusal by the platform's send. That error is returned at once.
- Validate the content of a span or a metric. It checks that the payload field is an array, and that `logs` is not empty, and nothing more.
- Create tables, write audit events, cache a result or keep any record of a call.
- Register a route. The manifest declares no runtime API and no Console surface. Only the three functions are callable.
- Install or uninstall through a handler. The package's `install` function always refuses with `OTEL_CREDENTIAL_BROKER_UNAVAILABLE`, and nothing registers it. The operator's binding of the role is the install step.

## 3. Requirements

| Need | Detail |
|---|---|
| Project | A project with the extension installed (version `1.1.1`) and consent given for the permission in section 4. |
| Collector | An OTLP/HTTP collector that answers `POST /v1/traces`, `/v1/metrics` and `/v1/logs` over `https` on port 443. |
| Credential role | `otel-exporter`, issuer `operator-endpoint`. The operator binds the collector's origin and picks one shape: none, bearer or http basic. |
| Function access | A project API key, for the server SDK or the invoke route. |
| Runtime | Three sandbox functions on the `bun` runtime, runtime tier `wasm`, entry point `src/background.ts`. |
| Vault | No Vault secret. The extension declares none. |

## 4. Install and configure

The extension asks for one permission:

| Permission | Why |
|---|---|
| `egress.authenticated_send` for the role `otel-exporter` | Every export goes through the platform's authenticated send under that role. |

The extension has one credential requirement and no setting.

| Role | Issuer | Shapes | What the operator enters |
|---|---|---|---|
| `otel-exporter` | `operator-endpoint` | `none`, `bearer`, `http_basic` | The collector's origin (`https`, port 443) and, for `bearer` or `http_basic`, the credential. The shape is chosen at install. Pick `none` for a collector that needs no header. |

The platform builds the authorization header from the shape. A scheme word of the operator's own choosing cannot be expressed, so a collector that demands one is not reachable through this role. The manifest declares no install setting and the code reads none.

## 5. Troubleshooting

| You see | Cause | Fix |
|---|---|---|
| `OTEL_VALIDATION_ERROR`, message `Payload field "spans" must be an array.` (or `"metrics"`, `"logs"`) | The payload has no such field, or the field is not an array. | Send the array under the field the function reads. |
| `OTEL_VALIDATION_ERROR`, message `exportLogs requires at least one log record.` | `logs` is an empty array. | Send at least one record. |
| `OTEL_CREDENTIAL_BROKER_UNAVAILABLE`, message `The platform's authenticated send did not complete (platform <status>)...` | The platform's route answered with a status outside 200 to 299. The details hold `platformStatus` and the platform's `platformCode` when it sent one. | Ask the operator to check the binding of `otel-exporter`. No collector response was received. |
| `OTEL_CREDENTIAL_BROKER_UNAVAILABLE`, message with `unreadable_reply` | The platform's reply held no numeric status. | Call again. If it repeats, report it to the operator. |
| `OTEL_INTERNAL_ERROR`, message `OTLP export error <status>: the collector did not accept the request.` | The collector answered outside 200 to 299 after any retries. The message names the function's kind: `OTLP export error` for spans, `OTLP metrics export error`, `OTLP logs export error`. | Read the status. The collector's body is not in the error, so read the collector's own logs for the reason. A 401 or 403 points at the credential shape or value; a 400 points at the batch. |
| The collector listens on port 4318 | The platform's authenticated send reaches port 443 only. | Put the collector behind `https` on 443 and ask the operator to bind that origin. |
| The collector needs a header such as `api-key <value>` | A scheme word of the operator's choosing cannot be expressed. | Use a collector or a gateway in front of it that accepts none, bearer or http basic. |
| An error with no `OTEL_` code and the message `dispatch context incomplete` | The call frame carried no base URL, project slug or plugin token. | Invoke the function through the gateway. |
| The result is `{}` and no data shows at the collector | The collector answered 2xx with a body that is empty or not JSON. The extension returns `{}`. | Check the collector. A 2xx is the collector's acceptance. |
| `partialSuccess` in the result with a rejected count | The collector accepted the request and rejected some items. | Read `errorMessage` and fix those items. The extension does not resend. |

## 6. What it stores and where it sends data

**Stored.** The extension has no migration and creates no table. It writes no audit event, keeps no cache and sets no retention period, because it keeps nothing. The batch exists only inside the request that is sent.

**Sent.** Each call makes one request to the platform's own route, `<gateway-url>/@<project-slug>/extensions/opentelemetry-exporter/credentials/otel-exporter/send`, with the call's plugin token in an `Authorization` header. The body names the method (`POST`), a path, the header `Content-Type: application/json` and the JSON body. The platform adds the credential and sends the request to the origin the operator bound.

| Function | Path | Envelope |
|---|---|---|
| `export_spans` | `/v1/traces` | `resourceSpans` > `scopeSpans` > `spans` |
| `export_metrics` | `/v1/metrics` | `resourceMetrics` > `scopeMetrics` > `metrics` |
| `export_logs` | `/v1/logs` | `resourceLogs` > `scopeLogs` > `logRecords` |

The scope is `{ "name": "k9o-opentelemetry-exporter", "version": "1.1.1" }` and the resource is `{ "attributes": [] }`. A path that names a host, a scheme, a backslash, a control character or a dot segment is refused before any call. The extension builds its own paths, so a caller cannot trigger that refusal.

What leaves for the collector: the content of the batch you send, and nothing else. If your network restricts outbound traffic from the platform, allow the host the operator bound, on port 443.

The collector keeps what it receives under its own terms and retention. The extension does not delete from the collector.

## 7. Limits

| Limit | Value |
|---|---|
| Scheme and port to the collector | `https` and 443 only |
| Credential shapes | `none`, `bearer`, `http_basic` |
| Requests per call | 1, plus up to 3 retries |
| Retried statuses | 429, 502, 503, 504 |
| Waits between retries | 1000, 1500 and 2250 ms |
| `export_logs` batch | at least 1 record |
| Batch size, payload size, timeout | The extension sets none. |

Limits the collector applies to a request, for example a body size cap, are the collector's, and the extension does not repeat them.

## 8. Placeholders

| Placeholder | Meaning |
|---|---|
| `<collector-origin>` | The collector's origin as the operator binds it: `https://` and a host, with no port. |
| `<trace-id>` | A trace id as the collector expects it in OTLP JSON: 32 hexadecimal characters. |
| `<span-id>` | A span id as the collector expects it in OTLP JSON: 16 hexadecimal characters. |
| `<span-name>`, `<metric-name>`, `<log-message>` | Example names and text. |
| `<start-time-nanos>`, `<end-time-nanos>`, `<time-nanos>` | Times as strings of nanoseconds since the Unix epoch. |
| `<gateway-url>` | The base URL of your platform API: scheme and host. |
| `<org-slug>` | The slug of your organization. |
| `<project-slug>` | The slug of your project. |
| `<status>` | An HTTP status in an error message. |
| `<value>` | A credential value in a collector's header. |
| `$K9O_BASE_URL` | Base URL of your platform API (curl samples). |
| `$K9O_PROJECT` | The slug of your project (curl samples). |
| `$K9O_API_KEY` | Your project API key, read from the environment. |

## 9. Where to go next

- [usage-guide.md](usage-guide.md): check the binding, export spans, metrics and logs, handle a failure, follow the data, remove the extension.
- [api-reference.md](api-reference.md): the three functions, the payload fields, the permission, the settings and the errors.
