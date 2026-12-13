import { SchedulerClient, CreateScheduleCommand } from "@aws-sdk/client-scheduler";

const scheduler = new SchedulerClient({});
const ROLE_ARN = process.env.SCHEDULER_ROLE_ARN ?? "";
const LOCK_FN_ARN = process.env.LOCK_FN_ARN ?? "";
const DLQ_ARN = process.env.SCHEDULER_DLQ_ARN ?? "";

export function scheduleName(gameId: string, index: number): string {
  return `nimbus-lock-${gameId}-${index}`.slice(0, 64);
}

/** One-shot schedule that calls the lock Lambda at the question deadline. Idempotent via lock's condition. */
export async function scheduleLock(gameId: string, index: number, atMs: number): Promise<void> {
  if (!ROLE_ARN || !LOCK_FN_ARN) {
    console.log(`[scheduler:skip] ${gameId}#${index} at ${new Date(atMs).toISOString()}`);
    return;
  }
  // `at()` has second precision. Round UP so the fallback never fires before
  // questionDeadlineAt and gets a 409 "Question is still active" then deletes
  // itself (ActionAfterCompletion: DELETE), stranding the room in ACTIVE.
  const at = new Date(Math.ceil(atMs / 1000) * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const expr = `at(${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}T${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())})`;
  await scheduler
    .send(
      new CreateScheduleCommand({
        Name: scheduleName(gameId, index),
        ScheduleExpression: expr,
        ActionAfterCompletion: "DELETE",
        FlexibleTimeWindow: { Mode: "OFF" },
        Target: {
          Arn: LOCK_FN_ARN,
          RoleArn: ROLE_ARN,
          Input: JSON.stringify({ gameId, index }),
          RetryPolicy: {
            MaximumEventAgeInSeconds: 3600,
            MaximumRetryAttempts: 5,
          },
          ...(DLQ_ARN ? { DeadLetterConfig: { Arn: DLQ_ARN } } : {}),
        },
      }),
    )
    .catch((e: unknown) => {
      // A repeated Start/Next click legitimately hits the same schedule name.
      if ((e as { name?: string })?.name === "ConflictException") return;
      console.error("scheduleLock failed", e, { gameId, index });
    });
}
