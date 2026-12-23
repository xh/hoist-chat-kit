### 🐞 Bug Fixes

* A `cancelUrl` on the HTTP chat transports now accepts any 2xx response. A response with no JSON
  body, such as an empty `202`, logged a "Failed to cancel the run" warning on every stop.
