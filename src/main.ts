/**
 * k9o-opentelemetry-exporter: install is not handled here.
 *
 * No extension holds a vendor credential, at install, at rest or at use. The
 * OTLP endpoint is a destination the platform binds, and the operator's
 * auth header value is a secret the platform attaches inside its
 * boundary; that authenticated-send verb is not extension-callable yet. Until
 * it is, install refuses rather than store the endpoint or the header, and the
 * export operations in outbound.ts refuse for the same reason.
 */

import { ExtensionError, OtelErrorCode } from "./error.ts";

/** Why every credential-handling entry point refuses. */
export const RETIRED_MESSAGE =
  "OpenTelemetry exporter install is retired until the platform's credential service is available. An extension may not hold an operator-supplied auth header value, and the OTLP endpoint is a destination the platform binds, so the platform attaches both, which it does not offer to extensions yet (ruling 2026-10-10).";

// Outbound operations (behind the authenticated-send seam; refuse by default).
export {
  exportSpans,
  exportMetrics,
  exportLogs,
  withRetry,
  buildTracesPayload,
  buildMetricsPayload,
  buildLogsPayload,
  refusingSender,
  OTEL_EXPORTER_ROLE,
  type OtelSpan,
  type OtelMetric,
  type OtelLogRecord,
  type RetryOptions,
  type ExportResult,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
} from "./outbound.ts";

/** Retired: refuses. See RETIRED_MESSAGE. */
export async function install(..._args: unknown[]): Promise<never> {
  throw new ExtensionError(OtelErrorCode.CREDENTIAL_BROKER_UNAVAILABLE, RETIRED_MESSAGE);
}

/** Retired: nothing is held, so there is nothing to clear. */
export function uninstall(): void {}
