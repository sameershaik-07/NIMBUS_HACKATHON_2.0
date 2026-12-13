import { COGNITO_CLIENT_ID, COGNITO_REGION, isCognitoConfigured } from "./config";

const SESSION_KEY = "nimbus.admin.session.v1";
const LEGACY_TOKEN_KEY = "nimbus.admin.jwt";
const REFRESH_SKEW_MS = 5 * 60_000;

export interface CognitoSession {
  idToken: string;
  accessToken: string;
  refreshToken: string;
}

export type SignInResult =
  | { kind: "authenticated"; session: CognitoSession }
  | { kind: "new-password-required"; challengeSession: string };

interface CognitoErrorBody {
  __type?: string;
  message?: string;
  Message?: string;
  [key: string]: unknown;
}

class CognitoRequestError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "CognitoRequestError";
  }
}

interface AuthResult {
  IdToken?: string;
  AccessToken?: string;
  RefreshToken?: string;
}

function cognitoUrl(): string {
  return `https://cognito-idp.${COGNITO_REGION}.amazonaws.com/`;
}

async function cognitoRequest<T>(target: string, payload: unknown): Promise<T> {
  if (!isCognitoConfigured()) {
    throw new Error("Admin sign-in is not configured in this build. Set the deployment's Cognito client ID and rebuild.");
  }
  let response: Response;
  try {
    response = await fetch(cognitoUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/x-amz-json-1.1",
        "x-amz-target": `AWSCognitoIdentityProviderService.${target}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("Can't reach Cognito. Check your connection and try again.");
  }

  const body = (await response.json().catch(() => ({}))) as CognitoErrorBody;
  if (!response.ok) throw new CognitoRequestError(errorName(body), cognitoErrorMessage(body));
  return body as T;
}

function errorName(body: CognitoErrorBody): string {
  return (body.__type ?? "").split("#").pop()?.split(":")[0] ?? "";
}

function cognitoErrorMessage(body: CognitoErrorBody): string {
  switch (errorName(body)) {
    case "NotAuthorizedException":
      return "That username or password is incorrect, or this session has expired.";
    case "UserNotFoundException":
      return "No admin account with that username.";
    case "PasswordResetRequiredException":
      return "This account needs a password reset. Use Forgot password to continue.";
    case "UserNotConfirmedException":
      return "This admin account is not confirmed. Ask the project administrator to check it.";
    case "CodeMismatchException":
      return "That verification code is incorrect. Check the latest email and try again.";
    case "ExpiredCodeException":
      return "That verification code has expired. Request a new password reset code.";
    case "InvalidPasswordException":
      return "The new password does not meet this account's password requirements.";
    case "LimitExceededException":
    case "TooManyRequestsException":
      return "Too many attempts. Wait a few minutes, then try again.";
    case "InvalidParameterException":
      return "Cognito rejected one of the values. Check the username, code, and password.";
    case "CodeDeliveryFailureException":
      return "Cognito could not deliver the code. Ask the project administrator to verify the account email.";
    default:
      return body.message ?? body.Message ?? "Cognito could not complete that request. Try again.";
  }
}

function authResult(result?: AuthResult): CognitoSession {
  if (!result?.IdToken || !result.AccessToken || !result.RefreshToken) {
    throw new Error("Cognito returned an incomplete sign-in session. Please sign in again.");
  }
  return {
    idToken: result.IdToken,
    accessToken: result.AccessToken,
    refreshToken: result.RefreshToken,
  };
}

function validateNewPassword(password: string): void {
  if (password.length < 8 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw new Error("Use at least 8 characters, including an uppercase letter, a lowercase letter, and a number.");
  }
}

export async function cognitoLogin(username: string, password: string): Promise<SignInResult> {
  const normalizedUsername = username.trim();
  if (!normalizedUsername || !password) throw new Error("Enter both your username and password.");

  const body = await cognitoRequest<{
    AuthenticationResult?: AuthResult;
    ChallengeName?: string;
    Session?: string;
  }>("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: COGNITO_CLIENT_ID,
    AuthParameters: { USERNAME: normalizedUsername, PASSWORD: password },
  });

  if (body.AuthenticationResult) {
    return { kind: "authenticated", session: authResult(body.AuthenticationResult) };
  }
  if (body.ChallengeName === "NEW_PASSWORD_REQUIRED" && body.Session) {
    return { kind: "new-password-required", challengeSession: body.Session };
  }
  if (body.ChallengeName) {
    throw new Error(`This account requires an unsupported sign-in challenge (${body.ChallengeName}). Ask the project administrator for help.`);
  }
  throw new Error("Cognito did not complete sign-in. Please try again.");
}

export async function completeNewPassword(
  username: string,
  newPassword: string,
  challengeSession: string,
): Promise<CognitoSession> {
  const normalizedUsername = username.trim();
  if (!normalizedUsername || !newPassword || !challengeSession) {
    throw new Error("Enter a new password to finish setting up this account.");
  }
  validateNewPassword(newPassword);
  const body = await cognitoRequest<{ AuthenticationResult?: AuthResult }>("RespondToAuthChallenge", {
    ClientId: COGNITO_CLIENT_ID,
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    Session: challengeSession,
    ChallengeResponses: { USERNAME: normalizedUsername, NEW_PASSWORD: newPassword },
  });
  return authResult(body.AuthenticationResult);
}

export async function requestPasswordReset(username: string): Promise<void> {
  const normalizedUsername = username.trim();
  if (!normalizedUsername) throw new Error("Enter your username first.");
  try {
    await cognitoRequest("ForgotPassword", { ClientId: COGNITO_CLIENT_ID, Username: normalizedUsername });
  } catch (error) {
    if (error instanceof CognitoRequestError && ["UserNotFoundException", "CodeDeliveryFailureException"].includes(error.code)) return;
    throw error;
  }
}

export async function confirmPasswordReset(
  username: string,
  code: string,
  newPassword: string,
): Promise<void> {
  const normalizedUsername = username.trim();
  const normalizedCode = code.replace(/\s/g, "");
  if (!normalizedUsername || !normalizedCode || !newPassword) {
    throw new Error("Enter your username, the email code, and a new password.");
  }
  validateNewPassword(newPassword);
  await cognitoRequest("ConfirmForgotPassword", {
    ClientId: COGNITO_CLIENT_ID,
    Username: normalizedUsername,
    ConfirmationCode: normalizedCode,
    Password: newPassword,
  });
}

function readSession(): CognitoSession | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null");
    if (
      value && typeof value === "object" &&
      typeof (value as CognitoSession).idToken === "string" &&
      typeof (value as CognitoSession).accessToken === "string" &&
      typeof (value as CognitoSession).refreshToken === "string"
    ) return value as CognitoSession;
  } catch {
    // Storage may be unavailable or malformed; treat it as a signed-out session.
  }
  return null;
}

export function saveAdminSession(session: CognitoSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    localStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    throw new Error("This browser cannot store the sign-in session. Enable session storage and try again.");
  }
  window.dispatchEvent(new CustomEvent("nimbus:admin-session", { detail: session.idToken }));
}

export function loadAdminSession(): CognitoSession | null {
  return readSession();
}

export function currentAdminJwt(): string | null {
  return readSession()?.idToken ?? null;
}

export function clearAdminSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // The in-memory session will still be removed by the calling page.
  }
  window.dispatchEvent(new CustomEvent("nimbus:admin-session", { detail: null }));
}

let refreshInFlight: Promise<CognitoSession | null> | null = null;

export async function refreshAdminSession(force = false): Promise<CognitoSession | null> {
  const session = readSession();
  if (!session) return null;
  if (!force && !isJwtExpired(session.idToken, REFRESH_SKEW_MS)) return session;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const body = await cognitoRequest<{ AuthenticationResult?: AuthResult }>("InitiateAuth", {
          AuthFlow: "REFRESH_TOKEN_AUTH",
          ClientId: COGNITO_CLIENT_ID,
          AuthParameters: { REFRESH_TOKEN: session.refreshToken },
        });
        const next = body.AuthenticationResult;
        if (!next?.IdToken || !next.AccessToken) throw new Error("Cognito did not return refreshed tokens.");
        const renewed: CognitoSession = {
          idToken: next.IdToken,
          accessToken: next.AccessToken,
          refreshToken: next.RefreshToken ?? session.refreshToken,
        };
        saveAdminSession(renewed);
        return renewed;
      } catch {
        clearAdminSession();
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

export async function getValidAdminJwt(): Promise<string | null> {
  return (await refreshAdminSession())?.idToken ?? null;
}

export async function signOutAdmin(): Promise<void> {
  const session = readSession();
  clearAdminSession();
  if (!session || !isCognitoConfigured()) return;
  try {
    await cognitoRequest("RevokeToken", {
      ClientId: COGNITO_CLIENT_ID,
      Token: session.refreshToken,
    });
  } catch {
    // Always clear the local session; server-side token expiry remains the fallback.
  }
}

/** Decode a JWT payload without verifying it; the API Gateway authorizer verifies it. */
export function jwtExpiresAt(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="))) as { exp?: unknown };
    return typeof decoded.exp === "number" ? decoded.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function isJwtExpired(token: string, skewMs = 30_000): boolean {
  const expiresAt = jwtExpiresAt(token);
  return expiresAt === null || expiresAt <= Date.now() + skewMs;
}

export function adminNameFromJwt(token: string): string {
  try {
    const payload = token.split(".")[1];
    if (!payload) return "Host";
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="))) as {
      "cognito:username"?: unknown;
      email?: unknown;
    };
    const name = decoded["cognito:username"] ?? decoded.email;
    return typeof name === "string" ? name : "Host";
  } catch {
    return "Host";
  }
}
