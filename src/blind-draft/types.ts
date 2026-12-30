export type ChallengeMode =
  | "EGG_COLORS"
  | "POKEDEX_DESC"
  | "CRY"
  | "MOVESET"
  | "ABILITY";
export type Lang = "fr" | "en";
export type AuthProvider = "discord" | "google";

export interface UserProfile {
  id: string;
  provider: AuthProvider;
  username: string | null;
  needsUsername: boolean;
  avatarId: string;
  avatarPng: string;
  avatarJson: string;
  audioMuted: boolean;
  createdAt: string;
}

export interface AvatarOption {
  id: string;
  nameFr: string;
  nameEn: string;
  spritePng: string;
  spriteJson: string;
  category: "player" | "trainer";
}

export interface AuthProvidersResponse {
  discordConfigured: boolean;
  googleConfigured: boolean;
  allowDevAuth: boolean;
}

export interface AuthMeResponse {
  user: UserProfile | null;
  progress: Record<string, DayProgress>;
  drafts: Record<string, unknown>;
}

export interface CalendarDay {
  date: string;
  mode: ChallengeMode;
  teamSize: number;
  poolSize: number;
  enemyTrainerName: string;
}

export interface CalendarResponse {
  startDate: string;
  today: string;
  days: CalendarDay[];
}

export interface TrainerInfo {
  id: string;
  name: string;
  nameFr?: string;
  nameEn?: string;
  spritePng: string;
  spriteJson: string;
}

export interface MaskedStarterCandidate {
  slotIndex: number;
  roundIndex: number;
  choiceIndex: number;
  dominantColors?: string[];
  shiny?: boolean;
  cryUrl?: string;
  moves?: string[];
  abilities?: string[];
  descriptionFr?: {
    version: string;
    text: string;
  };
  descriptionEn?: {
    version: string;
    text: string;
  };
}

export interface MaskedChallengeResponse {
  date: string;
  mode: ChallengeMode;
  teamSize: number;
  poolSize: number;
  level: number;
  arena: string;
  enemyTrainer: TrainerInfo;
  enemyTeamCount: number;
  rounds: MaskedStarterCandidate[][];
}

export interface RoundRevealCandidate {
  slotIndex: number;
  choiceIndex: number;
  chosen: boolean;
  id: number;
  nameFr: string;
  nameEn: string;
  types: string[];
  bst: number;
  assets: {
    frontAtlasPng: string;
    frontAtlasJson: string;
    backAtlasPng: string;
    backAtlasJson: string;
    cry: string;
  };
}

export interface RoundRevealResponse {
  date: string;
  roundIndex: number;
  chosenSlotIndex: number;
  candidates: RoundRevealCandidate[];
}

export interface SelectableKit {
  kitId: string;
  role: "OFFENSIVE" | "SPEED" | "BULKY" | "MEGA";
  sourceTag?: string;
  labelFr: string;
  labelEn: string;
  item: string;
  ability: string;
  nature: string;
  evs: [number, number, number, number, number, number];
  moves: string[];
  teraType?: string;
  megaForme?: string;
  megaTypes?: string[];
  megaBaseStats?: {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
  };
  megaAbility?: string;
  megaAssets?: {
    frontAtlasPng: string;
    frontAtlasJson: string;
    backAtlasPng: string;
    backAtlasJson: string;
  };
  speciesOverride?: string;
  altForme?: string;
  altTypes?: string[];
  altBaseStats?: {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
  };
  altAssets?: {
    frontAtlasPng: string;
    frontAtlasJson: string;
    backAtlasPng: string;
    backAtlasJson: string;
  };
  sourcePokemonId: number;
  sourceNameFr: string;
  sourceNameEn: string;
  sourceTypes: string[];
  sourceBaseStats?: {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
  };
  isEvolutionKit: boolean;
  sourceAssets: {
    frontAtlasPng: string;
    frontAtlasJson: string;
  };
}

export interface RevealedPokemon {
  slotIndex?: number;
  id: number;
  showdownId: string;
  nameFr: string;
  nameEn: string;
  types: string[];
  baseStats: {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
  };
  bst: number;
  ability: string;
  item: string;
  nature: string;
  moves: string[];
  teraType?: string | null;
  megaForme?: string | null;
  megaTypes?: string[] | null;
  megaAbility?: string | null;
  megaAssets?: {
    frontAtlasPng: string;
    frontAtlasJson: string;
    backAtlasPng: string;
    backAtlasJson: string;
  } | null;
  altForme?: string | null;
  altTypes?: string[] | null;
  altBaseStats?: {
    hp: number;
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
  } | null;
  altAssets?: {
    frontAtlasPng: string;
    frontAtlasJson: string;
    backAtlasPng: string;
    backAtlasJson: string;
  } | null;
  dominantColors: string[];
  level: number;
  hasEvolutions: boolean;
  selectedKitId: string;
  availableKits: SelectableKit[];
  assets: {
    frontAtlasPng: string;
    frontAtlasJson: string;
    backAtlasPng: string;
    backAtlasJson: string;
    cry: string;
  };
}

export interface DraftRevealResponse {
  date: string;
  mode: ChallengeMode;
  level: number;
  arena: string;
  bgmTrack?: string;
  battleType?: "singles" | "doubles";
  isPvp?: boolean;
  mySide?: "p1" | "p2";
  bo3?: boolean;
  gameNumber?: number;
  scores?: [number, number];
  timerSeconds?: number;
  selectedSlots: number[];
  playerTeam: RevealedPokemon[];
  unpickedPool: RevealedPokemon[];
  enemyTrainer: TrainerInfo;
  enemyTeam: RevealedPokemon[];
  showdown: {
    format: string;
    playerTeamPacked: string;
    enemyTeamPacked: string;
    enemyName: string;
    pvpToken?: string;
    pvpSide?: "p1" | "p2";
    playerName?: string;
    timerSeconds?: number;
  };
}

export interface MoveTranslationEntry {
  fr: string;
  en: string;
  descFr?: string;
  descEn?: string;
  type?: string;
  category?: string;
  basePower?: number;
  accuracy?: number | true;
}

export interface TranslationsBundle {
  moves: Record<string, MoveTranslationEntry>;
  abilities: Record<string, { fr: string; en: string; descFr?: string; descEn?: string }>;
  natures: Record<string, { fr: string; en: string }>;
  items: Record<string, { fr: string; en: string; descFr?: string; descEn?: string }>;
  types: Record<string, { fr: string; en: string }>;
}

export interface DayProgress {
  attempts: number;
  won: boolean;
  wonOnDayJ: boolean;
}

export type MedalTier = "MASTER_BALL" | "HYPER_BALL" | "POKE_BALL" | "EMPTY";

// ============================================================================
// PvP Duel Real-Time DTOs
// ============================================================================

export type DuelBattleFormat = "doubles" | "singles" | "bss3v3";
export type DuelAcquisitionMode = "DRAFT" | "AUCTION" | "RANDOM";
export type DuelDraftModeSetting = "RANDOM" | ChallengeMode;

export interface DuelSettings {
  acquisitionMode?: DuelAcquisitionMode;
  battleFormat: DuelBattleFormat;
  bo3: boolean;
  draftMode: DuelDraftModeSetting;
  bgmTrack: string;
  turnTimerSeconds: number;
}

export interface DuelSpectatorInfo {
  userId: string;
  username: string;
  avatarId: string;
  avatarPng: string;
  avatarJson: string;
}

export interface DuelLobbyRoom {
  code: string;
  phase: "WAITING" | "DRAFTING" | "TEAM_BUILD" | "BATTLING" | "FINISHED";
  playerCount: number;
  spectatorCount: number;
  hostUsername: string;
  hostAvatarPng: string;
  hostAvatarJson: string;
  opponentUsername?: string | null;
  settings?: DuelSettings;
  createdAt: number;
}

export interface DuelPickedPreview {
  id: number;
  nameFr: string;
  nameEn: string;
  types: string[];
  assets: {
    frontAtlasPng: string;
    frontAtlasJson: string;
  };
}

export interface DuelPlayerState {
  userId: string;
  username: string;
  avatarId: string;
  avatarPng: string;
  avatarJson: string;
  budget?: number;
  ready: boolean;
  picks: DuelPickedPreview[];
}

export interface DuelTurnCandidate {
  choiceIndex: number;
  dominantColors?: string[];
  shiny?: boolean;
  cryUrl?: string;
  moves?: string[];
  abilities?: string[];
  descriptionFr?: { version: string; text: string };
  descriptionEn?: { version: string; text: string };
  reveal?: {
    id: number;
    nameFr: string;
    nameEn: string;
    types: string[];
    bst: number;
    chosen: boolean;
    assets: {
      frontAtlasPng: string;
      frontAtlasJson: string;
      backAtlasPng: string;
      backAtlasJson: string;
      cry: string;
    };
  };
}

export interface DuelTurnState {
  turnIndex: number;
  roundIndex: number;
  totalRounds: number;
  pickerSlot: 0 | 1;
  isMyTurn: boolean;
  mode: ChallengeMode;
  chosenChoiceIndex: number | null;
  revealPending: boolean;
  candidates: DuelTurnCandidate[];
}

export interface DuelAuctionBidLog {
  slot: 0 | 1;
  username: string;
  amount: number;
  isOpening: boolean;
}

export interface DuelAuctionState {
  lotIndex: number;
  totalLots: number;
  mode: ChallengeMode;
  openerSlot: 0 | 1;
  currentBid: number;
  minNextBid: number;
  minIncrement: number;
  startingBid: number;
  highestBidderSlot: 0 | 1;
  activeBidderSlot: 0 | 1 | null;
  isMyTurn: boolean;
  myMaxBid: number;
  soldToSlot: 0 | 1 | null;
  soldPrice: number | null;
  revealPending: boolean;
  bidHistory: DuelAuctionBidLog[];
  candidate: DuelTurnCandidate;
}

export interface DuelRoomState {
  code: string;
  isPublic: boolean;
  phase: "WAITING" | "DRAFTING" | "TEAM_BUILD" | "BATTLING" | "FINISHED";
  settings: DuelSettings;
  totalRounds: number;
  arena: string;
  myRole: "player" | "spectator";
  mySlotIdx: 0 | 1 | null;
  players: [DuelPlayerState, DuelPlayerState | null];
  spectators: DuelSpectatorInfo[];
  currentTurn: DuelTurnState | null;
  currentAuction?: DuelAuctionState | null;
  myBuilderTeam: RevealedPokemon[] | null;
  turnDeadlineAt: number | null;
  gameNumber: number;
  scores: [number, number];
  matchWinnerSlot: 0 | 1 | null;
}
