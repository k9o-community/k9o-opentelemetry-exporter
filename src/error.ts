/**
 * ExtensionError — typed error envelope per broadcast-011 Rule 2 cement.
 *
 * Extension-emitted errors carry a typed `<SLUG_SCREAMING>_*` code via the
 * envelope shape of the K9o error response.
 * Tests using `.rejects.toThrow("<message>")` continue to pass because
 * ExtensionError extends Error and preserves the original message.
 *
 *
 *  - Extension errors use `<SLUG_SCREAMING_CASE>_*` prefix in code field
 *  - Gateway-substrate errors use `K9O_*` prefix (extension correctly doesn't emit those)
 */

export class ExtensionError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message ?? code);
    this.name = "ExtensionError";
  }
}

/**
 * OTEL_* codes emitted by src/. The values VALIDATION_ERROR and INTERNAL_ERROR
 * are the ones the pre-seam code already used.
 */
export const OtelErrorCode = {
  VALIDATION_ERROR: "OTEL_VALIDATION_ERROR",
  INTERNAL_ERROR: "OTEL_INTERNAL_ERROR",
  CREDENTIAL_BROKER_UNAVAILABLE: "OTEL_CREDENTIAL_BROKER_UNAVAILABLE",
} as const;
