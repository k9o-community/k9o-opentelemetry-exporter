// Illustrative: shows the shape of the call. Replace the placeholders for your project.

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
      attributes: { "http.route": "/orders", "retry.count": 0, cached: false },
    },
  ],
});
console.log(result);
