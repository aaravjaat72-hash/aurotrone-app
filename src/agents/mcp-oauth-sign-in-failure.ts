import { safeParseJsonRecord } from "@aurotrone/normalization-core/json-coercion";
import { isTransientNetworkError } from "../infra/retryable-network-errors.js";
import { McpOAuthCredentialsRetainedError } from "./mcp-oauth-provider.js";

export async function createMcpOAuthSignInError(error: unknown, fallback: string): Promise<Error> {
  const failure = await describeMcpOAuthSignInFailure(error);
  // The SDK error can carry raw provider responses and submitted client metadata.
  // Only the sanitized message may cross the chat or Gateway boundary.
  return new Error(failure?.message ?? fallback);
}

export async function describeMcpOAuthSignInFailure(
  error: unknown,
): Promise<{ reason: string; message: string; detail?: string } | undefined> {
  const {
    AuthorizationServerMismatchError,
    IssuerMismatchError,
    OAuthError,
    OAuthErrorCode,
    RegistrationRejectedError,
  } = await import("@modelcontextprotocol/client");

  if (error instanceof RegistrationRejectedError) {
    const providerCode = safeParseJsonRecord(error.body)?.error;
    const code = Object.values(OAuthErrorCode).find((value) => value === providerCode);
    let stage = "The service declined Aurotrone's registration";
    let action = "Ask the provider whether it accepts Aurotrone as a client.";
    if (error.status === 429 || error.status >= 500) {
      stage = "The service could not register Aurotrone right now";
      action = "Try again later. If the problem continues, check the provider's service status.";
    } else if (code === OAuthErrorCode.InvalidRedirectUri) {
      action =
        "Ask the provider to approve the callback address Aurotrone uses for this connection.";
    } else if (code === OAuthErrorCode.InvalidScope) {
      action = "Check which permissions the provider supports for this connection.";
    } else if (code === OAuthErrorCode.InvalidClientMetadata) {
      action = "Ask the provider which app registration settings Aurotrone needs.";
    }
    const detail = `HTTP ${error.status}${code ? `, ${code}` : ""}`;
    return {
      reason: "registration-rejected",
      detail,
      message: `${stage} (${detail}). There is no sign-in link to open yet. ${action}`,
    };
  }
  if (error instanceof IssuerMismatchError || error instanceof AuthorizationServerMismatchError) {
    return {
      reason: "provider-mismatch",
      message:
        "Aurotrone could not verify the sign-in provider. Review the connection settings before signing in again.",
    };
  }
  if (error instanceof McpOAuthCredentialsRetainedError) {
    return {
      reason: "credentials-retained",
      message:
        "The sign-in service rejected this attempt. Your existing connection was kept. Review its settings before signing in again.",
    };
  }
  if (error instanceof OAuthError) {
    return {
      reason: "provider-rejected",
      message:
        "The sign-in service declined this attempt. Check the provider's sign-in requirements.",
    };
  }
  if (isTransientNetworkError(error)) {
    return {
      reason: "network",
      message:
        "Aurotrone could not reach the sign-in service. Check the Gateway's network connection, then try again.",
    };
  }
  return undefined;
}
