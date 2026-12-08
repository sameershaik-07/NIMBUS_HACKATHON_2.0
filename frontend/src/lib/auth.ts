const REGION = (import.meta.env.VITE_COGNITO_REGION as string | undefined) ?? "ap-south-1";
const CLIENT_ID = (import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined) ?? "";

/** Admin login without the amazon-cognito-identity SDK: raw InitiateAuth call. */
export async function cognitoLogin(username: string, password: string): Promise<string> {
  const res = await fetch(`https://cognito-idp.${REGION}.amazonaws.com/`, {
    method: "POST",
    headers: {
      "content-type": "application/x-amz-json-1.1",
      "x-amz-target": "AWSCognitoIdentityProviderService.InitiateAuth",
    },
    body: JSON.stringify({
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: CLIENT_ID,
      AuthParameters: { USERNAME: username, PASSWORD: password },
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    AuthenticationResult?: { IdToken?: string };
    message?: string;
    __type?: string;
  };
  if (!res.ok || !body.AuthenticationResult?.IdToken) {
    throw new Error(body.message ?? "Login failed — check username and password.");
  }
  return body.AuthenticationResult.IdToken;
}
