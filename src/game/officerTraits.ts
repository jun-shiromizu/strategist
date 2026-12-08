import type { Officer } from "./model";

type OfficerPersonality = Pick<Officer, "caution" | "aggression" | "loyalty" | "independence">;

export function getOfficerTraits(officer: OfficerPersonality): string[] {
  const traits: string[] = [];
  if (officer.aggression >= 70) traits.push("勇猛");
  if (officer.caution >= 65) traits.push("慎重");
  if (officer.independence >= 55) traits.push("独立独歩");
  if (officer.loyalty >= 90) traits.push("忠実");
  return traits.length > 0 ? traits : ["均衡型"];
}

export function getOfficerTendency(officer: OfficerPersonality): string {
  return getOfficerTraits(officer).map((trait) => `${trait}らしい`).join("・");
}
