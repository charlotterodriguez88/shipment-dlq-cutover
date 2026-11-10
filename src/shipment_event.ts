import { z } from "zod";

export const shipmentEventSchema = z.object({
  eventId: z.string().uuid(),
  shipmentId: z.string().min(1),
  kind: z.enum(["out_for_delivery", "delivered", "delivery_exception"]),
  occurredAt: z.string().datetime(),
  proofOfDelivery: z.object({
    objectKey: z.string().min(1),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    contentType: z.enum(["image/jpeg", "image/png", "application/pdf"])
  }).optional(),
  exception: z.object({
    code: z.enum(["carrier_unavailable", "address_rejected", "damaged_parcel"]),
    note: z.string().max(500)
  }).optional()
}).superRefine((event, context) => {
  if (event.kind === "delivered" && !event.proofOfDelivery) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "delivered events require proof of delivery" });
  }
  if (event.kind === "delivery_exception" && !event.exception) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "delivery exceptions require exception details" });
  }
});

export type ShipmentEvent = z.infer<typeof shipmentEventSchema>;

export class PermanentShipmentError extends Error {}
export class RetryableShipmentError extends Error {}

export type QueueDecision = "ack" | "retry";

export function decideQueueOutcome(error: unknown): QueueDecision {
  return error instanceof PermanentShipmentError ? "ack" : "retry";
}

export async function applyShipmentEvent(event: ShipmentEvent): Promise<void> {
  if (event.kind !== "delivery_exception") return;
  if (event.exception?.code === "address_rejected") {
    throw new PermanentShipmentError("address must be corrected before another delivery attempt");
  }
  if (event.exception?.code === "carrier_unavailable") {
    throw new RetryableShipmentError("carrier can accept this event on a later attempt");
  }
}
