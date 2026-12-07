/**
 * The packaged sandbox function for opentelemetry-exporter: one invoke server serving `export_spans`, `export_metrics` and
 * `export_logs`. `bun run build:function` bundles it to dist/function/background.js.
 *
 * The plugin token rides each frame, so each call builds its own route sender. The collector's origin and the optional auth
 * header are the operator's binding of the `otel-exporter` role; this code holds neither and sends path-only requests.
 */
import { createExtensionClient, dispatchContextFromFrame, startInvokeServer } from "@k9o/extension-runtime";
import { handleExportLogs, handleExportMetrics, handleExportSpans } from "./handlers.ts";
import { createRouteSender } from "./route-sender.ts";

const EXTENSION_SLUG = "opentelemetry-exporter";

async function senderFor(context: unknown) {
  const ctx = dispatchContextFromFrame(context as never).client;
  const { baseUrl, projectSlug, pluginToken } = ctx;
  if (baseUrl === undefined || projectSlug === undefined || pluginToken === undefined) {
    throw new Error("dispatch context incomplete: the frame carries no baseUrl, projectSlug or pluginToken");
  }
  return createRouteSender({ baseUrl, projectSlug, extensionSlug: ctx.extensionSlug ?? EXTENSION_SLUG, pluginToken });
}

const registry = createExtensionClient({
  context: { pluginToken: "boot-inert", baseUrl: "http://127.0.0.1:0", projectId: "boot", projectSlug: "boot" },
});

registry.functions.handle("export_spans", async (req) => handleExportSpans(req.payload, await senderFor(req.context)));
registry.functions.handle("export_metrics", async (req) => handleExportMetrics(req.payload, await senderFor(req.context)));
registry.functions.handle("export_logs", async (req) => handleExportLogs(req.payload, await senderFor(req.context)));

startInvokeServer(registry.functions, { bff: registry.bff, hooks: registry.hooks });
