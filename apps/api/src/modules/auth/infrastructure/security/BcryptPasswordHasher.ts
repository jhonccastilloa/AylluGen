import bcrypt from "bcryptjs";
import type { IPasswordHasher } from "@ayllugen/core/auth/domain/ports/PasswordHasher";
import { PlainPassword } from "@ayllugen/core/auth/domain/value-objects/PlainPassword";

export class BcryptPasswordHasher implements IPasswordHasher {
  hash(password: PlainPassword): Promise<string> {
    return bcrypt.hash(password.value, 10);
  }
  async verify(password: string, hash: string): Promise<boolean> {
    // bcrypt ignores bytes after the first 72. Never verify a truncated input.
    if (PlainPassword.exceedsByteLimit(password)) return false;
    return bcrypt.compare(password, hash);
  }
}
