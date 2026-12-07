# AWS Access for the Coding Agent — Setup Guide

How to give this agent AWS access so it can do **all the AWS work** (deploy the SAM stack,
create the admin user, smoke-test, read logs). Read fully before creating anything.

## How the agent will use your credentials

1. You paste three values into this chat: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and
   (optionally) `AWS_SESSION_TOKEN` + region (default `ap-south-1`).
2. The agent exports them **as environment variables in its shell only** — they are never written
   into any repo file (`.env` files here contain placeholders, never real keys).
3. With those env vars, the standard AWS tools pick them up automatically:
   `aws …`, `sam build`, `sam deploy`, Cognito user creation, CloudWatch log reads.
4. Work the agent will then do, in order:
   `sam validate --lint` → `sam build` → `sam deploy` → create admin user via
   `aws cognito-idp admin-create-user` → deploy smoke test (create room → join → start →
   submit → lock) → paste all stack Outputs back to you.
5. When the buildathon window ends (or any time), **delete the access key** (step 5 below)
   to revoke the agent instantly.

## What to create (recommended: dedicated IAM user, ~5 minutes)

> You offered full access. The safest way to grant that is a **dedicated IAM user with
> `AdministratorAccess`** — full power, but separate from your root account, and deletable
> in one click. Never share your **root** email/password or root access keys.

### Step 1 — Create the user
1. Sign in to the AWS Console (your normal admin/root login).
2. Go to **IAM → Users → Create user**.
3. Username: `nimbus-deployer` (or any name). Do **not** enable console sign-in (no password needed).
4. On permissions: **Attach policies directly** → check **`AdministratorAccess`** → Create user.

### Step 2 — Create the access key
1. Open the new user → **Security credentials** tab → **Access keys → Create access key**.
2. Use case: **"Command Line Interface (CLI)"** → confirm → **Create**.
3. Copy the two values shown (**Access key ID** starts with `AKIA…`; **Secret access key** is long).
   This is the only time the secret is visible — copy it now.

### Step 3 — Hand them to the agent
Paste into this chat, exactly like this:

```
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=...
AWS_REGION=ap-south-1
```

### Step 4 — What the agent needs installed (it will handle this)
- **AWS CLI v2** + **SAM CLI** + **Node.js 22** (none are on this machine yet; the agent installs
  them to its workspace or falls back to GitHub Actions, which already has everything).
- First command after receiving keys: `aws sts get-caller-identity` (proves the keys work
  without changing anything), then `sam validate --lint` on `backend/template.yaml`.

### Step 5 — Revoke when done (important)
IAM → Users → `nimbus-deployer` → Security credentials → **Deactivate/Delete** the access key,
or delete the whole user. Also rotate the AppSync API key if the event is over
(keys expire ≤365 days; set a calendar reminder).

## Cheaper alternative (if you prefer less than full admin)
Attach this scoped-down managed set instead of `AdministratorAccess`:
`AWSCloudFormationFullAccess` + `IAMFullAccess` + `AmazonAPIGatewayAdministrator` +
`AWSLambda_FullAccess` + `AmazonDynamoDBFullAccess` + `AmazonAppSyncAdministrator` +
`AmazonCognitoPowerUser` + `AmazonS3FullAccess` + `CloudFrontFullAccess` +
`AmazonEventBridgeSchedulerFullAccess` + `AWSBudgetsReadOnlyAccess` + `CloudWatchLogsFullAccess`.
SAM deploys need the CloudFormation + IAM rights, so don't trim those two.

## Costs while the agent works
Deploying and smoke-testing stays inside free-tier/credits for this workload (see `docs/SRS.md` §12).
The stack itself costs ~$0 at idle. The agent will confirm `aws sts get-caller-identity` and the
target region with you **before** running `sam deploy`.
