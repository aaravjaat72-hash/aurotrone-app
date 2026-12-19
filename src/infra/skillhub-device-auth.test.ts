import { afterEach, describe, expect, it, vi } from "vitest";
import { pollSkillHubDeviceSignIn, startSkillHubDeviceSignIn } from "./skillhub-device-auth.js";
import { captureSkillHubResponse } from "./skillhub.test-support.js";

const baseUrl = "https://skillhub.example";
const verificationUrl = "https://skillhub.example/cli/device";
const fakeDeviceCode = "synthetic-device-code";

function deviceCodeResponse(url = verificationUrl, userCode: unknown = "ZYXW-2345") {
  return Response.json({
    device_code: fakeDeviceCode,
    user_code: userCode,
    verification_uri: url,
    expires_in: 900,
    interval: 5,
  });
}

afterEach(() => vi.restoreAllMocks());

describe("SkillHub browser sign-in", () => {
  it("starts a browser approval without forwarding another user's API token", async () => {
    const request = captureSkillHubResponse(() => deviceCodeResponse());
    const authorization = await startSkillHubDeviceSignIn({
      baseUrl,
      token: "unrelated-synthetic-token",
    });
    expect(authorization).toEqual({
      deviceCode: fakeDeviceCode,
      userCode: "ZYXW-2345",
      verificationUrl,
      intervalMs: 5_000,
      expiresInMs: 900_000,
    });
    expect(request.url().href).toBe(baseUrl + "/api/cli/device/code");
    expect(request.init()?.method).toBe("POST");
    expect(new Headers(request.init()?.headers).has("Authorization")).toBe(false);
    expect(request.body()).toEqual({
      label: "Aurotrone Template publishing",
      site_url: baseUrl,
    });
  });

  it.each([
    [verificationUrl, null],
    [verificationUrl, ""],
    [verificationUrl, "0000-1111"],
    [verificationUrl, "unexpected text"],
    ["https://different.example/cli/device", "ZYXW-2345"],
  ] as const)("rejects an invalid approval code or foreign origin", async (url, userCode) => {
    captureSkillHubResponse(() => deviceCodeResponse(url, userCode));
    await expect(startSkillHubDeviceSignIn({ baseUrl })).rejects.toThrow("invalid sign-in response");
  });

  it.each([
    ["authorization_pending", 428, "pending"],
    ["access_denied", 400, "denied"],
    ["expired_token", 400, "expired"],
  ] as const)("reports %s without returning a token", async (error, status, kind) => {
    captureSkillHubResponse(() => Response.json({ error }, { status }));
    await expect(pollSkillHubDeviceSignIn(fakeDeviceCode, { baseUrl })).resolves.toEqual({ kind });
  });

  it("exchanges an approved device code for a SkillHub API token", async () => {
    const request = captureSkillHubResponse(() =>
      Response.json({ access_token: "synthetic-publisher-token", token_type: "bearer" }),
    );
    await expect(
      pollSkillHubDeviceSignIn(fakeDeviceCode, {
        baseUrl,
        token: "unrelated-synthetic-token",
      }),
    ).resolves.toEqual({
      kind: "authorized",
      token: "synthetic-publisher-token",
    });
    expect(request.url().href).toBe(baseUrl + "/api/cli/device/token");
    expect(request.init()?.method).toBe("POST");
    expect(new Headers(request.init()?.headers).has("Authorization")).toBe(false);
    expect(request.body()).toEqual({
      device_code: fakeDeviceCode,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    });
  });
});
