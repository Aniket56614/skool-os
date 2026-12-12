import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { decryptSecret, encryptSecret, tryDecryptSecret } from "./secrets";

describe("secrets", () => {
  it("round-trips encrypted secrets", () => {
    process.env.AUTH_SECRET = "test-secret-at-least-16-chars";
    const stored = encryptSecret("rzp_live_key");
    expect(stored).not.toContain("rzp_live_key");
    expect(decryptSecret(stored)).toBe("rzp_live_key");
  });

  it("returns null instead of throwing for a secret saved under another AUTH_SECRET", () => {
    // Saved on one environment, read on another that shares the database.
    process.env.AUTH_SECRET = "local-dev-secret-0000000000";
    const stored = encryptSecret("smtp-password");
    process.env.AUTH_SECRET = "production-secret-1111111111";
    expect(() => decryptSecret(stored)).toThrow();
    expect(tryDecryptSecret(stored)).toBeNull();
    process.env.AUTH_SECRET = "local-dev-secret-0000000000";
    expect(tryDecryptSecret(stored)).toBe("smtp-password");
  });
});
