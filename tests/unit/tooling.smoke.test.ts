import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

// Proves the unit runner, the "@/..." alias and the shadcn utils are wired.
// Removed once real domain tests exist (Phase 1).
describe("tooling smoke", () => {
  it("merges conflicting tailwind classes", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
  });
});
