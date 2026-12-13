/**
 * Allocate a broadcast sequence with an atomic `ADD #seq :one` + ALL_NEW.
 *
 * `TransactWriteItems` cannot return updated attributes, so join/submit used
 * to read META after commit and publish with that value — two concurrent
 * events could share a seq and a client would drop one. One allocation per
 * state change (shared by the play + admin publishes of that change) makes
 * every broadcast monotonically distinct.
 */
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE_NAME, pk, SK_META } from "./dynamo.js";

export async function allocateSeq(gameId: string): Promise<number | null> {
  const res = await ddb.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: { PK: pk(gameId), SK: SK_META },
      UpdateExpression: "ADD #seq :one",
      ConditionExpression: "attribute_exists(PK) AND #ttl > :ttl",
      ExpressionAttributeNames: { "#seq": "seq", "#ttl": "ttl" },
      ExpressionAttributeValues: { ":one": 1, ":ttl": Math.floor(Date.now() / 1000) },
      ReturnValues: "ALL_NEW",
    }),
  );
  return (res.Attributes as { seq?: number } | undefined)?.seq ?? null;
}
