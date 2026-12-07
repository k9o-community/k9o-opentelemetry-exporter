import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import * as main from "../src/main.ts";
import { install, uninstall, RETIRED_MESSAGE } from "../src/main.ts";
import { OtelErrorCode } from "../src/error.ts";

describe("opentelemetry-exporter manifest", () => {
  test("slug is 'opentelemetry-exporter'", () => {
    expect(manifest.slug).toBe("opentelemetry-exporter");
  });

  test("attribution.trailblazer is omitted (platform-assigned)", () => {
    expect(manifest.attribution?.trailblazer).toBeUndefined();
  });

  test("permissions are exactly one authenticated_send for otel-exporter (push exporter, no data reads)", () => {
    expect(manifest.permissions).toEqual([{ domain: "egress", action: "authenticated_send", qualifier: ["otel-exporter"] }]);
  });

  test("declares no hooks and no webhookIngress", () => {
    expect(manifest.hooks).toBeUndefined();
    expect((manifest as { webhookIngress?: unknown }).webhookIngress).toBeUndefined();
  });

  test("declares the one operator-endpoint role with its shapes, and no PENDING note", () => {
    expect((manifest.requires ?? []).map((r) => r.role)).toEqual(["otel-exporter"]);
    const text = readFileSync(join(import.meta.dir, "..", "manifest.ts"), "utf8");
    expect(text).not.toContain("PENDING platform support");
  });
});

describe("install (retired)", () => {
  test("refuses with OTEL_CREDENTIAL_BROKER_UNAVAILABLE whatever it is given", async () => {
    const args: unknown[][] = [
      [],
      [{ config: { OTEL_EXPORTER_ENDPOINT: "https://otel.example.com", OTEL_AUTH_HEADER: "Bearer x" } }],
      [{}, {}],
    ];
    for (const a of args) {
      let err: unknown;
      try {
        await install(...a);
      } catch (e) {
        err = e;
      }
      expect((err as { code?: string }).code).toBe(OtelErrorCode.CREDENTIAL_BROKER_UNAVAILABLE);
      expect((err as Error).message).toBe(RETIRED_MESSAGE);
    }
  });

  test("uninstall is a harmless no-op", () => {
    expect(uninstall()).toBeUndefined();
  });

  test("main.ts re-exports the outbound seam", () => {
    for (const k of ["exportSpans", "exportMetrics", "refusingSender", "OTEL_EXPORTER_ROLE"]) {
      expect((main as Record<string, unknown>)[k]).toBeDefined();
    }
  });
});

describe("no vendor-credential custody in src", () => {
  const srcDir = join(import.meta.dir, "..", "src");
  const files = readdirSync(srcDir).filter((f) => f.endsWith(".ts"));

  test("src has files to check", () => {
    expect(files).toContain("outbound.ts");
  });

  test("no src file mentions kibo, client_secret, refresh_token, Authorization or process.env", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(srcDir, f), "utf8");
      // route-sender.ts sends the plugin token to the platform's own route as `authorization`; nothing else may name it.
      const needles = f === "route-sender.ts" ? [/kibo/i, /client_secret/i, /refresh_token/i, /process\.env/] : [/kibo/i, /client_secret/i, /refresh_token/i, /authorization/i, /process\.env/];
      for (const needle of needles) {
        if (needle.test(text)) offenders.push(`${f}: ${needle}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("no src file imports the extension client, builds a url from a host, or calls fetch", () => {
    for (const f of files) {
      const text = readFileSync(join(srcDir, f), "utf8");
      if (f !== "background.ts") expect(text).not.toContain("@k9o/extension-runtime");
      expect(/\bfetch\s*\(/.test(text)).toBe(false);
      expect(/https?:\/\/(?!127\.0\.0\.1:0)/.test(text)).toBe(false);
    }
  });
});
