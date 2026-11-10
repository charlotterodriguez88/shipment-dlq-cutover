import { infrai } from "./infrai_queue.js";
import {
  applyShipmentEvent,
  decideQueueOutcome,
  shipmentEventSchema
} from "./shipment_event.js";

export async function runBatch(): Promise<{ completed: number; retried: number }> {
  const batch = await infrai.queue.consume(10, 45);
  let completed = 0;
  let retried = 0;

  for (const message of batch.items ?? []) {
    try {
      const event = shipmentEventSchema.parse(message.payload);
      await applyShipmentEvent(event);
      await infrai.queue.ack(message.message_id);
      completed += 1;
    } catch (error) {
      const outcome = decideQueueOutcome(error);
      if (outcome === "ack") {
        await infrai.queue.ack(message.message_id);
        completed += 1;
        console.warn(`parked shipment decision for ${message.message_id}: ${String(error)}`);
      } else {
        await infrai.queue.nack(message.message_id);
        retried += 1;
        console.warn(`scheduled retry for ${message.message_id}: ${String(error)}`);
      }
    }
  }
  return { completed, retried };
}

runBatch()
  .then((result) => console.log(JSON.stringify(result)))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
