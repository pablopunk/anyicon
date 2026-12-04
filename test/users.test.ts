import { describe, expect, it } from "vitest";
import { identityOf } from "../server/users";

const token = (claims: object) => ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");
const auth = "https://api.openai.com/auth";

describe("ChatGPT accounts", () => {
  it("names the account by the ChatGPT user, not the per-sign-in subject", () => {
    const signIn = (sub: string) => identityOf(token({ sub, email: "a@b.c", [auth]: { chatgpt_user_id: "user-1" } }));
    expect(signIn("salted-1")).toEqual({ subject: "user:user-1", email: "a@b.c" });
    expect(signIn("salted-2")).toEqual(signIn("salted-1"));
  });

  it("falls back to the verified email", () => {
    expect(identityOf(token({ sub: "x", email: "A@b.c", email_verified: true }))).toEqual({ subject: "email:a@b.c", email: "A@b.c" });
    expect(() => identityOf(token({ sub: "x", email: "a@b.c", email_verified: false }))).toThrow(/didn't say who you are/);
  });

  it("refuses a token that names nobody", () => {
    expect(() => identityOf(token({ sub: "salted" }))).toThrow(/didn't say who you are/);
    expect(() => identityOf("opaque")).toThrow(/didn't say who you are/);
    expect(() => identityOf(undefined)).toThrow();
  });
});
