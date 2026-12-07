import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import { handleExportLogs, handleExportMetrics, handleExportSpans } from "../src/handlers.ts";
import { OTEL_EXPORTER_ROLE, refusingSender, type AuthenticatedSender, type SenderRequest } from "../src/outbound.ts";
import { OtelErrorCode } from "../src/error.ts";
import { createRouteSender } from "../src/route-sender.ts";

const bg = readFileSync(join(import.meta.dir, "..", "src", "background.ts"), "utf8");

function fake(): { sender: AuthenticatedSender; calls: { role: string; request: SenderRequest }[] } {
  const calls: { role: string; request: SenderRequest }[] = [];
  return {
    calls,
    sender: {
      async send(role, request) {
        calls.push({ role, request });
        return { status: 200, headers: {}, body: "{}" };
      },
    },
  };
}

describe("sandbox functions", () => {
  const fns = (manifest.surfaces.background_logic as { functions: readonly { name: string; runtime: string; tier: string; entry_point: string; description: string }[] }).functions;

  test("manifest declares one sandbox bun function per outbound operation", () => {
    expect(fns.map((f) => f.name)).toEqual(["export_spans", "export_metrics", "export_logs"]);
    for (const f of fns) {
      expect(f.runtime).toBe("bun");
      expect(f.tier).toBe("sandbox");
      expect(f.entry_point).toBe("src/background.ts");
      expect(f.description.length).toBeGreaterThan(0);
    }
    expect(manifest.surfaces.background_logic?.runtime_tier).toBe("wasm");
  });

  test("declared names equal the names handled in src/background.ts", () => {
    const handled = [...bg.matchAll(/functions\.handle\("([a-z_]+)"/g)].map((m) => m[1]);
    expect(handled.sort()).toEqual(fns.map((f) => f.name).sort());
  });

  test("background.ts builds a route sender per frame and never the refusing sender", () => {
    expect(bg).toContain("createRouteSender");
    expect(bg).not.toContain("refusingSender");
  });

  test("export_spans dispatches to POST /v1/traces", async () => {
    const { sender, calls } = fake();
    await handleExportSpans({ spans: [{ traceId: "t", spanId: "s", name: "n", startTimeUnixNano: "1", endTimeUnixNano: "2" }] }, sender);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.role).toBe(OTEL_EXPORTER_ROLE);
    expect(calls[0]!.request.url).toBe("/v1/traces");
  });

  test("export_metrics dispatches to POST /v1/metrics", async () => {
    const { sender, calls } = fake();
    await handleExportMetrics({ metrics: [{ name: "m" }] }, sender);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.request.url).toBe("/v1/metrics");
  });

  test("export_logs dispatches to POST /v1/logs", async () => {
    const { sender, calls } = fake();
    await handleExportLogs({ logs: [{ timeUnixNano: "1", body: "hi" }] }, sender);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.request.url).toBe("/v1/logs");
  });

  test("a payload without the array is refused with OTEL_VALIDATION_ERROR before any send", async () => {
    const { sender, calls } = fake();
    for (const h of [handleExportSpans, handleExportMetrics, handleExportLogs]) {
      const err = await h({}, sender).catch((e) => e);
      expect(err.code).toBe(OtelErrorCode.VALIDATION_ERROR);
    }
    expect(calls).toHaveLength(0);
  });

  test("with the refusing sender every function refuses with OTEL_CREDENTIAL_BROKER_UNAVAILABLE", async () => {
    const a = await handleExportSpans({ spans: [] }, refusingSender).catch((e) => e);
    const b = await handleExportMetrics({ metrics: [] }, refusingSender).catch((e) => e);
    const c = await handleExportLogs({ logs: [{ timeUnixNano: "1", body: "x" }] }, refusingSender).catch((e) => e);
    for (const e of [a, b, c]) expect(e.code).toBe(OtelErrorCode.CREDENTIAL_BROKER_UNAVAILABLE);
  });
});

describe("opentelemetry-exporter credential grants", () => {
  test("requires pins one operator-endpoint role with its shapes, and the grant is authenticated_send for that role only", () => {
    expect(manifest.requires).toEqual([
      expect.objectContaining({ role: "otel-exporter", issuer: "operator-endpoint", shape: "bearer", shapes: ["none", "bearer", "http_basic"] }),
    ]);
    expect(manifest.permissions).toEqual([{ domain: "egress", action: "authenticated_send", qualifier: ["otel-exporter"] }]);
  });

  test("the route sender sends a path-only request with only the plugin token, and refuses a target naming a host", async () => {
    const posted: { url: string; headers: Record<string, string>; body: string }[] = [];
    const fetchImpl = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
      posted.push({ url, headers: init.headers, body: init.body });
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: { status: 200, headers: {}, body: "{}", bodyEncoding: "utf8" } }) };
    };
    const sender = createRouteSender({ baseUrl: "https://gw.example.test", projectSlug: "p", extensionSlug: "opentelemetry-exporter", pluginToken: "tok" }, fetchImpl);
    await handleExportSpans({ spans: [{ traceId: "t", spanId: "s", name: "n", startTimeUnixNano: "1", endTimeUnixNano: "2" }] }, sender);
    await handleExportMetrics({ metrics: [{ name: "m" }] }, sender);
    await handleExportLogs({ logs: [{ timeUnixNano: "1", body: "x" }] }, sender);
    expect(posted.map((c) => c.url)).toEqual(Array(3).fill("https://gw.example.test/@p/extensions/opentelemetry-exporter/credentials/otel-exporter/send"));
    expect(posted.map((c) => (JSON.parse(c.body) as { path: string }).path)).toEqual(["/v1/traces", "/v1/metrics", "/v1/logs"]);
    for (const c of posted) {
      expect(Object.keys(c.headers).sort()).toEqual(["authorization", "content-type"]);
      expect(Object.keys(JSON.parse(c.body) as object)).not.toContain("url");
    }
    for (const bad of ["https://evil.test/v1/traces", "//evil.test/v1/traces", "/v1/../x", "v1/traces"]) {
      await expect(sender.send("otel-exporter", { method: "POST", url: bad })).rejects.toMatchObject({ code: OtelErrorCode.CREDENTIAL_BROKER_UNAVAILABLE });
    }
    expect(posted).toHaveLength(3);
  });
});
