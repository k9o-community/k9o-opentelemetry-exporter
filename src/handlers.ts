/**
 * Function handlers for the sandbox functions: each maps one function payload to the matching outbound operation in
 * outbound.ts and hands it the sender. Kept apart from background.ts so tests can call them without starting the invoke server.
 */
import { exportLogs, exportMetrics, exportSpans, type AuthenticatedSender, type ExportResult, type OtelLogRecord, type OtelMetric, type OtelSpan } from "./outbound.ts";
import { ExtensionError, OtelErrorCode } from "./error.ts";

function list<T>(payload: unknown, key: string): T[] {
  const v = (payload as Record<string, unknown> | null | undefined)?.[key];
  if (!Array.isArray(v)) throw new ExtensionError(OtelErrorCode.VALIDATION_ERROR, `Payload field "${key}" must be an array.`);
  return v as T[];
}

export async function handleExportSpans(payload: unknown, sender: AuthenticatedSender): Promise<ExportResult> {
  return exportSpans(list<OtelSpan>(payload, "spans"), sender);
}

export async function handleExportMetrics(payload: unknown, sender: AuthenticatedSender): Promise<ExportResult> {
  return exportMetrics(list<OtelMetric>(payload, "metrics"), sender);
}

export async function handleExportLogs(payload: unknown, sender: AuthenticatedSender): Promise<ExportResult> {
  return exportLogs(list<OtelLogRecord>(payload, "logs"), sender);
}
