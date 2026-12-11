import * as z from "zod";

export const role = {
  ATTENDEE: "attendee",
  STAFF: "staff",
  /** Event helpers ("Pomoc"): staff-level access, counted apart from staff. */
  HELPER: "helper",
  ADMIN: "admin",
} as const;

export const roleSchema = z.enum(role);

export type Role = (typeof role)[keyof typeof role];

export const User = z.strictObject({
  accessCode: z.string(),
  role: roleSchema,
});

export type User = z.infer<typeof User>;

export const userEvent = {
  FOREGROUND: "foreground",
  BACKGROUND: "background",
} as const;

export const userEventSchema = z.enum(userEvent);

export type UserEvent = z.infer<typeof userEventSchema>;
