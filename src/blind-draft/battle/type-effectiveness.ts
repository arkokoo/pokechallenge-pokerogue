/**
 * Complete Gen 9 Pokémon type-chart effectiveness calculator for live move previews.
 * Only applies to damaging moves (Physical / Special); Status moves return null.
 */

export type EffectivenessTier = "super" | "normal" | "resist" | "immune";

export interface EffectivenessResult {
  multiplier: number;
  tier: EffectivenessTier;
}

const CHART: Record<string, Record<string, number>> = {
  normal: { rock: 0.5, steel: 0.5, ghost: 0 },
  fire: { grass: 2, ice: 2, bug: 2, steel: 2, fire: 0.5, water: 0.5, rock: 0.5, dragon: 0.5 },
  water: { fire: 2, ground: 2, rock: 2, water: 0.5, grass: 0.5, dragon: 0.5 },
  electric: { water: 2, flying: 2, electric: 0.5, grass: 0.5, dragon: 0.5, ground: 0 },
  grass: {
    water: 2,
    ground: 2,
    rock: 2,
    fire: 0.5,
    grass: 0.5,
    poison: 0.5,
    flying: 0.5,
    bug: 0.5,
    dragon: 0.5,
    steel: 0.5,
  },
  ice: { grass: 2, ground: 2, flying: 2, dragon: 2, fire: 0.5, water: 0.5, ice: 0.5, steel: 0.5 },
  fighting: {
    normal: 2,
    ice: 2,
    rock: 2,
    dark: 2,
    steel: 2,
    poison: 0.5,
    flying: 0.5,
    psychic: 0.5,
    bug: 0.5,
    fairy: 0.5,
    ghost: 0,
  },
  poison: { grass: 2, fairy: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0 },
  ground: { fire: 2, electric: 2, poison: 2, rock: 2, steel: 2, grass: 0.5, bug: 0.5, flying: 0 },
  flying: { grass: 2, fighting: 2, bug: 2, electric: 0.5, rock: 0.5, steel: 0.5 },
  psychic: { fighting: 2, poison: 2, psychic: 0.5, steel: 0.5, dark: 0 },
  bug: {
    grass: 2,
    psychic: 2,
    dark: 2,
    fire: 0.5,
    fighting: 0.5,
    poison: 0.5,
    flying: 0.5,
    ghost: 0.5,
    steel: 0.5,
    fairy: 0.5,
  },
  rock: { fire: 2, ice: 2, flying: 2, bug: 2, fighting: 0.5, ground: 0.5, steel: 0.5 },
  ghost: { psychic: 2, ghost: 2, dark: 0.5, normal: 0 },
  dragon: { dragon: 2, steel: 0.5, fairy: 0 },
  dark: { psychic: 2, ghost: 2, fighting: 0.5, dark: 0.5, fairy: 0.5 },
  steel: { ice: 2, rock: 2, fairy: 2, fire: 0.5, water: 0.5, electric: 0.5, steel: 0.5 },
  fairy: { fighting: 2, dragon: 2, dark: 2, fire: 0.5, poison: 0.5, steel: 0.5 },
};

function singleTypeMatchup(moveType: string, defType: string, moveId: string): number {
  if (moveId === "freezedry" && defType === "water") return 2;
  if (moveId === "thousandarrows" && defType === "flying") return 1;

  const base = CHART[moveType]?.[defType] ?? 1;
  if (moveId === "flyingpress") {
    const fly = CHART.flying?.[defType] ?? 1;
    return base * fly;
  }
  return base;
}

/**
 * Computes live move effectiveness against the defending Pokémon's active types.
 * Returns null for Status moves or when defender types are unknown.
 */
export function computeMoveEffectiveness(
  moveType: string,
  category: "Physical" | "Special" | "Status",
  defenderTypes: string[],
  moveNameOrId = ""
): EffectivenessResult | null {
  if (category === "Status") return null;
  const defs = defenderTypes.map((tp) => tp.toLowerCase().trim()).filter(Boolean);
  if (defs.length === 0) return null;

  const atk = (moveType || "normal").toLowerCase().trim();
  const moveId = moveNameOrId.toLowerCase().replace(/[^a-z0-9]+/g, "");

  let multiplier = 1;
  for (const def of defs) {
    multiplier *= singleTypeMatchup(atk, def, moveId);
  }

  let tier: EffectivenessTier = "normal";
  if (multiplier === 0) tier = "immune";
  else if (multiplier > 1) tier = "super";
  else if (multiplier < 1) tier = "resist";

  return { multiplier, tier };
}

export function formatEffectivenessMultiplier(mult: number): string {
  if (mult === 0) return "x0";
  if (mult === 0.25) return "x0.25";
  if (mult === 0.5) return "x0.5";
  if (mult === 2) return "x2";
  if (mult === 4) return "x4";
  return `x${mult}`;
}
