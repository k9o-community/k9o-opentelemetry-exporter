# Illustrative: shows the shape of the call. Replace the placeholders for your project.

curl -X POST "$K9O_BASE_URL/@$K9O_PROJECT/functions/opentelemetry-exporter_export_logs/invoke" \
  -H "Authorization: Bearer $K9O_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
  "payload": {
    "logs": [
      {
        "timeUnixNano": "<time-nanos>",
        "severityNumber": 9,
        "severityText": "INFO",
        "body": "<log-message>",
        "attributes": {
          "component": "billing"
        },
        "traceId": "<trace-id>",
        "spanId": "<span-id>"
      }
    ]
  }
}'
