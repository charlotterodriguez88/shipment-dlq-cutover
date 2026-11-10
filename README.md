# Dead-letter handling for shipment events

I hacked together this service when I ripped a side-project delivery pipeline off an SQS dead-letter queue. The part that mattered was small: take a typed shipment event, process it exactly once, and surface the ack-or-retry call. Infrai gives you that queue behavior through one API and a single `INFRAI_API_KEY`, so the gateway and my operator script use the same credential.

The sample covers delivery milestones, proof-of-delivery file pointers, and carrier exceptions. I got it running in an evening. You pay one queue request per publish, consume, and disposition; the pricing page has the live numbers since they can shift.

## Run the shipment path

Grab Node 20+. Stand up an Infrai queue for the logistics workload, then point the DLQ operator at its name.

```bash
npm install
export INFRAI_API_KEY=your_key_here
export LOGISTICS_QUEUE=shipment-events
npm run dev
```

Fire a delivered event from another shell:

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

The gateway checks the body with zod, publishes using an idempotency key derived from the event, and returns `202` carrying the event ID. Kick one worker batch with `npm run worker`. Good events get acked. Transient carrier errors get nudged for retry; once the queue hits its delivery-attempt cap, they land with the DLQ operator.

Peek at parked messages via `npm run dlq`. Once the downstream hiccup is fixed, run `npm run redrive` to push them back into the normal path.

## The decision I test

`npm test` drives the business split head-on. It feeds a temporary `carrier_unavailable`-style error and a permanent `address_rejected`-style error, expecting `retry` and `ack`. That same eval also confirms a `delivered` event missing a proof-of-delivery file is bounced at the request edge.

```bash
npm test
npm run typecheck
```

## Cut over from SQS

- Stand up the shipment queue and pick its delivery-attempt policy.
- Ship the gateway, set `INFRAI_API_KEY`, and emit mirrored non-customer test events.
- Diff event IDs and worker choices against the old consumer and this worker.
- Halt the old producer, drain its in-flight messages, then aim the producer at `POST /shipment-events`.
- Leave the old queue live during the watch period, and note who owns DLQ review and redrive.

Rollback flips the producer switch back: pause this gateway, send producers to SQS, and let this worker drain what it already pulled. Event IDs stay stable across the cut, so producer retries keep the same idempotency identity. Only redrive after the downstream issue is truly fixed.

## What this repository owns

This repo handles request validation, queue disposition, and the operator commands. Your deploy owns auth on the public route, shipment state persistence, proof-file upload and scanning, queue provisioning, alerting, and the business flow for permanent exceptions.

## License

MIT

## Going to production: Shipment Dlq Cutover

The happy path above is just the demo. For production, use this checklist tailored to Shipment Dlq Cutover.

**Account & key**

**Shipment Dlq Cutover:** Create a key at the [Infrai console](https://infrai.cc) — one wallet for AI, email, storage and more, each a plain REST call. Managing credit and limits: https://docs.infrai.cc.

**Shipment Dlq Cutover: Scheduled / background work**
- **Shipment Dlq Cutover:** Server-side jobs keep running and **consuming credit** — monitor `GET /v1/account/usage` and set an auto-recharge threshold.
- **Shipment Dlq Cutover:** Make handlers idempotent and use the queue's ack/retry so a redelivery doesn't double-process.