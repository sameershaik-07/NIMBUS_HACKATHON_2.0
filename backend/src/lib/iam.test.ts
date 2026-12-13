/**
 * CI gate: every DynamoDB command a handler can reach must have a matching IAM
 * action on that function. The seat-pin feature once added `listPlayers()` to
 * join.ts without granting `dynamodb:Query`, and the failure was swallowed.
 * Access patterns are documented in docs/SRS.md §3.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const backendRoot = fileURLToPath(new URL("../../", import.meta.url));
const template = readFileSync(resolve(backendRoot, "template.yaml"), "utf8");

/** SDK command classes constructed directly in a handler. */
const COMMANDS: Record<string, string> = {
  GetCommand: "dynamodb:GetItem",
  BatchGetCommand: "dynamodb:BatchGetItem",
  QueryCommand: "dynamodb:Query",
  PutCommand: "dynamodb:PutItem",
  UpdateCommand: "dynamodb:UpdateItem",
  TransactWriteCommand: "dynamodb:TransactWriteItems",
};

/** lib helpers that issue a DynamoDB command on the handler's behalf. */
const HELPERS: Record<string, string> = {
  getGame: "dynamodb:GetItem",
  getPlayer: "dynamodb:GetItem",
  authPlayer: "dynamodb:GetItem",
  listPlayers: "dynamodb:Query",
  batchGetItems: "dynamodb:BatchGetItem",
};

function requiredActions(handlerFile: string): Set<string> {
  const source = readFileSync(handlerFile, "utf8");
  const actions = new Set<string>();
  for (const [command, action] of Object.entries(COMMANDS)) {
    if (new RegExp(`new\\s+${command}\\b`).test(source)) actions.add(action);
  }
  for (const [helper, action] of Object.entries(HELPERS)) {
    if (new RegExp(`\\b${helper}\\s*(?:<[^>]*>)?\\s*\\(`).test(source.replace(/^\s*(import|export)\b.*$/gm, ""))) {
      actions.add(action);
    }
  }
  return actions;
}

interface FunctionResource {
  name: string;
  handler: string;
  actions: Set<string>;
}

function functionResources(yaml: string): FunctionResource[] {
  const out: FunctionResource[] = [];
  for (const block of yaml.split(/(?=^  [A-Za-z0-9]+:\s*$)/m)) {
    if (!block.includes("Type: AWS::Serverless::Function")) continue;
    const name = block.match(/^  ([A-Za-z0-9]+):\s*$/m)?.[1];
    const handler = block.match(/^\s+Handler:\s*(\S+)/m)?.[1];
    if (!name || !handler) continue;
    const policy = block.slice(block.indexOf("Policies:"));
    const actions = new Set(
      [...policy.matchAll(/dynamodb:([A-Za-z]+)/g)].map(([, action]) => `dynamodb:${action}`),
    );
    out.push({ name, handler, actions });
  }
  return out;
}

describe("template IAM matches handler access patterns", () => {
  const resources = functionResources(template);

  it("finds every deployed function", () => {
    expect(resources.length).toBeGreaterThanOrEqual(11);
  });

  it("never grants Scan or a GSI", () => {
    expect(template).not.toMatch(/dynamodb:Scan/);
    expect(template).not.toMatch(/GlobalSecondaryIndexes/);
  });

  for (const resource of resources) {
    it(`${resource.name} can run every DynamoDB command its handler uses`, () => {
      const sourcePath = resolve(
        backendRoot,
        resource.handler.replace(/^dist\/backend\//, "").replace(/\.handler$/, ".ts"),
      );
      const missing = [...requiredActions(sourcePath)].filter((a) => !resource.actions.has(a));
      expect(missing, `${resource.name} (${sourcePath}) missing ${missing.join(", ")}`).toEqual([]);
    });
  }
});
