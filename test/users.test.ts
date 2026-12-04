import { describe, expect, it } from "vitest";
import { identityOf } from "../server/users";

const token = (claims: object) => ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");
const oauth = (access: string) => ({ type: "oauth" as const, access, refresh: "r", expires: 0 });

describe("ChatGPT accounts", () => {
  it("names the account by the token's subject", () => {
    expect(identityOf(oauth(token({ sub: "user-1", "https://api.openai.com/profile": { email: "a@b.c" } })))).toEqual({ subject: "user-1", email: "a@b.c" });
  });

  it("refuses a token that names nobody", () => {
    expect(() => identityOf(oauth(token({})))).toThrow(/didn't say who you are/);
    expect(() => identityOf(oauth("opaque"))).toThrow(/didn't say who you are/);
    expect(() => identityOf(undefined)).toThrow();
  });
});
