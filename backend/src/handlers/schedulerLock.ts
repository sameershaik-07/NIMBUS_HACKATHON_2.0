/** Scheduler entry: EventBridge Scheduler invokes this Lambda at each question deadline. */
import type { Handler } from "aws-lambda";
import { getGame } from "../lib/store.js";
import { handler as lockHandler } from "./lock.js";

interface SchedulerPayload {
  gameId: string;
  index: number;
}

export const handler: Handler<SchedulerPayload, { locked: boolean }> = async (payload) => {
  const { gameId, index } = payload;
  const game = await getGame(gameId);
  if (!game) return { locked: false };
  // Safety: if the scheduler misfires for an old question, ignore.
  if (game.currentQuestionIndex !== index) return { locked: false };
  const committed = game.status === "QUESTION_RESULTS";
  if (game.status !== "ACTIVE" && !committed) return { locked: false };
  const fakeEvent = {
    pathParameters: { id: gameId },
    body: JSON.stringify({ index }),
    // A retry that finds the lock already committed means the original
    // invocation may have died after the state change and before publishing.
    // Present the owner identity so lock.ts takes its owner-only replay path
    // (fresh seq). This Lambda is reachable only from Scheduler/IAM.
    requestContext: committed ? { authorizer: { jwt: { claims: { sub: game.adminSub } } } } : {},
    headers: {},
  } as unknown as Parameters<typeof lockHandler>[0];
  const res = (await lockHandler(fakeEvent, {} as never, (() => undefined) as never)) as unknown as {
    statusCode?: number;
    body?: string;
  };
  // A 5xx means the lock did not commit (e.g. the answer-key read was
  // throttled). A 409 "still active" means the schedule fired a fraction early;
  // both must throw so EventBridge Scheduler applies its retry/DLQ policy
  // instead of deleting the one-shot fallback on a successful invocation.
  let parsed: { locked?: boolean; error?: string } = {};
  try {
    parsed = JSON.parse(res?.body ?? "{}") as { locked?: boolean; error?: string };
  } catch {
    /* handled below */
  }
  if ((typeof res?.statusCode === "number" && res.statusCode >= 500) || res?.statusCode === 409) {
    throw new Error(`lock handler failed with status ${res.statusCode}: ${parsed.error ?? "unknown"}`);
  }
  return { locked: !!parsed.locked };
};
