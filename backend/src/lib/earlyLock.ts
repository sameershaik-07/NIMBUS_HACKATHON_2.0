import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";

const lambda = new LambdaClient({});
const TARGET_ARN = process.env.SCHEDULER_LOCK_FN_ARN ?? "";

/** Queue the all-answered lock outside the submit response path. The deadline schedule remains the fallback. */
export async function requestEarlyLock(gameId: string, index: number): Promise<void> {
  if (!TARGET_ARN) {
    console.error("early lock invoke skipped: target is not configured", { gameId, index });
    return;
  }

  const result = await lambda.send(
    new InvokeCommand({
      FunctionName: TARGET_ARN,
      InvocationType: "Event",
      Payload: Buffer.from(JSON.stringify({ gameId, index })),
    }),
  );
  if (result.StatusCode !== 202) {
    throw new Error(`Early lock invocation was not accepted (status ${result.StatusCode ?? "unknown"})`);
  }
}
