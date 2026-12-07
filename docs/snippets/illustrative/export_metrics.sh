# Illustrative: shows the shape of the call. Replace the placeholders for your project.

curl -X POST "$K9O_BASE_URL/@$K9O_PROJECT/functions/opentelemetry-exporter_export_metrics/invoke" \
  -H "Authorization: Bearer $K9O_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
  "payload": {
    "metrics": [
      {
        "name": "<metric-name>",
        "unit": "1",
        "sum": {
          "isMonotonic": true,
          "dataPoints": [
            {
              "asDouble": 42,
              "timeUnixNano": "<time-nanos>",
              "attributes": {
                "queue": "orders"
              }
            }
          ]
        }
      }
    ]
  }
}'
