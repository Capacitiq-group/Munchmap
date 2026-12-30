/** Shared auth validation schemas (zod) — ported from the portal. */

import { z } from "zod";

export const PASSWORD_RULES_TEXT = "Use at least 10 characters, including a number and a letter.";

export const passwordSchema = z
  .string()
  .min(10, PASSWORD_RULES_TEXT)
  .max(200)
  .regex(/[0-9]/, PASSWORD_RULES_TEXT)
  .regex(/[a-zA-Z]/, PASSWORD_RULES_TEXT);

export const mfaCodeSchema = z.string().regex(/^[0-9]{6}$/, "Enter the 6-digit code.");

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const registerSchema = z
  .object({
    name: z.string().min(2).max(120),
    restaurantName: z.string().min(2).max(160),
    email: z.string().email(),
    password: passwordSchema,
    passwordConfirm: z.string(),
    /** Organic signups only get the welcome credit — recorded at signup. */
    referralCode: z.string().max(16).optional(),
  })
  .refine((data) => data.password === data.passwordConfirm, {
    message: "Passwords do not match",
    path: ["passwordConfirm"],
  });

export const forgotPasswordSchema = z.object({ email: z.string().email() });

export const resetPasswordSchema = z
  .object({
    token: z.string().min(10),
    password: passwordSchema,
    passwordConfirm: z.string(),
  })
  .refine((data) => data.password === data.passwordConfirm, {
    message: "Passwords do not match",
    path: ["passwordConfirm"],
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: passwordSchema,
    passwordConfirm: z.string(),
  })
  .refine((data) => data.newPassword === data.passwordConfirm, {
    message: "Passwords do not match",
    path: ["passwordConfirm"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "The new password must be different",
    path: ["newPassword"],
  });

export const mfaSetupConfirmSchema = z.object({
  handle: z.string().min(10),
  code: mfaCodeSchema,
});

export type FieldErrors = Record<string, string>;

export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
