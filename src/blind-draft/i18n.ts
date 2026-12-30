import type { Lang, TranslationsBundle } from "./types";

const LANG_STORAGE_KEY = "blind_starter_poc_lang_v1";

export interface PlayerIdentity {
  username: string;
  avatarId: string;
  avatarPng: string;
  avatarJson: string;
}

let currentLang: Lang = (() => {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "en" || saved === "fr") return saved;
  } catch {
    // ignore
  }
  // English by default if the user hasn't explicitly chosen a language yet
  return "en";
})();

let currentPlayerIdentity: PlayerIdentity = {
  username: "",
  avatarId: "player_m",
  avatarPng: "/images/trainer/player_m.png",
  avatarJson: "/images/trainer/player_m.json",
};

let bundle: TranslationsBundle = {
  moves: {},
  abilities: {},
  natures: {},
  items: {},
  types: {},
};

const listeners = new Set<() => void>();

export function setTranslationsBundle(data: TranslationsBundle): void {
  bundle = data;
}

export function getLang(): Lang {
  return currentLang;
}

export function setLang(lang: Lang): void {
  if (currentLang === lang) return;
  currentLang = lang;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore
  }
  for (const cb of listeners) cb();
}

export function getPlayerIdentity(): PlayerIdentity {
  return currentPlayerIdentity;
}

export function setPlayerIdentity(identity: Partial<PlayerIdentity>): void {
  currentPlayerIdentity = {
    ...currentPlayerIdentity,
    ...identity,
  };
}

export function getPlayerDisplayName(): string {
  return currentPlayerIdentity.username || t("playerLabel");
}

export function onLangChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function normId(raw: string): string {
  return (raw || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export const TYPE_COLORS: Record<string, string> = {
  Normal: "#8c8b68",
  Fire: "#cf5b24",
  Water: "#3b6fd4",
  Electric: "#c79a12",
  Grass: "#4f9a33",
  Ice: "#50a8b0",
  Fighting: "#b02b25",
  Poison: "#8d3591",
  Ground: "#b8903b",
  Flying: "#7c6ad6",
  Psychic: "#d13b6c",
  Bug: "#7f9615",
  Rock: "#998229",
  Ghost: "#5c4582",
  Dragon: "#5a32cc",
  Dark: "#574336",
  Steel: "#777c96",
  Fairy: "#bd6292",
};

export interface MoveDisplayMeta {
  name: string;
  desc: string;
  type: string;
  typeLabel: string;
  typeColor: string;
  category: "Physical" | "Special" | "Status";
  categoryLabel: string;
  categoryShort: string;
  basePower: number;
  accuracy: number | true;
}

export function translateMove(moveEn: string): string {
  const entry = bundle.moves[normId(moveEn)];
  return entry ? entry[currentLang] : moveEn;
}

export function getMoveMeta(moveEn: string): MoveDisplayMeta {
  const entry = bundle.moves[normId(moveEn)];
  const type = entry?.type ?? "Normal";
  const rawCat = entry?.category ?? "Physical";
  const category: "Physical" | "Special" | "Status" =
    rawCat === "Special"
      ? "Special"
      : rawCat === "Status"
        ? "Status"
        : "Physical";

  const catLabels = {
    Physical: {
      fr: "Physique",
      en: "Physical",
      shortFr: "PHY",
      shortEn: "PHY",
    },
    Special: { fr: "Spéciale", en: "Special", shortFr: "SPE", shortEn: "SPC" },
    Status: { fr: "Statut", en: "Status", shortFr: "STA", shortEn: "STA" },
  }[category];

  return {
    name: entry ? entry[currentLang] : moveEn,
    desc: entry
      ? currentLang === "fr"
        ? entry.descFr || entry.descEn || ""
        : entry.descEn || entry.descFr || ""
      : "",
    type,
    typeLabel: translateType(type),
    typeColor: TYPE_COLORS[type] ?? "#4a5a8a",
    category,
    categoryLabel: currentLang === "fr" ? catLabels.fr : catLabels.en,
    categoryShort: currentLang === "fr" ? catLabels.shortFr : catLabels.shortEn,
    basePower: entry?.basePower ?? 0,
    accuracy: entry?.accuracy ?? 100,
  };
}

export function translateAbility(abilityEn: string): string {
  const entry = bundle.abilities[normId(abilityEn)];
  return entry ? entry[currentLang] : abilityEn;
}

export function getAbilityDesc(abilityEn: string): string {
  const entry = bundle.abilities[normId(abilityEn)];
  if (!entry) return "";
  return currentLang === "fr"
    ? entry.descFr || entry.descEn || ""
    : entry.descEn || entry.descFr || "";
}

export function translateNature(natureEn: string): string {
  const entry = bundle.natures[normId(natureEn)];
  return entry ? entry[currentLang] : natureEn;
}

export function translateItem(itemId: string): string {
  const entry = bundle.items[normId(itemId)];
  return entry ? entry[currentLang] : itemId;
}

export function getItemDesc(itemId: string): string {
  const entry = bundle.items[normId(itemId)];
  if (!entry) return "";
  return currentLang === "fr"
    ? entry.descFr || entry.descEn || ""
    : entry.descEn || entry.descFr || "";
}

export function translateType(typeEn: string): string {
  const entry = bundle.types[normId(typeEn)];
  return entry ? entry[currentLang] : typeEn;
}

export function getTrainerDisplayName(trainer: {
  name: string;
  nameFr?: string | undefined;
  nameEn?: string | undefined;
}): string {
  if (currentLang === "fr") return trainer.nameFr || trainer.name;
  return trainer.nameEn || trainer.name;
}

const STAT_LABELS: Record<string, { fr: string; en: string }> = {
  atk: { fr: "ATQ", en: "ATK" },
  def: { fr: "DEF", en: "DEF" },
  spa: { fr: "ATQ.S", en: "SPA" },
  spd: { fr: "DEF.S", en: "SPD" },
  spe: { fr: "VIT", en: "SPE" },
  accuracy: { fr: "PREC", en: "ACC" },
  evasion: { fr: "ESQ", en: "EVA" },
};

export function translateStat(stat: string): string {
  const entry = STAT_LABELS[stat.toLowerCase()];
  return entry ? entry[currentLang] : stat.toUpperCase();
}

const VOLATILE_LABELS: Record<string, { fr: string; en: string }> = {
  confusion: { fr: "Confus", en: "Confused" },
  leechseed: { fr: "Vampigraine", en: "Leech Seed" },
  substitute: { fr: "Clonage", en: "Substitute" },
  taunt: { fr: "Provoc", en: "Taunt" },
  encore: { fr: "Encore", en: "Encore" },
  yawn: { fr: "Somnolent", en: "Drowsy" },
  curse: { fr: "Maudit", en: "Cursed" },
  focusenergy: { fr: "Puissance", en: "Focus Energy" },
  protect: { fr: "Abri", en: "Protect" },
  aquaRing: { fr: "Anneau Hydro", en: "Aqua Ring" },
  aquaring: { fr: "Anneau Hydro", en: "Aqua Ring" },
  ingrain: { fr: "Racines", en: "Ingrain" },
  perish3: { fr: "Requiem 3", en: "Perish 3" },
  perish2: { fr: "Requiem 2", en: "Perish 2" },
  perish1: { fr: "Requiem 1", en: "Perish 1" },
};

export function translateVolatile(raw: string): string {
  const clean = raw.replace(/^move:\s*/i, "").trim();
  const key = normId(clean);
  const entry = VOLATILE_LABELS[key];
  return entry ? entry[currentLang] : clean;
}

const UI_STRINGS: Record<string, { fr: string; en: string }> = {
  playerLabel: {
    fr: "Vous",
    en: "You",
  },
  dailyChallengeBtn: {
    fr: "Défi du jour",
    en: "Daily Challenge",
  },
  replayTodayBtn: {
    fr: "Rejouer le défi du jour",
    en: "Replay Daily Challenge",
  },
  heroTitle: {
    fr: "Défi du jour",
    en: "Daily Challenge",
  },
  heroDesc: {
    fr: "Choisis 3 Pokémon à l'aveugle un par un, ordonne ton équipe, équipe leurs kits et remporte le combat.",
    en: "Blind-draft 3 Pokémon one by one, choose your lead & kits, and win the battle.",
  },
  calendarTitle: {
    fr: "Calendrier",
    en: "Calendar",
  },
  todayPill: {
    fr: "JOUR J",
    en: "TODAY",
  },
  loadingCalendar: {
    fr: "Chargement du calendrier...",
    en: "Loading calendar...",
  },
  loadingChallenge: {
    fr: "Chargement du défi...",
    en: "Loading challenge...",
  },
  backCalendar: {
    fr: "Retour",
    en: "Back",
  },
  returnToLobbyBtn: {
    fr: "Retour au menu",
    en: "Return to Menu",
  },
  roundLabel: {
    fr: "Starter {cur} / {total}",
    en: "Starter {cur} / {total}",
  },
  starterPrompt: {
    fr: "Quel partenaire choisissez-vous ?",
    en: "Which partner will you choose?",
  },
  starterRevealPrompt: {
    fr: "Vous avez choisi {name} ! Voici les autres options de cette manche.",
    en: "You chose {name}! Here are the other options you passed up.",
  },
  chosenBadge: {
    fr: "RETENU",
    en: "CHOSEN",
  },
  missedBadge: {
    fr: "MANQUÉ",
    en: "MISSED",
  },
  nextPickBtn: {
    fr: "Starter suivant",
    en: "Next Starter",
  },
  goToKitsBtn: {
    fr: "Équiper mon équipe",
    en: "Equip My Team",
  },
  playCry: {
    fr: "Écouter le cri",
    en: "Play Cry",
  },
  playingCry: {
    fr: "Lecture...",
    en: "Playing...",
  },
  chooseThisOne: {
    fr: "Choisir",
    en: "Choose",
  },
  kitsTitle: {
    fr: "Préparation d'équipe",
    en: "Team Builder",
  },
  kitsSub: {
    fr: "Glisse ou réordonne tes 3 Pokémon (1er = Lead), puis choisis un kit pour chacun.",
    en: "Drag or reorder your 3 Pokémon (1st = Lead), then pick a kit for each.",
  },
  allFilter: {
    fr: "Tous",
    en: "All",
  },
  megaFilter: {
    fr: "Méga",
    en: "Mega",
  },
  roleOffFilter: {
    fr: "Offensif",
    en: "Offensive",
  },
  roleSpdFilter: {
    fr: "Rapide",
    en: "Fast",
  },
  roleBlkFilter: {
    fr: "Tank",
    en: "Bulky",
  },
  makeLead: {
    fr: "Lead",
    en: "Lead",
  },
  baseStatsTitle: {
    fr: "Stats de base",
    en: "Base Stats",
  },
  gimmickRuleNote: {
    fr: "1 seul gimmick par combat (Méga ou Téra)",
    en: "1 gimmick per battle (Mega or Tera)",
  },
  kitsCountLabel: {
    fr: "{n} kits disponibles",
    en: "{n} kits available",
  },
  evsLabel: {
    fr: "EVs",
    en: "EVs",
  },
  posLead: {
    fr: "1er (Lead)",
    en: "1st (Lead)",
  },
  posSecond: {
    fr: "2e",
    en: "2nd",
  },
  posThird: {
    fr: "3e",
    en: "3rd",
  },
  evoKitBadge: {
    fr: "Évo : {name}",
    en: "Evo: {name}",
  },
  ownKitBadge: {
    fr: "Kit {name}",
    en: "{name} Kit",
  },
  itemLabel: {
    fr: "Objet",
    en: "Item",
  },
  abilityLabel: {
    fr: "Talent",
    en: "Ability",
  },
  natureLabel: {
    fr: "Nature",
    en: "Nature",
  },
  teraLabel: {
    fr: "Téra",
    en: "Tera",
  },
  megaLabel: {
    fr: "Méga",
    en: "Mega",
  },
  megaBtn: {
    fr: "Méga-Évolution",
    en: "Mega Evolution",
  },
  megaShort: {
    fr: "MÉGA",
    en: "MEGA",
  },
  megaArmed: {
    fr: "Méga-Évolution : PRÊT",
    en: "Mega Evolution: ARMED",
  },
  teraBtn: {
    fr: "Téracristalliser ({type})",
    en: "Terastallize ({type})",
  },
  teraShort: {
    fr: "TÉRA",
    en: "TERA",
  },
  teraTooltipTitle: {
    fr: "Téracristal",
    en: "Terastallize",
  },
  teraArmed: {
    fr: "Téracristal {type} : PRÊT",
    en: "Tera {type}: ARMED",
  },
  bgmNextTitle: {
    fr: "Changer de musique",
    en: "Next random track",
  },
  bgmMuteTitle: {
    fr: "Couper le son",
    en: "Mute audio",
  },
  bgmUnmuteTitle: {
    fr: "Activer le son",
    en: "Unmute audio",
  },
  bgmMutedLabel: {
    fr: "Muet",
    en: "Muted",
  },
  clearedSummary: {
    fr: "{won} / {total} défis réussis",
    en: "{won} / {total} cleared",
  },
  megaEvolvedLog: {
    fr: "{name} Méga-Évolue !",
    en: "{name} Mega Evolved!",
  },
  terastallizedLog: {
    fr: "{name} Téracristallise en type {type} !",
    en: "{name} Terastallized into {type}-type!",
  },
  powerLabel: {
    fr: "Puiss.",
    en: "Power",
  },
  accuracyLabel: {
    fr: "Préc.",
    en: "Acc.",
  },
  launchBattle: {
    fr: "Lancer le combat",
    en: "Start Battle",
  },
  launchingBattle: {
    fr: "Préparation...",
    en: "Preparing...",
  },
  forfeit: {
    fr: "Abandonner",
    en: "Forfeit",
  },
  battleLogTitle: {
    fr: "Journal",
    en: "Battle Log",
  },
  whatWillDo: {
    fr: "Que faire ?",
    en: "What will you do?",
  },
  forceSwitchPrompt: {
    fr: "Choisis le prochain Pokémon.",
    en: "Choose the next Pokémon.",
  },
  waitingOpponent: {
    fr: "En attente de l'adversaire...",
    en: "Waiting for opponent...",
  },
  turnInProgress: {
    fr: "Tour en cours...",
    en: "Turn in progress...",
  },
  switchTitle: {
    fr: "Équipe",
    en: "Party",
  },
  hpUnit: {
    fr: "PV",
    en: "HP",
  },
  lvlShort: {
    fr: "N.",
    en: "Lv.",
  },
  victory: {
    fr: "VICTOIRE",
    en: "VICTORY",
  },
  defeat: {
    fr: "DÉFAITE",
    en: "DEFEAT",
  },
  replayDay: {
    fr: "Rejouer ce jour",
    en: "Replay Day",
  },
  retry: {
    fr: "Réessayer",
    en: "Retry",
  },
  connectingShowdown: {
    fr: "Préparation du combat...",
    en: "Preparing battle...",
  },
  battleStarted: {
    fr: "En combat",
    en: "In battle",
  },
  turnBanner: {
    fr: "— Tour {n} —",
    en: "— Turn {n} —",
  },
  sendsOutPlayer: {
    fr: "Vous envoyez {name} !",
    en: "You sent out {name}!",
  },
  sendsOutEnemy: {
    fr: "{trainer} envoie {name} !",
    en: "{trainer} sent out {name}!",
  },
  usedMove: {
    fr: "{name} utilise {move} !",
    en: "{name} used {move}!",
  },
  superEffective: {
    fr: "C'est super efficace !",
    en: "It's super effective!",
  },
  notVeryEffective: {
    fr: "Ce n'est pas très efficace...",
    en: "It's not very effective...",
  },
  noEffect: {
    fr: "Cela n'affecte pas la cible...",
    en: "It doesn't affect the target...",
  },
  effSuper: {
    fr: "Super efficace",
    en: "Super effective",
  },
  effEffective: {
    fr: "Efficace",
    en: "Effective",
  },
  effResist: {
    fr: "Pas très efficace",
    en: "Not very effective",
  },
  effImmune: {
    fr: "Sans effet",
    en: "No effect",
  },
  vsChallengerTag: {
    fr: "DÉFI DU JOUR",
    en: "DAILY CHALLENGE",
  },
  vsVictoryTag: {
    fr: "DÉFI REMPORTÉ",
    en: "CHALLENGE CLEARED",
  },
  vsDefeatTag: {
    fr: "DÉFI ÉCHOUÉ",
    en: "CHALLENGE FAILED",
  },
  vsPvpVictoryTag: {
    fr: "DUEL REMPORTÉ",
    en: "DUEL VICTORY",
  },
  vsPvpDefeatTag: {
    fr: "DUEL PERDU",
    en: "DUEL DEFEAT",
  },
  critHit: {
    fr: "Coup critique !",
    en: "A critical hit!",
  },
  missed: {
    fr: "L'attaque a échoué !",
    en: "The attack missed!",
  },
  fainted: {
    fr: "{name} est K.O. !",
    en: "{name} fainted!",
  },
  statusInflicted: {
    fr: "Statut : {status}",
    en: "Status: {status}",
  },
  statBoosted: {
    fr: "{name} : {stat} +{n}",
    en: "{name}: {stat} +{n}",
  },
  statLowered: {
    fr: "{name} : {stat} -{n}",
    en: "{name}: {stat} -{n}",
  },
  healed: {
    fr: "{name} récupère des PV !",
    en: "{name} restored HP!",
  },
  winLog: {
    fr: "Victoire !",
    en: "You won the battle!",
  },
  loseLog: {
    fr: "Défaite...",
    en: "You lost the battle...",
  },
  masterBall: { fr: "Master Ball", en: "Master Ball" },
  hyperBall: { fr: "Hyper Ball", en: "Ultra Ball" },
  pokeBall: { fr: "Poké Ball", en: "Poké Ball" },
  emptyBall: { fr: "Non réussi", en: "Not cleared" },
  attemptCount: {
    fr: "{n} essai(s)",
    en: "{n} attempt(s)",
  },
  // Sections & Online Presence
  navCalendar: {
    fr: "Calendrier",
    en: "Calendar",
  },
  navDuels: {
    fr: "Duels",
    en: "Duels",
  },
  onlineTooltip: {
    fr: "{n} joueur(s) connecté(s) en temps réel",
    en: "{n} player(s) online right now",
  },
  // Accounts & Profile
  signInBtn: {
    fr: "Connexion",
    en: "Sign In",
  },
  signInTitle: {
    fr: "Connexion au compte",
    en: "Sign In",
  },
  signInDesc: {
    fr: "Connecte-toi via Discord ou Google pour sauvegarder ta progression, personnaliser ton dresseur et lancer des duels.",
    en: "Sign in with Discord or Google to save your progress per account, customize your character, and play Duels.",
  },
  signInRequiredTitle: {
    fr: "Compte requis",
    en: "Account Required",
  },
  signInRequiredDesc: {
    fr: "Toute ta progression et tes choix sont liés à ton compte. Connecte-toi avec Discord ou Google pour jouer !",
    en: "All your progress and draft picks are stored per account. Sign in with Discord or Google to play!",
  },
  continueDiscord: {
    fr: "Continuer avec Discord",
    en: "Continue with Discord",
  },
  continueGoogle: {
    fr: "Continuer avec Google",
    en: "Continue with Google",
  },
  oauthNotConfigured: {
    fr: "La connexion {provider} n'est pas configurée sur ce serveur.",
    en: "{provider} sign-in is not configured on this server.",
  },
  authErrorCancelled: {
    fr: "Connexion annulée.",
    en: "Sign-in was cancelled.",
  },
  authErrorState: {
    fr: "Session de connexion expirée ou invalide. Réessaie.",
    en: "Sign-in session expired or invalid. Please try again.",
  },
  authErrorFailed: {
    fr: "La connexion a échoué. Vérifie ta configuration OAuth et réessaie.",
    en: "Sign-in failed. Please try again.",
  },
  devAuthHint: {
    fr: "Mode local : entre un identifiant simulé (ex. Sacha, Ondine...) pour tester plusieurs comptes en local.",
    en: "Local dev mode: enter a simulated handle (e.g. Ash, Misty...) to test multiple accounts locally.",
  },
  devHandlePlaceholder: {
    fr: "Identifiant de compte (ex. sacha)",
    en: "Account handle (e.g. ash)",
  },
  profileTitle: {
    fr: "Mon Profil",
    en: "My Profile",
  },
  profileSetupTitle: {
    fr: "Choisis ton pseudo & ton apparence",
    en: "Choose Your Username & Character",
  },
  uniqueIdLabel: {
    fr: "ID unique",
    en: "Unique ID",
  },
  usernameLabel: {
    fr: "Pseudo unique (3-20 car.)",
    en: "Unique Username (3-20 chars)",
  },
  usernamePlaceholder: {
    fr: "Ex. Red_Master",
    en: "e.g. Red_Master",
  },
  avatarPickerLabel: {
    fr: "Apparence du personnage",
    en: "Character Appearance",
  },
  avatarSearchPlaceholder: {
    fr: "Rechercher un dresseur (Cynthia, Pierre, Red...)",
    en: "Search trainer (Cynthia, Brock, Red...)",
  },
  saveProfileBtn: {
    fr: "Enregistrer",
    en: "Save Profile",
  },
  logoutBtn: {
    fr: "Déconnexion",
    en: "Sign Out",
  },
  // Duels
  duelsTitle: {
    fr: "Arène de Duels",
    en: "Duel Arena",
  },
  duelsDesc: {
    fr: "Modes Starters, Enchères ou Aléatoire, règles personnalisables (2v2, 1v1, 3v3, Bo3) et spectateurs.",
    en: "Starters, Auction or Random modes, customizable rules (2v2, 1v1, 3v3, Bo3) and spectators.",
  },
  createPublicDuel: {
    fr: "Créer un duel public",
    en: "Create Public Duel",
  },
  createPrivateDuel: {
    fr: "Créer une salle privée",
    en: "Create Private Room",
  },
  joinByCodeLabel: {
    fr: "Rejoindre avec un code",
    en: "Join by Room Code",
  },
  joinBtn: {
    fr: "Rejoindre",
    en: "Join",
  },
  openRoomsTitle: {
    fr: "Salles en attente",
    en: "Open Duel Rooms",
  },
  noOpenRooms: {
    fr: "Aucune salle publique en attente. Crée-en une !",
    en: "No open public rooms right now. Create one!",
  },
  waitingOpponentTitle: {
    fr: "En attente d'un adversaire...",
    en: "Waiting for an opponent...",
  },
  roomCodeLabel: {
    fr: "Code de la salle",
    en: "Room Code",
  },
  copyCodeBtn: {
    fr: "Copier",
    en: "Copy",
  },
  copiedCodeBtn: {
    fr: "Copié !",
    en: "Copied!",
  },
  leaveRoomBtn: {
    fr: "Quitter la salle",
    en: "Leave Room",
  },
  duelRoundHeader: {
    fr: "Manche {cur} / {total}",
    en: "Round {cur} / {total}",
  },
  duelYourTurn: {
    fr: "À TOI DE CHOISIR ! Choisis ton Pokémon #{n}.",
    en: "YOUR TURN! Pick your Pokémon #{n}.",
  },
  duelWatchingTurn: {
    fr: "{name} réfléchit pour son Pokémon #{n}... Tu vois les indices ET les réponses !",
    en: "{name} is picking Pokémon #{n}... You can see both the clues AND the answers!",
  },
  duelRevealTurn: {
    fr: "{name} a choisi {mon} !",
    en: "{name} chose {mon}!",
  },
  duelSpectatorAnswerTag: {
    fr: "RÉPONSE VISIBLE",
    en: "SPOILER VIEW",
  },
  duelModeEgg: {
    fr: "Couleurs d'Œuf",
    en: "Egg Colors",
  },
  duelModeDesc: {
    fr: "Description Pokédex",
    en: "Pokédex Entry",
  },
  duelModeCry: {
    fr: "Cri Pokémon",
    en: "Pokémon Cry",
  },
  duelModeMoveset: {
    fr: "Moveset",
    en: "Moveset",
  },
  duelModeAbility: {
    fr: "Talent",
    en: "Ability",
  },
  clueAbilitySingular: {
    fr: "Talent",
    en: "Ability",
  },
  clueAbilityPlural: {
    fr: "Talents",
    en: "Abilities",
  },
  duelBuilderTitle: {
    fr: "Préparation Duo 2v2 (6 Pokémon)",
    en: "2v2 Doubles Team Builder (6 Pokémon)",
  },
  duelBuilderSub: {
    fr: "Les positions #1 et #2 sont tes deux Leads en combat Duo. Choisis tes kits puis clique sur Prêt !",
    en: "Slots #1 and #2 are your two Doubles Leads. Equip your kits and click Ready!",
  },
  duelReadyBtn: {
    fr: "Prêt pour le combat !",
    en: "Ready for Battle!",
  },
  duelCancelReadyBtn: {
    fr: "Annuler Prêt",
    en: "Cancel Ready",
  },
  duelWaitingOppReady: {
    fr: "Prêt ! En attente de {name}...",
    en: "Ready! Waiting for {name}...",
  },
  duelOppReadyBadge: {
    fr: "{name} est PRÊT !",
    en: "{name} is READY!",
  },
  duelOppBuildingBadge: {
    fr: "{name} prépare son équipe...",
    en: "{name} is building their team...",
  },
  posLead1: {
    fr: "Lead 1",
    en: "Lead 1",
  },
  posLead2: {
    fr: "Lead 2",
    en: "Lead 2",
  },
  backToDuels: {
    fr: "Retour aux Duels",
    en: "Back to Duels",
  },
  // Doubles Battle UI & Opponent Tracker
  oppRosterLabel: {
    fr: "Équipe adverse",
    en: "Opponent Team",
  },
  unrevealedMon: {
    fr: "Non révélé",
    en: "Unrevealed",
  },
  doublesSlotPrompt: {
    fr: "Action pour {name} ({cur}/{total})",
    en: "Choose action for {name} ({cur}/{total})",
  },
  chooseTargetPrompt: {
    fr: "Choisis la cible de {move} :",
    en: "Choose target for {move}:",
  },
  targetEnemy: {
    fr: "Adversaire",
    en: "Foe",
  },
  targetAlly: {
    fr: "Allié",
    en: "Ally",
  },
  backSlotBtn: {
    fr: "< Précédent",
    en: "< Back",
  },
  waitingPvpStart: {
    fr: "Connexion à l'adversaire...",
    en: "Connecting to opponent...",
  },
  waitingPvpTurn: {
    fr: "En attente de l'action adverse...",
    en: "Waiting for opponent's move...",
  },
  // Room Custom Rules, Bo3, Shared BGM, Timer & Invite Link
  inviteLinkLabel: {
    fr: "Lien d'invitation cliquable",
    en: "Shareable Invite Link",
  },
  clickCodeToCopyLink: {
    fr: "Cliquer sur le code pour copier le lien",
    en: "Click code to copy invite link",
  },
  copyLinkBtn: {
    fr: "Copier le lien",
    en: "Copy Link",
  },
  copiedLinkBtn: {
    fr: "Lien copié !",
    en: "Link Copied!",
  },
  roomRulesTitle: {
    fr: "Règles de la salle",
    en: "Room Rules",
  },
  ruleFormatLabel: {
    fr: "Format de combat",
    en: "Battle Format",
  },
  ruleFormatDoubles: {
    fr: "2v2 Duo (6v6)",
    en: "2v2 Doubles (6v6)",
  },
  ruleFormatSingles: {
    fr: "1v1 Solo (6v6)",
    en: "1v1 Singles (6v6)",
  },
  ruleFormatBss3v3: {
    fr: "Battle Stadium Solo (3v3)",
    en: "Battle Stadium Singles (3v3)",
  },
  ruleSeriesLabel: {
    fr: "Format de match",
    en: "Match Series",
  },
  ruleBo1: {
    fr: "1 manche (Bo1)",
    en: "Single Game (Bo1)",
  },
  ruleBo3: {
    fr: "Best of 3 (Bo3)",
    en: "Best of 3 (Bo3)",
  },
  ruleDraftModeLabel: {
    fr: "Type d'indice",
    en: "Clue Type",
  },
  ruleDraftRandom: {
    fr: "Aléatoire",
    en: "Random",
  },
  ruleBgmLabel: {
    fr: "Musique de combat",
    en: "Battle Music",
  },
  ruleBgmRandom: {
    fr: "Aléatoire",
    en: "Random",
  },
  ruleTimerLabel: {
    fr: "Timer par tour",
    en: "Turn Timer",
  },
  ruleTimerOff: {
    fr: "Désactivé",
    en: "Off",
  },
  startDuelBtn: {
    fr: "Lancer le duel",
    en: "Start Duel",
  },
  waitingHostStart: {
    fr: "En attente que l'hôte lance le duel...",
    en: "Waiting for host to start the duel...",
  },
  hostOnlyRulesHint: {
    fr: "Seul l'hôte peut modifier les règles.",
    en: "Only the host can modify the rules.",
  },
  duelBuilderSinglesSub: {
    fr: "La position #1 est ton Lead en 1v1. Choisis tes kits puis clique sur Prêt !",
    en: "Slot #1 is your 1v1 Lead. Equip your kits and click Ready!",
  },
  bo3GameLabel: {
    fr: "Manche Bo3 #{n}",
    en: "Bo3 Game #{n}",
  },
  nextBo3GameBtn: {
    fr: "Manche suivante (Bo3)",
    en: "Next Game (Bo3)",
  },
  duelMatchWon: {
    fr: "{name} remporte le duel !",
    en: "{name} wins the duel!",
  },
  rematchBtn: {
    fr: "Revanche (retour salle)",
    en: "Rematch (back to room)",
  },
  activateTimerBtn: {
    fr: "Activer Timer",
    en: "Start Timer",
  },
  timerActiveLabel: {
    fr: "Timer",
    en: "Timer",
  },
  spectateBtn: {
    fr: "Spectateur",
    en: "Spectate",
  },
  spectatorsTitle: {
    fr: "Spectateurs",
    en: "Spectators",
  },
  spectatorBadge: {
    fr: "SPECTATEUR",
    en: "SPECTATOR",
  },
  kickBtn: {
    fr: "Exclure",
    en: "Kick",
  },
  switchToSpectatorBtn: {
    fr: "Passer spectateur",
    en: "Switch to Spectator",
  },
  takePlayerSeatBtn: {
    fr: "Rejoindre comme J2",
    en: "Take Player 2 Seat",
  },
  spectatingTeamBuild: {
    fr: "Les joueurs préparent leurs équipes et leurs kits...",
    en: "Players are building their teams and picking kits...",
  },
  spectatingBattle: {
    fr: "Combat en cours entre {p1} et {p2} !",
    en: "Battle in progress between {p1} and {p2}!",
  },
  roomStatusInProgress: {
    fr: "En cours",
    en: "In Progress",
  },
  roomStatusWaiting: {
    fr: "En attente",
    en: "Open",
  },
  roomVisibilityPublic: {
    fr: "Publique",
    en: "Public",
  },
  roomVisibilityPrivate: {
    fr: "Privée",
    en: "Private",
  },
  hostTag: {
    fr: "J1 · Hôte",
    en: "P1 · Host",
  },
  playerTwoTag: {
    fr: "J2 · Adversaire",
    en: "P2 · Challenger",
  },
  ashFormBadge: {
    fr: "Synergie",
    en: "Battle Bond",
  },
  formeChangedLog: {
    fr: "{name} change de forme ({forme}) !",
    en: "{name} transformed into {forme}!",
  },
  duelBuilderBssTitle: {
    fr: "Préparation Battle Stadium Solo (3 Pokémon)",
    en: "Battle Stadium Singles Builder (3 Pokémon)",
  },
  // Auction ("Enchères") Mode
  ruleAcquisitionLabel: {
    fr: "Mode de sélection",
    en: "Selection Mode",
  },
  ruleModeDraft: {
    fr: "Starters",
    en: "Starters",
  },
  ruleModeAuction: {
    fr: "Enchères",
    en: "Auction",
  },
  ruleModeRandom: {
    fr: "Aléatoire",
    en: "Random",
  },
  ruleModeDraftHint: {
    fr: "Draft à l'aveugle · 3 choix par tour",
    en: "Blind draft · 3 choices per turn",
  },
  ruleModeAuctionHint: {
    fr: "Enchères à l'aveugle · budget 10 000 P$",
    en: "Blind auctions · 10,000 P$ budget",
  },
  ruleModeRandomHint: {
    fr: "Équipes 100 % aléatoires · direct au Team Builder",
    en: "100% random teams · straight to Team Builder",
  },
  ruleClueTypeLabel: {
    fr: "Type d'indice",
    en: "Clue Type",
  },
  auctionLotHeader: {
    fr: "Lot {cur} / {total}",
    en: "Lot {cur} / {total}",
  },
  auctionOpeningBanner: {
    fr: "Mise de départ forcée ({amount} P$) par {name}.",
    en: "Forced opening bid ({amount} P$) by {name}.",
  },
  auctionYourTurnBid: {
    fr: "À toi d'enchérir ! Enchère actuelle : {amount} P$ ({leader}). Surenchéris ou passe !",
    en: "Your turn to bid! Current bid: {amount} P$ ({leader}). Raise or pass!",
  },
  auctionWaitingBid: {
    fr: "{name} réfléchit pour surenchérir sur {amount} P$ ({leader})...",
    en: "{name} is deciding whether to outbid {amount} P$ ({leader})...",
  },
  auctionSoldBanner: {
    fr: "ADJUGÉ ! {name} remporte {mon} pour {amount} P$ !",
    en: "SOLD! {name} wins {mon} for {amount} P$!",
  },
  auctionCurrentBidLabel: {
    fr: "Enchère actuelle",
    en: "Current Bid",
  },
  auctionLeadingBy: {
    fr: "Meneur : {name}",
    en: "Leader: {name}",
  },
  auctionMaxBidHint: {
    fr: "Mise max : {max} P$ (réserve : {min} P$/slot restant)",
    en: "Max bid: {max} P$ (reserve: {min} P$/empty slot)",
  },
  auctionBidBtn: {
    fr: "Enchérir",
    en: "Bid",
  },
  auctionPassBtn: {
    fr: "Passer",
    en: "Pass",
  },
  auctionNextLotBtn: {
    fr: "Lot suivant",
    en: "Next Lot",
  },
  auctionSoldBadge: {
    fr: "ADJUGÉ · {amount} P$",
    en: "SOLD · {amount} P$",
  },
  auctionForcedTag: {
    fr: "Mise départ",
    en: "Opening",
  },
};

export function t(key: string, vars?: Record<string, string | number>): string {
  const entry = UI_STRINGS[key];
  let str = entry ? entry[currentLang] : key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    }
  }
  return str;
}

export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat(currentLang === "fr" ? "fr-FR" : "en-US", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
  }).format(dt);
}
