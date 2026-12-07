/**
 * k9o-opentelemetry-exporter — OTLP/HTTP span/metric push exporter.
 *
 * Pattern F: Observability connector — push exporter.
 *
 * Sends the caller's OpenTelemetry spans, metrics and log records
 * to the OTLP/HTTP collector the operator binds at install (any OTLP/HTTP-compatible backend (Grafana Tempo, Honeycomb, Jaeger,
 * Lightstep, Datadog OTLP endpoint, etc.).
 *
 * No inbound webhooks; purely outbound push.
 *
 * This package holds NO vendor credential and names NO destination. Export operations (src/outbound.ts) build a canonical
 * OTLP request (POST /v1/traces, POST /v1/metrics, POST /v1/logs; json body;
 * no auth header)
 * and hand it to an injected AuthenticatedSender; they refuse with
 * OTEL_CREDENTIAL_BROKER_UNAVAILABLE until the platform's authenticated-send
 * verb is extension-callable. Install handling is retired: the customer-chosen
 * OTLP endpoint is no longer accepted or stored here (it was Kibo-encrypted at
 * HEAD), and neither is the operator's auth header.
 *
 * Ported from root B: exportLogs (POST /v1/logs, same role `otel-exporter`)
 * and B's retry-with-backoff (429/502/503/504, 3 retries, 1 s x1.5, via an
 * injected sleep). B's gzip Content-Encoding selection is NOT ported (a
 * request header the platform sets).
 *
 * CONNECTION: one role, `otel-exporter` (issuer `operator-endpoint`, shape `bearer`, `shapes` none | bearer | http_basic). The operator
 * binds the collector's origin (https, port 443) and picks the credential shape at install, including `none` for a collector that needs no
 * header. Every request is path-only (`/v1/traces`, `/v1/metrics`, `/v1/logs`) and the platform attaches the header inside its own boundary.
 * A header scheme word of the operator's own choosing (for example `api-key abc`) cannot be expressed; the three shapes above are what the
 * platform offers.
 *
 * Sandbox functions export_spans, export_metrics and export_logs (src/background.ts) serve the three operations through the route sender
 * (src/route-sender.ts), which sends the plugin token to the platform's own route and nowhere else.
 *
 * No `hooks` declared: the validator refuses hooks without
 * surfaces.runtime_api.function, which this package does not have. The
 * enable/purge handlers it used to name had no implementation in src/.
 */

import type { Manifest } from "@k9o/extension-manifest";
import { MANIFEST_VERSION_V2_LAUNCH } from "@k9o/extension-manifest";

export const manifest: Manifest = {
  manifest_version: MANIFEST_VERSION_V2_LAUNCH,
  slug: "opentelemetry-exporter",
  name: "OpenTelemetry Exporter",
  version: "1.1.1",
  publisher: {
    name: "Kilimanjaro",
    url: "https://kilimanjaro.dev"
  },
  description:
    "Send spans, metrics and logs to the OTLP/HTTP collector the operator binds at install.",
  permissions: [{ domain: "egress", action: "authenticated_send", qualifier: ["otel-exporter"] }],
  requires: [
    {
      role: "otel-exporter",
      issuer: "operator-endpoint",
      shape: "bearer",
      shapes: ["none", "bearer", "http_basic"],
      purpose:
        "Sends OTLP spans, metrics and log records to the collector the operator binds, with the credential shape the operator picks (none, bearer or http basic).",
    },
  ],
  surfaces: {
    console: null,
    runtime_api: null,
    background_logic: {
      runtime_tier: "wasm",
      functions: [
        { name: "export_spans", runtime: "bun", tier: "sandbox", entry_point: "src/background.ts", description: "Exports a batch of OTLP spans (POST /v1/traces) to the collector the install binds." },
        { name: "export_metrics", runtime: "bun", tier: "sandbox", entry_point: "src/background.ts", description: "Exports a batch of OTLP metrics (POST /v1/metrics) to the collector the install binds." },
        { name: "export_logs", runtime: "bun", tier: "sandbox", entry_point: "src/background.ts", description: "Exports a batch of OTLP log records (POST /v1/logs) to the collector the install binds." },
      ],
    },
  },
  attribution: {
    built_by: "Kilimanjaro",
    function_category: "observability-monitoring",
  },
};
