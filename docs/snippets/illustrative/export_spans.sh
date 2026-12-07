# Illustrative: shows the shape of the call. Replace the placeholders for your project.

curl -X POST "$K9O_BASE_URL/@$K9O_PROJECT/functions/opentelemetry-exporter_export_spans/invoke" \
  -H "Authorization: Bearer $K9O_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
  "payload": {
    "spans": [
      {
        "traceId": "<trace-id>",
        "spanId": "<span-id>",
        "name": "<span-name>",
        "startTimeUnixNano": "<start-time-nanos>",
        "endTimeUnixNano": "<end-time-nanos>",
        "attributes": {
          "http.route": "/orders",
          "retry.count": 0,
          "cached": false
        }
      }
    ]
  }
}'
