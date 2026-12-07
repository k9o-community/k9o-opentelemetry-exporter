// Illustrative: shows the shape of the call. Replace the placeholders for your project.

import { createClient } from "@k9o/core";

const k9o = createClient({
  baseUrl: "<gateway-url>",
  apiKey: process.env.K9O_API_KEY,
  orgSlug: "<org-slug>",
  projectSlug: "<project-slug>",
});

const result = await k9o.extensions.get("opentelemetry-exporter").functions.exportMetrics({
  metrics: [
    {
      name: "<metric-name>",
      unit: "1",
      sum: {
        isMonotonic: true,
        dataPoints: [{ asDouble: 42, timeUnixNano: "<time-nanos>", attributes: { queue: "orders" } }],
      },
    },
  ],
});
console.log(result);
