import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { getConfiguredMembers, verifyMemberCredentials } from "@/lib/auth";
import { buildOnboardedDiaryState, computeSuggestedWaterGoalMl } from "@/lib/nutrition/profile-sync";
import { createSeedDiaryState } from "@/lib/storage";

vi.mock("@/context/DiaryContext", () => ({
  useDiary: () => ({
    currentUser: { id: "user_1", name: "V", username: "v", avatar: "V", role: "member" },
    needsOnboarding: true,
    completeOnboarding: vi.fn(),
  }),
}));

import { OnboardingModal } from "@/components/studio/modals/OnboardingModal";

describe("Exclusive V & K Accounts + First-Login Weight/Height Onboarding", () => {
  it("configures exclusively 2 accounts: V (v) and K (k)", () => {
    const members = getConfiguredMembers();
    expect(members).toHaveLength(2);
    expect(members[0]).toMatchObject({ id: "user_1", name: "V", username: "v", avatar: "V" });
    expect(members[1]).toMatchObject({ id: "user_2", name: "K", username: "k", avatar: "K" });

    expect(verifyMemberCredentials("v", "1234")?.name).toBe("V");
    expect(verifyMemberCredentials("k", "5678")?.name).toBe("K");
    expect(verifyMemberCredentials("aarav", "1234")).toBeNull();
    expect(verifyMemberCredentials("priya", "5678")).toBeNull();
  });

  it("removes guest access from ProfilePickerIsland and gates /app behind auth redirect", () => {
    const root = process.cwd();
    const picker = fs.readFileSync(
      path.join(root, "src/components/studio/ProfilePickerIsland.tsx"),
      "utf8"
    );
    expect(picker).not.toContain("Continue as Guest");
    expect(picker).toContain('name: "V"');
    expect(picker).toContain('name: "K"');

    const appAstro = fs.readFileSync(path.join(root, "src/pages/app.astro"), "utf8");
    expect(appAstro).toContain("if (!currentUser)");
    expect(appAstro).toContain('Astro.redirect("/")');
  });

  it("seeds V and K with onboarding_completed: false", () => {
    expect(createSeedDiaryState("user_1").profile.onboarding_completed).toBe(false);
    expect(createSeedDiaryState("user_2").profile.onboarding_completed).toBe(false);
  });

  it("auto-computes BMI, goal, calories, macros, water, and clean diary across all 4 BMI categories", () => {
    const base = createSeedDiaryState("user_1");

    // 1. Underweight (48 kg, 175 cm -> BMI 15.7)
    const under = buildOnboardedDiaryState(base, {
      weight_kg: 48,
      height_cm: 175,
      age: 24,
      sex: "male",
      activity_level: "moderate",
    });
    expect(under.summary.bmi.category).toBe("underweight");
    expect(under.summary.goalType).toBe("weight_gain");
    expect(under.summary.targetWeightKg).toBeGreaterThanOrEqual(under.summary.bmi.healthyRangeKg.min);
    expect(under.diary.profile.onboarding_completed).toBe(true);
    expect(under.diary.meals_by_date).toEqual({});
    expect(under.diary.weights).toHaveLength(1);
    expect(under.diary.weights[0].weight_kg).toBe(48);

    // 2. Healthy (68 kg, 175 cm -> BMI 22.2)
    const healthy = buildOnboardedDiaryState(base, {
      weight_kg: 68,
      height_cm: 175,
      age: 25,
      sex: "female",
      activity_level: "moderate",
    });
    expect(healthy.summary.bmi.category).toBe("normal");
    expect(healthy.summary.goalType).toBe("muscle_gain");
    expect(healthy.summary.waterGoalMl).toBe(computeSuggestedWaterGoalMl(68));
    expect(healthy.summary.proteinG).toBeGreaterThan(0);
    expect(healthy.summary.carbsG).toBeGreaterThan(0);
    expect(healthy.summary.fatG).toBeGreaterThan(0);
    expect(healthy.diary.profile.onboarding_completed).toBe(true);

    // 3. Overweight (84 kg, 175 cm -> BMI 27.4)
    const over = buildOnboardedDiaryState(base, {
      weight_kg: 84,
      height_cm: 175,
      age: 28,
      sex: "male",
      activity_level: "light",
    });
    expect(over.summary.bmi.category).toBe("overweight");
    expect(over.summary.goalType).toBe("fat_loss");
    expect(over.summary.targetWeightKg).toBeLessThanOrEqual(over.summary.bmi.healthyRangeKg.max);

    // 4. Obese (105 kg, 170 cm -> BMI 36.3)
    const obese = buildOnboardedDiaryState(base, {
      weight_kg: 105,
      height_cm: 170,
      age: 30,
      sex: "male",
      activity_level: "sedentary",
    });
    expect(obese.summary.bmi.category).toBe("obese");
    expect(obese.summary.goalType).toBe("weight_loss");

    // 5. Explicit user override to maintain
    const maintain = buildOnboardedDiaryState(base, {
      weight_kg: 72,
      height_cm: 176,
      goal_type: "maintain",
    });
    expect(maintain.summary.goalType).toBe("maintain");
    expect(maintain.summary.targetWeightKg).toBe(72);
    expect(maintain.diary.profile.goal_pace_kg_per_week).toBe(0);
  });

  it("renders OnboardingModal cleanly with zero [glass] slots, zero gradients, and zero <input type='time'>", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/components/studio/modals/OnboardingModal.tsx"),
      "utf8"
    );
    expect(src).not.toMatch(/GLASS_ATTR|glass=/);
    expect(src).not.toMatch(/linear-gradient|radial-gradient|conic-gradient|bg-gradient-/i);
    expect(src).not.toMatch(/type=["']time["']/i);
    expect(src).toContain("dismissOnEscape: false");

    const html = renderToStaticMarkup(React.createElement(OnboardingModal));
    expect(html).toContain("Welcome, V");
    expect(html).toContain("Weight");
    expect(html).toContain("Height (cm)");
    expect(html).toContain("Save &amp; Start Tracking");
  });
});
