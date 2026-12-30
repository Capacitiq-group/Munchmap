/**
 * Tiny hand-rolled form validation (no zod dependency in the app — the
 * server-side domain layer already re-validates everything with its own
 * schemas). Each validator returns an error message or null.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(value: string): string | null {
  const v = value.trim();
  if (!v) return "Enter your email address.";
  if (!EMAIL_RE.test(v)) return "Enter a valid email address.";
  return null;
}

export function validatePassword(value: string): string | null {
  if (value.length < 10) return "Use at least 10 characters.";
  if (!/[0-9]/.test(value)) return "Include at least one number.";
  if (!/[A-Za-z]/.test(value)) return "Include at least one letter.";
  return null;
}

export function validateRequired(value: string, label: string): string | null {
  if (!value.trim()) return `Enter your ${label}.`;
  return null;
}

export function validateMatch(a: string, b: string, label = "Passwords"): string | null {
  if (a !== b) return `${label} don't match.`;
  return null;
}

export function validateMfaCode(value: string): string | null {
  const v = value.trim();
  if (!v) return "Enter the 6-digit code from your authenticator app.";
  if (!/^\d{6}$/.test(v.replace(/\s+/g, ""))) return "The code is 6 digits.";
  return null;
}

export interface RegisterFormValues {
  name: string;
  restaurantName: string;
  email: string;
  password: string;
  passwordConfirm: string;
}

export type FieldErrors = Record<string, string>;

export function validateRegisterForm(values: RegisterFormValues): FieldErrors {
  const errors: FieldErrors = {};
  const name = validateRequired(values.name, "name");
  if (name) errors.name = name;
  const restaurant = validateRequired(values.restaurantName, "restaurant name");
  if (restaurant) errors.restaurantName = restaurant;
  const email = validateEmail(values.email);
  if (email) errors.email = email;
  const password = validatePassword(values.password);
  if (password) errors.password = password;
  const match = validateMatch(values.password, values.passwordConfirm);
  if (match) errors.passwordConfirm = match;
  return errors;
}

export function validateResetForm(password: string, passwordConfirm: string): FieldErrors {
  const errors: FieldErrors = {};
  const password_ = validatePassword(password);
  if (password_) errors.password = password_;
  const match = validateMatch(password, passwordConfirm);
  if (match) errors.passwordConfirm = match;
  return errors;
}
