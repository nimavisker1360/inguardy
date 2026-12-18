import type { Scores } from "@/lib/dna";
export function recommend(goal: string | undefined, s: Scores) {
  const technical = s.T.value ?? 0;
  const plan =
    goal === "free"
      ? "free"
      : goal === "full"
        ? "FULL_PATH"
        : goal === "basics" || goal === "coaching"
          ? "COACH"
          : "compare";
  const tool =
    plan === "COACH" && technical >= 70
      ? (["R", "D", "E"] as const).find(
          (k) =>
            s[k].count === s[k].size && s[k].value !== null && s[k].value! < 60,
        )
      : undefined;
  return {
    version: "goals-1",
    plan,
    goal,
    compareTechnical:
      technical < 60 && (plan === "COACH" || plan === "FULL_PATH"),
    tool,
  };
}
