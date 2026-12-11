import { expect, it, vi } from "vite-plus/test";

vi.mock("expo", () => ({ requireNativeView: () => null }));
vi.mock("react-native", () => ({ View: () => null }));
vi.mock("../../components/ui/EmptyState", () => ({ EmptyState: () => null }));

import { isPendingNativeViewRegistration } from "./nativeReviewDiffSurface";

it("recognizes registration races for the installed native view name", () => {
  expect(
    isPendingNativeViewRegistration(
      new Error("Unable to find the 'T3ReviewDiffSurface' view for this native tag"),
    ),
  ).toBe(true);
  expect(
    isPendingNativeViewRegistration(
      new Error("Unable to find the 'T3ReviewDiffView' view for this native tag"),
    ),
  ).toBe(false);
  expect(
    isPendingNativeViewRegistration(
      new Error(
        "Unable to find the class expo.modules.t3reviewdiff.T3ReviewDiffView view with tag 1150",
      ),
    ),
  ).toBe(true);
});
