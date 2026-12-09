import { COGNITO_CLIENT_ID, COGNITO_REGION, isCognitoConfigured } from "./config";

/**
 * Admin login without the amazon-cognito-identity SDK: raw InitiateAuth call.
 * The returned ID token is what API Gateway's Cognito authorizer checks.
 */
export async function cognitoLogin(username: string, password: string): Promise<string> {
  if (!isCognitoConfigured()) {
    throw new Error("Admin sign-in is not configured in this build. Use the offline demo instead.");
  }
  const res = await fetch(`https://cognito-idp.${COGNITO_REGION}.amazonaws.com/`, {
    method: "POST",
    headers: {
      "content-type": "application/x-amz-json-1.1",
      "x-amz-target": "AWSCognitoIdentityProviderService.InitiateAuth",
    },
    body: JSON.stringify({
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: COGNITO_CLIENT_ID,
      AuthParameters: { USERNAME: username.trim(), PASSWORD: password },
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    AuthenticationResult?: { IdToken?: string };
    message?: string;
    __type?: string;
  };
  if (!res.ok || !body.AuthenticationResult?.IdToken) {
    const type = body.__type ?? "";
    if (type.includes("NotAuthorizedException")) {
      throw new Error("That username and password did not match an admin account.");
    }
    if (type.includes("UserNotFoundException")) {
      throw new Error("No admin account with that username.");
    }
    if (type.includes("PasswordResetRequiredException")) {
      throw new Error("This account needs a password reset before it can sign in.");
    }
    throw new Error(body.message ?? "Sign-in failed. Check the username and password and try again.");
  }
  return body.AuthenticationResult.IdToken;
}

/** Decode a JWT payload without verifying it — the API verifies; this only
 *  avoids sending a token that is already expired. */
export function jwtExpiresAt(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = JSON.parse(atob(normalized)) as { exp?: unknown };
    return typeof decoded.exp === "number" ? decoded.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function isJwtExpired(token: string): boolean {
  const expiresAt = jwtExpiresAt(token);
  return expiresAt !== null && expiresAt <= Date.now() + 30_000;
}

export function adminNameFromJwt(token: string): string {
  try {
    const payload = token.split(".")[1];
    if (!payload) return "Host";
    const decoded = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as {
      "cognito:username"?: unknown;
      email?: unknown;
    };
    const name = decoded["cognito:username"] ?? decoded.email;
    return typeof name === "string" ? name : "Host";
  } catch {
    return "Host";
  }
}
