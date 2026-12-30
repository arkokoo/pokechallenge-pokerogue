/**
 * Authentic PokéRogue Audio Engine (SFX + Battle-Only Trainer-Matched BGM).
 * Uses real assets from ./audio/se/, ./audio/ui/, and ./audio/bgm/.
 * No background music plays in menus; during battle, the theme matching the
 * opposing NPC trainer is prioritized first, with optional random track switching.
 */

// Audio mute state is persisted per account on the server (never localStorage).
let persistMutedHandler: ((muted: boolean) => void) | null = null;

export function setAudioMutePersister(fn: ((muted: boolean) => void) | null): void {
  persistMutedHandler = fn;
}

export interface BgmTrack {
  file: string;
  title: string;
}

const BATTLE_BGM_POOL: readonly BgmTrack[] = [
  { file: "battle_trainer.mp3", title: "Trainer Battle" },
  { file: "battle_rival.mp3", title: "Rival Encounter" },
  { file: "battle_rival_2.mp3", title: "Rival Showdown" },
  { file: "battle_rival_3.mp3", title: "Final Rival" },
  { file: "battle_unova_gym.mp3", title: "Unova Gym Leader" },
  { file: "battle_unova_elite.mp3", title: "Unova Elite Four" },
  { file: "battle_champion_iris.mp3", title: "Champion Iris" },
  { file: "battle_champion_alder.mp3", title: "Champion Alder" },
  { file: "battle_colress.mp3", title: "Scientist Colress" },
  { file: "battle_hoenn_champion_g5.mp3", title: "Hoenn Champion" },
  { file: "battle_hoenn_elite.mp3", title: "Hoenn Elite Four" },
  { file: "battle_hoenn_gym.mp3", title: "Hoenn Gym Leader" },
  { file: "battle_sinnoh_gym.mp3", title: "Sinnoh Gym Leader" },
  { file: "battle_sinnoh_champion.mp3", title: "Sinnoh Champion" },
  { file: "battle_kanto_gym.mp3", title: "Kanto Gym Leader" },
  { file: "battle_kanto_champion.mp3", title: "Kanto Champion" },
  { file: "battle_johto_gym.mp3", title: "Johto Gym Leader" },
  { file: "battle_johto_champion.mp3", title: "Johto Champion" },
  { file: "battle_kalos_gym.mp3", title: "Kalos Gym Leader" },
  { file: "battle_kalos_elite.mp3", title: "Kalos Elite Four" },
  { file: "battle_kalos_champion.mp3", title: "Kalos Champion" },
  { file: "battle_alola_elite.mp3", title: "Alola Elite Four" },
  { file: "battle_alola_champion.mp3", title: "Alola Champion" },
  { file: "battle_champion_kukui.mp3", title: "Professor Kukui" },
  { file: "battle_galar_gym.mp3", title: "Galar Gym Leader" },
  { file: "battle_galar_elite.mp3", title: "Galar Elite" },
  { file: "battle_galar_champion.mp3", title: "Champion Leon" },
  { file: "battle_mustard.mp3", title: "Master Mustard" },
  { file: "battle_oleana.mp3", title: "Oleana" },
  { file: "battle_paldea_gym.mp3", title: "Paldea Gym Leader" },
  { file: "battle_paldea_elite.mp3", title: "Paldea Elite Four" },
  { file: "battle_bb_elite.mp3", title: "Blueberry Elite Four" },
  { file: "battle_champion_geeta.mp3", title: "Champion Geeta" },
  { file: "battle_champion_nemona.mp3", title: "Champion Nemona" },
  { file: "battle_champion_kieran.mp3", title: "Champion Kieran" },
  { file: "battle_jacinthe.mp3", title: "Jacinthe" },
  { file: "battle_rocket_boss.mp3", title: "Team Rocket Boss" },
  { file: "battle_rocket_grunt.mp3", title: "Team Rocket" },
  { file: "battle_aqua_magma_boss.mp3", title: "Aqua / Magma Boss" },
  { file: "battle_aqua_magma_grunt.mp3", title: "Team Aqua / Magma" },
  { file: "battle_galactic_boss.mp3", title: "Team Galactic Boss" },
  { file: "battle_galactic_admin.mp3", title: "Galactic Commander" },
  { file: "battle_galactic_grunt.mp3", title: "Team Galactic" },
  { file: "battle_plasma_boss.mp3", title: "Team Plasma Boss" },
  { file: "battle_plasma_grunt.mp3", title: "Team Plasma" },
  { file: "battle_flare_boss.mp3", title: "Team Flare Boss" },
  { file: "battle_flare_grunt.mp3", title: "Team Flare" },
  { file: "battle_aether_boss.mp3", title: "Aether Foundation Boss" },
  { file: "battle_aether_grunt.mp3", title: "Aether Foundation" },
  { file: "battle_skull_boss.mp3", title: "Team Skull Boss" },
  { file: "battle_skull_admin.mp3", title: "Team Skull Admin" },
  { file: "battle_skull_grunt.mp3", title: "Team Skull" },
  { file: "battle_macro_boss.mp3", title: "Chairman Rose" },
  { file: "battle_macro_grunt.mp3", title: "Macro Cosmos" },
  { file: "battle_star_boss.mp3", title: "Team Star Boss" },
  { file: "battle_star_admin.mp3", title: "Team Star Captain" },
  { file: "battle_star_grunt.mp3", title: "Team Star" },
  { file: "battle_rogue_mega.mp3", title: "Rogue Mega Battle" },
  { file: "battle_legendary_unova.mp3", title: "Unova Legendary" },
  { file: "battle_legendary_res_zek.mp3", title: "Reshiram / Zekrom" },
];

const TRACK_BY_FILE = new Map(BATTLE_BGM_POOL.map((tr) => [tr.file, tr]));

const TRAINER_BGM_MAP: Record<string, string> = {
  // Kanto
  brock: "battle_kanto_gym.mp3",
  misty: "battle_kanto_gym.mp3",
  lt_surge: "battle_kanto_gym.mp3",
  erika: "battle_kanto_gym.mp3",
  koga: "battle_kanto_gym.mp3",
  janine: "battle_kanto_gym.mp3",
  sabrina: "battle_kanto_gym.mp3",
  blaine: "battle_kanto_gym.mp3",
  lorelei: "battle_kanto_gym.mp3",
  bruno: "battle_kanto_gym.mp3",
  agatha: "battle_kanto_gym.mp3",
  red: "battle_kanto_champion.mp3",
  blue: "battle_kanto_champion.mp3",
  giovanni: "battle_rocket_boss.mp3",
  rocket_boss_giovanni_1: "battle_rocket_boss.mp3",
  archer: "battle_rocket_grunt.mp3",
  ariana: "battle_rocket_grunt.mp3",
  petrel: "battle_rocket_grunt.mp3",
  proton: "battle_rocket_grunt.mp3",
  // Johto
  falkner: "battle_johto_gym.mp3",
  bugsy: "battle_johto_gym.mp3",
  whitney: "battle_johto_gym.mp3",
  morty: "battle_johto_gym.mp3",
  chuck: "battle_johto_gym.mp3",
  jasmine: "battle_johto_gym.mp3",
  pryce: "battle_johto_gym.mp3",
  clair: "battle_johto_gym.mp3",
  will: "battle_johto_gym.mp3",
  karen: "battle_johto_gym.mp3",
  lance: "battle_johto_champion.mp3",
  // Hoenn
  roxanne: "battle_hoenn_gym.mp3",
  brawly: "battle_hoenn_gym.mp3",
  wattson: "battle_hoenn_gym.mp3",
  flannery: "battle_hoenn_gym.mp3",
  norman: "battle_hoenn_gym.mp3",
  winona: "battle_hoenn_gym.mp3",
  tate: "battle_hoenn_gym.mp3",
  liza: "battle_hoenn_gym.mp3",
  juan: "battle_hoenn_gym.mp3",
  sidney: "battle_hoenn_elite.mp3",
  phoebe: "battle_hoenn_elite.mp3",
  glacia: "battle_hoenn_elite.mp3",
  drake: "battle_hoenn_elite.mp3",
  steven: "battle_hoenn_champion_g5.mp3",
  wallace: "battle_hoenn_champion_g5.mp3",
  archie: "battle_aqua_magma_boss.mp3",
  maxie: "battle_aqua_magma_boss.mp3",
  matt: "battle_aqua_magma_boss.mp3",
  shelly: "battle_aqua_magma_boss.mp3",
  courtney: "battle_aqua_magma_boss.mp3",
  tabitha: "battle_aqua_magma_boss.mp3",
  // Sinnoh
  roark: "battle_sinnoh_gym.mp3",
  gardenia: "battle_sinnoh_gym.mp3",
  maylene: "battle_sinnoh_gym.mp3",
  crasher_wake: "battle_sinnoh_gym.mp3",
  fantina: "battle_sinnoh_gym.mp3",
  byron: "battle_sinnoh_gym.mp3",
  candice: "battle_sinnoh_gym.mp3",
  volkner: "battle_sinnoh_gym.mp3",
  aaron: "battle_sinnoh_gym.mp3",
  bertha: "battle_sinnoh_gym.mp3",
  flint: "battle_sinnoh_gym.mp3",
  lucian: "battle_sinnoh_gym.mp3",
  cheryl: "battle_sinnoh_gym.mp3",
  mira: "battle_sinnoh_gym.mp3",
  riley: "battle_sinnoh_gym.mp3",
  marley: "battle_sinnoh_gym.mp3",
  buck: "battle_sinnoh_gym.mp3",
  cynthia: "battle_sinnoh_champion.mp3",
  cyrus: "battle_galactic_boss.mp3",
  mars: "battle_galactic_admin.mp3",
  jupiter: "battle_galactic_admin.mp3",
  saturn: "battle_galactic_admin.mp3",
  // Unova
  cilan: "battle_unova_gym.mp3",
  chili: "battle_unova_gym.mp3",
  cress: "battle_unova_gym.mp3",
  lenora: "battle_unova_gym.mp3",
  burgh: "battle_unova_gym.mp3",
  elesa: "battle_unova_gym.mp3",
  clay: "battle_unova_gym.mp3",
  skyla: "battle_unova_gym.mp3",
  brycen: "battle_unova_gym.mp3",
  drayden: "battle_unova_gym.mp3",
  cheren: "battle_unova_gym.mp3",
  roxie: "battle_unova_gym.mp3",
  marlon: "battle_unova_gym.mp3",
  shauntal: "battle_unova_elite.mp3",
  grimsley: "battle_unova_elite.mp3",
  caitlin: "battle_unova_elite.mp3",
  marshal: "battle_unova_elite.mp3",
  ingo: "battle_unova_elite.mp3",
  emmet: "battle_unova_elite.mp3",
  alder: "battle_champion_alder.mp3",
  benga: "battle_champion_alder.mp3",
  iris: "battle_champion_iris.mp3",
  colress: "battle_colress.mp3",
  ghetsis: "battle_plasma_boss.mp3",
  rood: "battle_plasma_boss.mp3",
  zinzolin: "battle_plasma_boss.mp3",
  hugh: "battle_rival_2.mp3",
  nate: "battle_rival.mp3",
  rosa: "battle_rival.mp3",
  // Kalos
  viola: "battle_kalos_gym.mp3",
  grant: "battle_kalos_gym.mp3",
  korrina: "battle_kalos_gym.mp3",
  ramos: "battle_kalos_gym.mp3",
  clemont: "battle_kalos_gym.mp3",
  valerie: "battle_kalos_gym.mp3",
  olympia: "battle_kalos_gym.mp3",
  wulfric: "battle_kalos_gym.mp3",
  malva: "battle_kalos_elite.mp3",
  siebold: "battle_kalos_elite.mp3",
  wikstrom: "battle_kalos_elite.mp3",
  drasna: "battle_kalos_elite.mp3",
  diantha: "battle_kalos_champion.mp3",
  lysandre: "battle_flare_boss.mp3",
  aliana: "battle_flare_boss.mp3",
  bryony: "battle_flare_boss.mp3",
  celosia: "battle_flare_boss.mp3",
  mable: "battle_flare_boss.mp3",
  xerosic: "battle_flare_boss.mp3",
  jacinthe_holo: "battle_jacinthe.mp3",
  // Alola
  hala: "battle_alola_elite.mp3",
  olivia: "battle_alola_elite.mp3",
  acerola: "battle_alola_elite.mp3",
  kahili: "battle_alola_elite.mp3",
  molayne: "battle_alola_elite.mp3",
  kukui: "battle_champion_kukui.mp3",
  hau: "battle_alola_champion.mp3",
  lusamine: "battle_aether_boss.mp3",
  faba: "battle_aether_boss.mp3",
  guzma: "battle_skull_boss.mp3",
  plumeria: "battle_skull_admin.mp3",
  // Galar
  milo: "battle_galar_gym.mp3",
  nessa: "battle_galar_gym.mp3",
  kabu: "battle_galar_gym.mp3",
  bea: "battle_galar_gym.mp3",
  allister: "battle_galar_gym.mp3",
  opal: "battle_galar_gym.mp3",
  gordie: "battle_galar_gym.mp3",
  melony: "battle_galar_gym.mp3",
  raihan: "battle_galar_gym.mp3",
  piers: "battle_galar_elite.mp3",
  marnie: "battle_galar_elite.mp3",
  bede: "battle_galar_elite.mp3",
  leon: "battle_galar_champion.mp3",
  mustard: "battle_mustard.mp3",
  oleana: "battle_oleana.mp3",
  rose: "battle_macro_boss.mp3",
  victor: "battle_rival.mp3",
  // Paldea & Blueberry
  katy: "battle_paldea_gym.mp3",
  brassius: "battle_paldea_gym.mp3",
  iono: "battle_paldea_gym.mp3",
  kofu: "battle_paldea_gym.mp3",
  ryme: "battle_paldea_gym.mp3",
  tulip: "battle_paldea_gym.mp3",
  grusha: "battle_paldea_gym.mp3",
  rika: "battle_paldea_elite.mp3",
  poppy: "battle_paldea_elite.mp3",
  larry: "battle_paldea_elite.mp3",
  hassel: "battle_paldea_elite.mp3",
  geeta: "battle_champion_geeta.mp3",
  nemona: "battle_champion_nemona.mp3",
  kieran: "battle_champion_kieran.mp3",
  crispin: "battle_bb_elite.mp3",
  amarys: "battle_bb_elite.mp3",
  lacey: "battle_bb_elite.mp3",
  drayton: "battle_bb_elite.mp3",
  penny: "battle_star_boss.mp3",
  giacomo: "battle_star_admin.mp3",
  mela: "battle_star_admin.mp3",
  atticus: "battle_star_admin.mp3",
  ortega: "battle_star_admin.mp3",
  eri: "battle_star_admin.mp3",
};

function resolveTrainerBgm(trainerId: string): BgmTrack {
  const id = (trainerId || "").toLowerCase().trim();

  const exact = TRAINER_BGM_MAP[id];
  if (exact && TRACK_BY_FILE.has(exact)) {
    return TRACK_BY_FILE.get(exact)!;
  }

  // Prefix / team class matching
  if (id.includes("rocket_grunt")) return TRACK_BY_FILE.get("battle_rocket_grunt.mp3")!;
  if (id.includes("aqua_grunt") || id.includes("magma_grunt")) return TRACK_BY_FILE.get("battle_aqua_magma_grunt.mp3")!;
  if (id.includes("galactic_grunt")) return TRACK_BY_FILE.get("battle_galactic_grunt.mp3")!;
  if (id.includes("plasma_grunt")) return TRACK_BY_FILE.get("battle_plasma_grunt.mp3")!;
  if (id.includes("flare_grunt")) return TRACK_BY_FILE.get("battle_flare_grunt.mp3")!;
  if (id.includes("aether_grunt")) return TRACK_BY_FILE.get("battle_aether_grunt.mp3")!;
  if (id.includes("skull_grunt")) return TRACK_BY_FILE.get("battle_skull_grunt.mp3")!;
  if (id.includes("macro_grunt")) return TRACK_BY_FILE.get("battle_macro_grunt.mp3")!;
  if (id.includes("star_grunt")) return TRACK_BY_FILE.get("battle_star_grunt.mp3")!;
  if (id.includes("rival")) return TRACK_BY_FILE.get("battle_rival_2.mp3")!;
  if (id.includes("ace_trainer") || id.includes("veteran") || id.includes("dragon_tamer")) {
    return TRACK_BY_FILE.get("battle_rival.mp3")!;
  }

  // Generic NPC trainer -> authentic Trainer Battle theme first!
  return TRACK_BY_FILE.get("battle_trainer.mp3")!;
}

export type SfxKind =
  | "hit_normal"
  | "hit_super"
  | "hit_weak"
  | "faint"
  | "stat_up"
  | "stat_down"
  | "heal"
  | "pb_throw"
  | "pb_rel"
  | "mega"
  | "tera"
  | "victory"
  | "defeat"
  | "egg_crack"
  | "egg_hatch"
  | "select"
  | "menu_open"
  | "error";

const SFX_MAP: Record<SfxKind, { url: string; volume: number }> = {
  hit_normal: { url: "./audio/se/hit.wav", volume: 0.45 },
  hit_super: { url: "./audio/se/hit_strong.wav", volume: 0.55 },
  hit_weak: { url: "./audio/se/hit_weak.wav", volume: 0.48 },
  faint: { url: "./audio/se/faint.wav", volume: 0.46 },
  stat_up: { url: "./audio/se/stat_up.wav", volume: 0.4 },
  stat_down: { url: "./audio/se/stat_down.wav", volume: 0.4 },
  heal: { url: "./audio/se/restore.wav", volume: 0.42 },
  pb_throw: { url: "./audio/se/pb_throw.wav", volume: 0.36 },
  pb_rel: { url: "./audio/se/pb_rel.wav", volume: 0.38 },
  mega: { url: "./audio/se/shing.wav", volume: 0.5 },
  tera: { url: "./audio/se/sparkle.wav", volume: 0.48 },
  victory: { url: "./audio/se/level_up_fanfare.wav", volume: 0.45 },
  defeat: { url: "./audio/se/flee.wav", volume: 0.42 },
  egg_crack: { url: "./audio/se/egg_crack.wav", volume: 0.42 },
  egg_hatch: { url: "./audio/se/egg_hatch.wav", volume: 0.46 },
  select: { url: "./audio/ui/select.wav", volume: 0.28 },
  menu_open: { url: "./audio/ui/menu_open.wav", volume: 0.3 },
  error: { url: "./audio/ui/error.wav", volume: 0.38 },
};

const BASE_BGM_VOLUME = 0.24;
const DUCKED_BGM_VOLUME = 0.06;

let muted = false;

let currentTrack: BgmTrack | null = null;
let bgmAudio: HTMLAudioElement | null = null;
let ducked = false;
let pendingPlay = false;
let unlockBound = false;

const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const cb of listeners) cb();
}

export function onAudioStateChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function isAudioMuted(): boolean {
  return muted;
}

export function getCurrentBgmTrack(): BgmTrack | null {
  return currentTrack;
}

function effectiveBgmVolume(): number {
  if (muted) return 0;
  return ducked ? DUCKED_BGM_VOLUME : BASE_BGM_VOLUME;
}

function bindAutoplayUnlock(): void {
  if (unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    if (bgmAudio && pendingPlay && !muted) {
      bgmAudio.volume = effectiveBgmVolume();
      void bgmAudio
        .play()
        .then(() => {
          pendingPlay = false;
          notifyListeners();
        })
        .catch(() => {});
    }
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
}

function startTrack(track: BgmTrack): void {
  bindAutoplayUnlock();
  if (bgmAudio) {
    try {
      bgmAudio.pause();
      bgmAudio.src = "";
    } catch {
      // ignore
    }
  }

  currentTrack = track;
  const audio = new Audio(`./audio/bgm/${encodeURIComponent(track.file)}`);
  audio.loop = true;
  audio.volume = effectiveBgmVolume();
  bgmAudio = audio;

  if (muted) {
    pendingPlay = false;
    notifyListeners();
    return;
  }

  audio
    .play()
    .then(() => {
      pendingPlay = false;
      notifyListeners();
    })
    .catch(() => {
      pendingPlay = true;
      notifyListeners();
    });

  notifyListeners();
}

/** Stop any active BGM (used in menus, calendar, draft, and team builder). */
export function stopBgm(): void {
  if (bgmAudio) {
    try {
      bgmAudio.pause();
      bgmAudio.src = "";
    } catch {
      // ignore
    }
    bgmAudio = null;
  }
  currentTrack = null;
  pendingPlay = false;
  notifyListeners();
}

/** List all available PokéRogue battle BGM tracks (for Duel room music selector). */
export function getBattleBgmPool(): readonly BgmTrack[] {
  return BATTLE_BGM_POOL;
}

/** Play a specific battle BGM track by filename (shared across PvP duel room players). */
export function playBattleBgmByFile(file: string): void {
  const matched = TRACK_BY_FILE.get(file) ?? BATTLE_BGM_POOL[0];
  startTrack(matched);
}

/** Start the battle music adapted to the opposing NPC trainer first. */
export function playBattleBgmForTrainer(trainerId: string): void {
  const matched = resolveTrainerBgm(trainerId);
  startTrack(matched);
}

/** Switch to another random battle BGM track (only while in battle). */
export function playNextRandomBgm(): void {
  if (!currentTrack) return;
  const candidates = BATTLE_BGM_POOL.filter((t) => t.file !== currentTrack?.file);
  const list = candidates.length > 0 ? candidates : BATTLE_BGM_POOL;
  startTrack(list[Math.floor(Math.random() * list.length)]);
}

export function setAudioMuted(nextMuted: boolean, persist = true): void {
  if (muted === nextMuted) return;
  muted = nextMuted;
  if (persist && persistMutedHandler) {
    persistMutedHandler(muted);
  }
  if (bgmAudio) {
    if (muted) {
      bgmAudio.pause();
      pendingPlay = false;
    } else {
      bgmAudio.volume = effectiveBgmVolume();
      void bgmAudio
        .play()
        .then(() => {
          pendingPlay = false;
          notifyListeners();
        })
        .catch(() => {
          pendingPlay = true;
          notifyListeners();
        });
    }
  }
  notifyListeners();
}

export function toggleAudioMuted(): void {
  setAudioMuted(!muted);
}

export function duckBgm(active: boolean): void {
  ducked = active;
  if (bgmAudio) {
    bgmAudio.volume = effectiveBgmVolume();
  }
}

export function playSfx(kind: SfxKind, pitch = 1): void {
  if (muted) return;
  const cfg = SFX_MAP[kind];
  if (!cfg) return;
  try {
    const audio = new Audio(cfg.url);
    audio.volume = cfg.volume;
    if (pitch !== 1) {
      audio.playbackRate = Math.max(0.5, Math.min(2, pitch));
    }
    void audio.play().catch(() => {});
  } catch {
    // ignore
  }
}

export function playCryAudio(url: string, volume = 0.36, pitch = 1): HTMLAudioElement | null {
  if (muted) return null;
  try {
    const audio = new Audio(url);
    audio.volume = volume;
    if (pitch !== 1) {
      audio.playbackRate = Math.max(0.5, Math.min(2, pitch));
    }
    void audio.play().catch(() => {});
    return audio;
  } catch {
    return null;
  }
}
