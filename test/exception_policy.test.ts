import assert from "node:assert/strict";
import test from "node:test";
import {
  PermanentShipmentError,
  RetryableShipmentError,
  decideQueueOutcome,
  shipmentEventSchema
} from "../src/shipment_event.js";

test("retries a temporary carrier exception but completes a permanent address decision", () => {
  assert.equal(decideQueueOutcome(new RetryableShipmentError("carrier busy")), "retry");
  assert.equal(decideQueueOutcome(new PermanentShipmentError("bad address")), "ack");
});

test("rejects delivered events without a proof-of-delivery file", () => {
  const result = shipmentEventSchema.safeParse({
    eventId: "0f4871ec-97a8-45b1-a74f-260f36a9d55a",
    shipmentId: "SHP-1042",
    kind: "delivered",
    occurredAt: "2026-09-27T08:30:00.000Z"
  });
  assert.equal(result.success, false);
});
