import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({});
export const ddb = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});

export const TABLE_NAME = process.env.TABLE_NAME ?? "NimbusArena";

export const pk = (gameId: string) => `GAME#${gameId}`;
export const SK_META = "META";
export const skQuestion = (qId: string) => `Q#${qId}`;
export const skPlayer = (playerId: string) => `P#${playerId}`;
export const skAnswer = (playerId: string, qId: string) => `A#${playerId}#${qId}`;
export const skName = (normalizedName: string) => `N#${normalizedName}`;

export const ttl24h = () => Math.floor(Date.now() / 1000) + 24 * 3600;
