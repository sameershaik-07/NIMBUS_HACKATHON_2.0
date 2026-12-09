# Safe AWS access for local inspection and deployment

Do not paste AWS access keys, session tokens, passwords, or admin JWTs into chat, source files, command arguments, screenshots, or logs. Long-lived IAM user keys should not be the normal way to grant an agent access.

## Preferred access

1. Use AWS IAM Identity Center / `aws configure sso` or a named local AWS profile with short-lived credentials.
2. For inspection, use a read-only role limited to the NIMBUS stack's services and region (`ap-south-1`).
3. For deployment, the account owner should use a short-lived deployment role limited to the stack resources and `iam:PassRole` target. Avoid attaching `AdministratorAccess` to an agent identity.
4. Confirm the active identity and account with `aws sts get-caller-identity`; never print credential environment variables.
5. Keep credentials in the local AWS credential provider chain or an approved secret manager. Do not add them to `.env`, `samconfig.toml`, GitHub workflow text, or `opencode.json`.

The project owner must explicitly approve any live AWS account inspection or mutation. A local SAM template review, `sam validate`, and code checks do not contact or change the deployed account.

## If a key is exposed

Immediately deactivate or delete the exposed access key in IAM, create a replacement only if still needed, and check CloudTrail for use since exposure. Remove any copies from chat, terminals, logs, and repositories where possible. Rotating the key is required even if it has not been used by the agent.

## Deployment checklist

After the owner approves deployment, use the local named profile or short-lived role:

```sh
aws sts get-caller-identity --profile nimbus-deploy
cd backend
npm ci
npm run build
sam validate --lint
sam build
sam deploy --profile nimbus-deploy --parameter-overrides \
  FrontendBaseUrl=https://<the-real-site-domain> \
  NotificationEmail=<owner-controlled-alert-email>
```

Review the CloudFormation change set and costs before applying it. Run smoke tests and read CloudWatch logs only after the owner approves those live checks. AWS Budgets notifications are delayed alerts, not hard spending limits.

## Subscribe key

The AppSync play API key is public by design and has subscribe-only permissions. Create and rotate it through the AppSync API/console with an expiry no longer than 365 days. Never use an AWS access key as an AppSync client key.
