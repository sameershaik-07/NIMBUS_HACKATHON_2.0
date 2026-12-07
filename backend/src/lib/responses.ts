import type { APIGatewayProxyResultV2 } from "aws-lambda";

export function json(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
    },
    body: JSON.stringify(body),
  };
}

export const ok = (body: unknown) => json(200, body);
export const created = (body: unknown) => json(201, body);
export const bad = (message: string, extra?: unknown) =>
  json(400, { error: message, ...(extra ? { extra } : {}) });
export const unauthorized = (message = "Unauthorized") => json(401, { error: message });
export const forbidden = (message = "Forbidden") => json(403, { error: message });
export const notFound = (message = "Not found") => json(404, { error: message });
export const conflict = (message: string) => json(409, { error: message });
export const serverError = (message = "Internal error") => json(500, { error: message });
