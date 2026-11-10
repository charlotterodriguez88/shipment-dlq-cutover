import { infrai } from "./infrai_queue.js";

const queue = process.env.LOGISTICS_QUEUE;
if (!queue) throw new Error("LOGISTICS_QUEUE is required");

const command = process.argv[2] ?? "list";
if (command === "list") {
  const result = await infrai.queue.dlq.list(queue);
  console.log(JSON.stringify(result.items ?? [], null, 2));
} else if (command === "redrive") {
  await infrai.queue.dlq.redrive(queue, `shipment-redrive:${queue}`);
  console.log(`redrive requested for ${queue}`);
} else {
  throw new Error("command must be list or redrive");
}
