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
