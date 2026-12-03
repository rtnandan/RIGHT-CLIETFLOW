import { z } from "zod";

export const personalBrandingGoals = [
  "Authority",
  "Leads",
  "Hiring",
  "Fundraising",
  "Investment",
  "Talent",
] as const;

export const postingChoices = ["I will post", "You post for me"] as const;

const optionalText = (max: number) => z.string().trim().max(max).optional().default("");

const inspirationNames = z
  .string()
  .trim()
  .max(1500)
  .superRefine((value, context) => {
    const names = value.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
    if (names.length > 5) {
      context.addIssue({ code: "custom", message: "List up to five names." });
    }
  })
  .optional()
  .default("");

export const clientIntakeSchema = z.object({
  name: z.string().trim().min(1).max(200),
  designation: optionalText(200),
  phone: optionalText(40),
  email: optionalText(200),
  purpose: z.array(z.enum(personalBrandingGoals)).max(personalBrandingGoals.length).optional().default([]),
  communication_channel: optionalText(200),
  target_90_days: optionalText(3000),
  approval_hours: optionalText(40),
  not_approved_action: optionalText(2000),
  posting_method: z.enum(postingChoices).or(z.literal("")).optional().default(""),
  inspired_creators: inspirationNames,
  target_audience: optionalText(3000),
  deliverables: optionalText(3000),
});