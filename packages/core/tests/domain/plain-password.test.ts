import { PlainPassword } from "@ayllugen/core/auth/domain/value-objects/PlainPassword";

describe("PlainPassword", () => {
  test.each([
    "password123!",
    "PASSWORD123!",
    "Password!",
    "Password123",
    "Pass1!",
    "Aa1!" + "é".repeat(34) + "x",
  ])("rejects an invalid new password: %s", (password) => {
    expect(() => PlainPassword.create(password)).toThrow(
      expect.objectContaining({ code: "PASSWORD_INVALID" }),
    );
  });
  test("accepts exactly 72 UTF-8 bytes without trimming or changing the password", () => {
    const value = "Aa1!" + "é".repeat(34);
    expect(PlainPassword.create(value).value).toBe(value);
  });
  test("preserves the original value but redacts string and JSON representations", () => {
    const value = " Password123! ";
    const password = PlainPassword.create(value);
    expect(password.value).toBe(value);
    expect(String(password)).toBe("[REDACTED]");
    expect(JSON.stringify({ password })).toBe('{"password":"[REDACTED]"}');
    expect({ ...password }).toEqual({});
  });
});
