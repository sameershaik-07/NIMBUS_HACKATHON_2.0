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
  if (game.currentQuestionIndex !== index || game.status !== "ACTIVE") return { locked: false };
  const fakeEvent = {
    pathParameters: { id: gameId },
    body: JSON.stringify({ index }),
    requestContext: {},
    headers: {},
  } as unknown as Parameters<typeof lockHandler>[0];
  const res = (await lockHandler(fakeEvent, {} as never, (() => undefined) as never)) as unknown as {
    body?: string;
  };
  try {
    const parsed = JSON.parse(res?.body ?? "{}") as { locked?: boolean };
    return { locked: !!parsed.locked };
  } catch {
    return { locked: false };
  }
};
