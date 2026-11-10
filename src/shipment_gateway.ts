import { createServer, type ServerResponse } from "node:http";
import { ZodError } from "zod";
import { InfraiError, infrai } from "./infrai_queue.js";
import { shipmentEventSchema } from "./shipment_event.js";

const port = Number(process.env.PORT ?? 3000);

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/shipment-events") {
    send(response, 404, { error: "route not found" });
    return;
  }

  try {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const event = shipmentEventSchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    await infrai.queue.publish(event, `shipment-event:${event.eventId}`);
    send(response, 202, { accepted: true, eventId: event.eventId });
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) {
      send(response, 400, { error: "invalid shipment event" });
      return;
    }
    if (error instanceof InfraiError && error.status < 500) {
      send(response, error.status, { error: error.code, message: error.message });
      return;
    }
    send(response, 503, { error: "shipment event was not accepted" });
  }
}).listen(port, () => {
  console.log(`shipment gateway listening on http://localhost:${port}`);
});
