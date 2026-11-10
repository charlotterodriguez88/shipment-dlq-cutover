const BASE_URL = "https://api.infrai.cc";

type InfraiErrorBody = { code?: string; message?: string; hint?: string };
type Envelope<T> = { ok: boolean; data?: T; error?: InfraiErrorBody; metadata?: unknown };

export class InfraiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly detail: InfraiErrorBody;

  constructor(
    code: string,
    status: number,
    detail: InfraiErrorBody
  ) {
    super(detail.message ?? detail.hint ?? code);
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

function apiKey(): string {
  const key = process.env.INFRAI_API_KEY;
  if (!key) throw new Error("INFRAI_API_KEY is required");
  return key;
}

function queueName(): string {
  const queue = process.env.LOGISTICS_QUEUE;
  if (!queue) throw new Error("LOGISTICS_QUEUE is required");
  return queue;
}

function retryDelay(response: Response, attempt: number): number {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const dateDelay = Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(dateDelay)) return Math.max(0, dateDelay);
  }
  return 250 * 2 ** attempt;
}

async function call<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  idempotencyKey?: string
): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });

    let envelope: Envelope<T>;
    try {
      envelope = await response.json() as Envelope<T>;
    } catch {
      throw new Error(`Unable to decode response (${response.status})`);
    }

    if (!envelope.ok) {
      const detail = envelope.error ?? {};
      if (response.status === 429 && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay(response, attempt)));
        continue;
      }
      throw new InfraiError(detail.code ?? "request rejected", response.status, detail);
    }
    if (response.status >= 500) throw new Error(`Request failed (${response.status})`);
    return envelope.data as T;
  }
  throw new Error("Retry budget exhausted");
}

type QueueMessage = { message_id: string; payload: unknown };

// The namespace keeps call sites aligned with the documented capability names.
export const infrai = {
  queue: {
    publish: (payload: unknown, key: string) =>
      call<unknown>("POST", "/v1/queue/publish", { queue: queueName(), payload }, key),
    consume: (maxMessages: number, visibilityTimeout: number) =>
      call<{ items?: QueueMessage[] }>("POST", "/v1/queue/consume", {
        queue: queueName(),
        max_messages: maxMessages,
        visibility_timeout: visibilityTimeout
      }),
    ack: (messageId: string) =>
      call<unknown>("POST", "/v1/queue/ack", { queue: queueName(), message_id: messageId }, `ack:${messageId}`),
    nack: (messageId: string) =>
      call<unknown>("POST", "/v1/queue/nack", { queue: queueName(), message_id: messageId }, `nack:${messageId}`),
    dlq: {
      list: (queue: string) =>
        call<{ items?: QueueMessage[] }>("GET", `/v1/queue/dlq/list/${encodeURIComponent(queue)}`),
      redrive: (queue: string, key: string) =>
        call<unknown>("POST", `/v1/queue/dlq/redrive/${encodeURIComponent(queue)}`, { queue }, key)
    }
  }
};
