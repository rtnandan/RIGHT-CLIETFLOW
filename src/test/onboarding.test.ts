import { describe, expect, it } from "vitest";
import { clientIntakeSchema, personalBrandingGoals, postingChoices } from "@/lib/onboarding";

const baseIntake = {
  name: "Sample client",
  designation: "",
  phone: "",
  email: "",
  purpose: [],
  communication_channel: "",
  target_90_days: "",
  approval_hours: "",
  not_approved_action: "",
  posting_method: "",
  inspired_creators: "",
  target_audience: "",
  deliverables: "",
};

describe("client onboarding", () => {
  it("accepts the six requested branding goals", () => {
    expect(clientIntakeSchema.safeParse({ ...baseIntake, purpose: personalBrandingGoals }).success).toBe(true);
  });

  it("allows expected deliverables to be left blank", () => {
    expect(clientIntakeSchema.safeParse({ ...baseIntake, deliverables: "" }).success).toBe(true);
  });

  it("keeps posting choices to the two requested methods", () => {
    expect(postingChoices).toEqual(["I will post", "You post for me"]);
    expect(clientIntakeSchema.safeParse({ ...baseIntake, posting_method: "I will post" }).success).toBe(true);
    expect(clientIntakeSchema.safeParse({ ...baseIntake, posting_method: "Agency posts" }).success).toBe(false);
  });

  it("accepts five inspiration names and rejects a sixth", () => {
    const fiveNames = "A\nB\nC\nD\nE";
    const sixNames = `${fiveNames}\nF`;
    expect(clientIntakeSchema.safeParse({ ...baseIntake, inspired_creators: fiveNames }).success).toBe(true);
    expect(clientIntakeSchema.safeParse({ ...baseIntake, inspired_creators: sixNames }).success).toBe(false);
  });
});