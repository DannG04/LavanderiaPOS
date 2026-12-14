import { describe, expect, it } from "vitest";

import {
  disposeStorageFormSchema,
  unclaimedThresholdFormSchema,
  updateStorageFormSchema,
} from "./schemas";

describe("inventory schemas", () => {
  it("trims location and contact notes", () => {
    const parsed = updateStorageFormSchema.parse({
      location: "  Anaquel A-2  ",
      contactNotes: "  Se envió WhatsApp  ",
    });
    expect(parsed).toEqual({
      location: "Anaquel A-2",
      contactNotes: "Se envió WhatsApp",
    });
  });

  it("validates disposal payload", () => {
    const parsed = disposeStorageFormSchema.parse({
      disposition: "donated",
      reason: "  Sin respuesta tras 45 días  ",
    });
    expect(parsed).toEqual({
      disposition: "donated",
      reason: "Sin respuesta tras 45 días",
    });
  });

  it("validates unclaimed days threshold between 1 and 365", () => {
    expect(unclaimedThresholdFormSchema.safeParse("30").data).toBe(30);
    expect(unclaimedThresholdFormSchema.safeParse("0").success).toBe(false);
    expect(unclaimedThresholdFormSchema.safeParse("366").success).toBe(false);
    expect(unclaimedThresholdFormSchema.safeParse("abc").success).toBe(false);
  });
});
