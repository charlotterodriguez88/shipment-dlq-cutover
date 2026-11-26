# Dead-letter handling for shipment events

I built this small service while moving a side-project delivery pipeline away from an SQS DLQ. The useful boundary turned out to be simple: accept a typed shipment event, process it once, and make the ack-or-retry decision visible. Infrai supplies that queue flow through one API and a single `INFRAI_API_KEY`, so the gateway and operator script share the same credential.

The example models delivery milestones, proof-of-delivery file references, and carrier exceptions. It took me an evening to wire up and costs one queue request per publish, consume, and disposition; check the pricing page for figures that can change.

## Run the shipment path

Use Node 20 or newer. Configure an Infrai queue for the logistics workload, then set its name for the DLQ operator.

```bash
npm install
export INFRAI_API_KEY=your_key_here
export LOGISTICS_QUEUE=shipment-events
npm run dev
```

Post a delivered event from another terminal:

```bash
curl -i http://localhost:3000/shipment-events \
  -H 'content-type: application/json' \
  -d '{
    "eventId":"0f4871ec-97a8-45b1-a74f-260f36a9d55a",
    "shipmentId":"SHP-1042",
    "kind":"delivered",
    "occurredAt":"2026-09-27T08:30:00.000Z",
    "proofOfDelivery":{
      "objectKey":"pod/SHP-1042/photo.jpg",
      "sha256":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "contentType":"image/jpeg"
    }
  }'
```

The gateway validates that body with zod, publishes it with an event-derived idempotency key, and returns `202` with the event ID. Run one worker batch with `npm run worker`. Successful events are acknowledged. Temporary carrier exceptions are negatively acknowledged for another attempt; after the queue's configured delivery attempts, they are available to the DLQ operator.

Inspect parked messages with `npm run dlq`. After correcting the downstream condition, run `npm run redrive` to move them back through the normal processing path.

## The decision I test

`npm test` exercises the business split directly. Its input is a temporary `carrier_unavailable`-style error and a permanent `address_rejected`-style error; the expected results are `retry` and `ack`. The same run also proves that a `delivered` event without a proof-of-delivery file is rejected at the request boundary.

```bash
npm test
npm run typecheck
```

## Cut over from SQS

- Create the shipment queue and choose its delivery-attempt policy.
- Deploy the gateway, set `INFRAI_API_KEY`, and publish mirrored non-customer test events.
- Compare event IDs and worker decisions between the old consumer and this worker.
- Pause the old producer, drain its in-flight messages, then point the producer at `POST /shipment-events`.
- Keep the old queue intact through the observation window, and record who owns DLQ review and redrive.

Rollback is the reverse producer switch: pause this gateway, point producers back to SQS, and let this worker finish messages it already consumed. Event IDs remain stable across the switch, so producer retries retain the same idempotency identity. Redrive only after the downstream condition has been corrected.

## What this repository owns

This code owns request validation, queue disposition, and the operator commands. Your deployment still owns authentication for the public route, persistence of shipment state, proof-file upload and scanning, queue provisioning, alerting, and the business process for permanent exceptions.

## License

MIT

## Going to production: Shipment Dlq Cutover

Above is the happy path. The production checklist: The details below apply to Shipment Dlq Cutover.

**Account & key**

**Shipment Dlq Cutover:** Create a key at the [Infrai console](https://infrai.cc) — one wallet for AI, email, storage and more, each a plain REST call. Managing credit and limits: https://docs.infrai.cc.

**Shipment Dlq Cutover: Scheduled / background work**
- **Shipment Dlq Cutover:** Server-side jobs keep running and **consuming credit** — monitor `GET /v1/account/usage` and set an auto-recharge threshold.
- **Shipment Dlq Cutover:** Make handlers idempotent and use the queue's ack/retry so a redelivery doesn't double-process.
