import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  changePasswordSchema,
} from "../../../src/modules/auth/presentation/http/authSchema";

describe("Account input validation", () => {
  test.each(["123", "abcdefgh", "123456789"])(
    "rejects invalid DNI %s",
    (dni) => {
      expect(
        registerSchema.safeParse({ dni, password: "Password123!" }).success,
      ).toBe(false);
    },
  );
  test("login does not require meeting new-password complexity rules", () => {
    expect(
      loginSchema.safeParse({ dni: "01234567", password: "legacy" }).success,
    ).toBe(true);
  });
  test("requires a refresh token and both passwords for a password change", () => {
    expect(refreshTokenSchema.safeParse({}).success).toBe(false);
    expect(refreshTokenSchema.safeParse({ refreshToken: "" }).success).toBe(
      false,
    );
    expect(
      changePasswordSchema.safeParse({ newPassword: "Password123!" }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "old",
        newPassword: "Password123!",
      }).success,
    ).toBe(true);
  });
});
