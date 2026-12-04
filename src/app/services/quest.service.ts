import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Subject, Subscription } from 'rxjs';
import { StorageService } from './storage.service';
import { KillService } from './kill.service';
import { MAP_REGISTRY } from '../scenes/gamescene/map-config';
import { PlayerStateService } from './player-state.service';
import { RunProgressService } from './run-progress.service';
import { UnlockService } from './unlock.service';
import { InventoryItem, InventoryService } from './inventory.service';
import { GameSettingsService } from './game-settings.service';
import { CityBuildService } from './city-build.service';
import { GatheringEquipmentService } from './gathering-equipment.service';
import { RECIPE_IRON_PICKAXE_FLAG, RECIPE_STARTER_GEAR_FLAG } from './workbench.service';
import { EquipmentService } from './equipment.service';
import { ForgeService } from './forge.service';
import { TalentService, TALENT_TREES } from './talent.service';
import { CharacterStatsService } from './character-stats.service';
import { HudSkillSlotsService } from './hud-skill-slots.service';
import { ITEM_CATALOG, hydrateItem } from '../physics/griddrops';

// Sistema de misiones.
//
// A diferencia de los logros (que derivan su progreso en vivo de contadores
// acumulativos), una misión cuenta su progreso DESDE QUE EMPIEZA: no se
// autocompleta con bajas previas. Por eso el progreso se incrementa con cada
// evento real (KillService.killDetail$) y se persiste por personaje.
//
// Estados:
//   - DISPONIBLE: progreso < objetivo (en curso)
//   - RECLAMABLE: progreso >= objetivo pero aún NO cobrada (sigue en Disponibles
//     con un botón "Completar"). Al llegar al objetivo NO se autocompleta. (Sin
//     punto de aviso: se quitó a petición — no se avisa en el nombre ni en la pestaña.)
//   - COMPLETADA: el jugador pulsó "Completar" → recompensa entregada.
// Ortogonal a esos: una misión no completada puede estar ACTIVA (fijada). Las
// activas se muestran en el rastreador del HUD (arriba-izquierda); máximo 5.
// Activar es solo fijar en el HUD: el progreso cuenta igual estés o no activa.
//
// Para añadir tipos nuevos de misión: extender QuestObjective con un nuevo
// 'type', cubrirlo en matchesKill() y enganchar la fuente del evento en el
// constructor (igual que killDetail$ para 'kill').

/** Objetivo de una misión. Discriminado por `type` para crecer con más clases. */
export type QuestObjective =
  | KillObjective
  | StarsObjective
  | OpenPortalObjective
  | CollectObjective
  | BuildObjective
  | EquipObjective
  | TalkObjective
  | LevelTalentObjective
  | ForgeBarObjective;
// Futuro: | { type: 'reachLevel'; goal: number }
//         | { type: 'collectItem'; itemId: string; goal: number }
//         | { type: 'spendCoins'; goal: number } ...

/** Matar enemigos. Filtra por familia (prefijo del tipo) o por tipos exactos.
 *  Sin filtro → cuenta cualquier baja. */
export interface KillObjective {
  type: 'kill';
  goal: number;
  family?: string;        // ej. 'slime' casa slime1, slime2, slime1_elite…
  enemyTypes?: string[];  // tipos exactos (tiene prioridad sobre family)
}

/** Acumular estrellas (moneda de exploración del Modo Mundo). El progreso sigue el
 *  balance de estrellas del jugador (nunca baja aunque las gaste). */
export interface StarsObjective {
  type: 'stars';
  goal: number;
}

/** Abrir un portal sellado (marca su flag en UnlockService al pagar su coste en
 *  materiales). El progreso es binario: 0 hasta abrirlo, `goal` (1) al abrirlo. Se
 *  cumple RETROACTIVAMENTE: da igual cuándo recojas los materiales o si abres el
 *  portal antes de aceptar la misión, cuenta igual (sigue el estado del flag). */
export interface OpenPortalObjective {
  type: 'openPortal';
  goal: number;   // siempre 1
  flag: string;   // flag de UnlockService que se marca al abrir el portal
}

/** Recoger materiales (tener N de cada item en el inventario). El progreso = cuántos de
 *  los `items` están ya al completo; goal = items.length (todos). RETROACTIVO: sigue el
 *  inventario actual, así que lo recogido antes de aceptar la misión cuenta igual. */
export interface CollectObjective {
  type: 'collect';
  goal: number;   // = items.length
  items: { name: string; qty: number }[];
  /** true → al COBRARLA se entregan (y se gastan) los materiales. Si para entonces ya
   *  no los tienes (el progreso es pegajoso), se cobra lo que haya y la misión se
   *  completa igual: ya estaba ganada. */
  consume?: boolean;
}

/** Levantar un edificio en Asgard (sistema de construcción). El progreso es binario:
 *  0 hasta construirlo, `goal` (1) al colocarlo. NO es retroactivo: cuenta solo lo que
 *  coloca ESTE personaje mientras la misión le toca (evento de colocación + prerequisito
 *  cumplido). La ciudad es compartida entre personajes, así que mirar `isBuilt()` al
 *  cargar le regalaría la misión a todo personaje nuevo. Pegajoso: borrar el edificio
 *  después no descompleta la misión (el progreso ya quedó guardado). */
export interface BuildObjective {
  type: 'build';
  goal: number;        // siempre 1
  buildType: string;   // `type` en BUILDABLES (city-build.service), p.ej. 'workbench'
  /** true → si el edificio YA está levantado cuando la misión se ofrece, sale ya
   *  cumplida (p.ej. la forja del acto 2, que se puede construir antes de cogerla). */
  retroactive?: boolean;
}

/** Fundir en la forja una barra concreta (vale cualquier rareza: 'Barra de Bronce' o
 *  'Barra de Bronce superior'). Progreso = barras fundidas desde que se ofrece. */
export interface ForgeBarObjective {
  type: 'forgeBar';
  goal: number;
  bar: string;   // nombre BASE de la barra (FORGE_BARS), p.ej. 'Barra de Bronce'
}

/** Tener EQUIPADO uno o varios items concretos (p.ej. una herramienta o un arma
 *  fabricadas en la mesa de trabajo). Vale cualquier slot: recolección (hacha/pico) o
 *  combate (arma, armadura…). Progreso = nº de items pedidos que llevas puestos a la
 *  vez (`goal` = nº de items). Solo cuenta con el prerequisito cobrado (si ya los
 *  llevabas puestos al llegar, cuentan al instante). Pegajoso: no baja al desequipar. */
export interface EquipObjective {
  type: 'equip';
  goal: number;         // = nº de items (1 con itemName)
  itemName?: string;    // un solo item (nombre en ITEM_CATALOG), p.ej. 'Hacha de Hierro'
  itemNames?: string[]; // varios items a la vez, p.ej. ['Daga Oxidada', 'Coraza de Marfil']
}

/** Hablar con un NPC concreto (p.ej. Kugo en 1-1). Progreso binario: 0 hasta hablarle
 *  con la misión ya ofrecida (prerequisito cobrado), `goal` (1) al hacerlo. Se cobra en
 *  el acto, en el diálogo de ese NPC (ver `onTalk` + talkToNpc en gamescene). */
export interface TalkObjective {
  type: 'talk';
  goal: number;   // siempre 1
  npc: string;    // nombre del NPC (CITY_NPCS / RECRUIT_NPCS de gamescene)
}

/** Subir de nivel Y gastar puntos de talento: dos pasos, goal 2. Paso 1 = llegar al
 *  nivel `level`; paso 2 = tener `level` puntos de talento gastados (el nodo central
 *  cuenta el del nivel 1, así que pide repartir los ganados al subir). Solo con el
 *  prerequisito cobrado; pegajoso (no baja). */
export interface LevelTalentObjective {
  type: 'levelTalent';
  goal: number;    // siempre 2
  level: number;   // nivel a alcanzar (y nº de puntos de talento que tener gastados)
}

/** Items que pide un objetivo 'equip' (itemName o itemNames). */
export function equipItemsOf(o: EquipObjective): string[] {
  return o.itemNames ?? (o.itemName ? [o.itemName] : []);
}

export interface QuestReward {
  coins?: number;
  exp?: number;
  /** Da la exp JUSTA para llegar a este nivel (lo que falte al cobrar; 0 si ya se tiene). */
  toLevel?: number;
  /** Hito del Modo Mundo que se otorga al cobrar (p.ej. 'sprint' = Impulso). */
  runMilestone?: string;
  /** Items que se meten en la mochila al cobrar (nombre en ITEM_CATALOG). Si no
   *  caben, caen al suelo del mapa (`addOrDropToWorld`). */
  items?: { name: string; qty: number }[];
}

export interface QuestDef {
  id: string;             // único, sin espacios
  /** Arco argumental. El arco 1 (onboarding de Mordekai) es SOLO del primer personaje de
   *  la cuenta (ver ARC1_OWNER_FLAG): el resto de personajes no lo ve ni lo hace. */
  arc?: number;
  name: string;
  desc: string;
  icon: string;           // ion-icon
  /** Etiqueta corta para el rastreador del HUD ("lo que hay que hacer").
   *  Si se omite, el HUD usa `name`. */
  track?: string;
  /** Rastreador del HUD en varias líneas (una por objetivo) en vez de `track`. En las
   *  misiones 'equip' van en el mismo orden que `itemNames`: cada línea lleva su ✓. */
  trackLines?: string[];
  objective: QuestObjective;
  reward?: QuestReward;
  /** Misión previa necesaria: hasta completarla, esta NO aparece (cadena de onboarding). */
  requires?: string;
  /** Diálogo (NPC) que sale al COBRARLA desde la ventana de equipo (que se cierra).
   *  `text` es una clave i18n. Lo dispara la ventana de equipo, no el claim en sí. */
  claimDialogue?: { speaker: string; text: string };
  /** NPC que ENCARGA la misión: su retrato (recortado de la hoja LPC) sale como avatar
   *  de la tarjeta en la ventana de misiones. Debe existir en NPC_PORTRAITS. */
  giver?: string;
  /** Flags (ámbito personaje) que se marcan cuando la misión pasa a estar DISPONIBLE
   *  (Mordekai la ofrece al cobrar la previa). P.ej. desbloquear una receta de la mesa
   *  de trabajo que hace falta para cumplirla. */
  startFlags?: string[];
  /** Se fija sola en el HUD en cuanto está ofrecida, sin hablar con nadie. Sirve sobre
   *  todo para la PRIMERA de la cadena (sin `requires`), que si no la tendría que dar un
   *  NPC: el juego arranca ya con un objetivo en pantalla. */
  autoStart?: boolean;
  /** Se cobra SOLA al cumplir el objetivo (sin «Entregar» ni volver al NPC): recompensa,
   *  siguiente misión fijada y, si tiene `claimDialogue`, lo dice su NPC (autoClaimed$).
   *  Es el onboarding sin tutorial: haces la cosa y el juego avanza. */
  autoClaim?: boolean;
}

/** Retrato de un NPC para la ventana de misiones: se recorta el frame idle de su hoja
 *  LPC (frames 64×64) por CSS. `cols` = columnas de la hoja; `frame` = índice del frame
 *  idle a mostrar (mismo que usa la escena para pintarlo quieto). */
export interface NpcPortrait { sheet: string; frame: number; cols: number; }

export const NPC_PORTRAITS: Record<string, NpcPortrait> = {
  // Mordekai: hoja LPC de 24 columnas, idle = frame 240 (ver CITY_NPCS en gamescene).
  Mordekai: { sheet: 'assets/sprites/players/mordekai.png', frame: 240, cols: 24 },
  // Kugo: hoja LPC de 13 columnas (body-config), idle mirando abajo = frame 312.
  Kugo: { sheet: 'assets/sprites/player/character/body/kugo.png', frame: 312, cols: 13 },
};

/** Prefijo del flag de CUENTA que marca qué personaje hace el arco 1: `arc1.owner.<charId>`.
 *  Lo reclama el primer personaje que se carga sin que haya dueño (en una cuenta nueva,
 *  el primero que se crea). Viaja con los flags globales (global_data.account). */
export const ARC1_OWNER_FLAG = 'arc1.owner.';

/** Máximo de misiones activas (fijadas en el HUD) a la vez. */
export const MAX_ACTIVE_QUESTS = 5;

// ── Catálogo de misiones ──────────────────────────────────────────────────────
// El orden aquí es el orden de presentación.

// Los textos (name/desc/track) son CLAVES i18n: se traducen al mostrarlos con el
// pipe `| translate` (equipment quest panel, HUD tracker). Ver QUESTS.* en los json.
/** Materiales de la primera misión. Compartidos por las dos cadenas; lo que cambia
 *  es si se ENTREGAN al cobrarla (ver `consume` más abajo). */
/** Flag (personaje) del refugio de 1-1 reconstruido. Lo marca la ventana de las ruinas al
 *  pagar su coste; la escena lo lee para pintar el refugio en vez de las ruinas. */
export const REFUGIO_FLAG = 'refugio.1-1.built';
/** Coste de reconstruir el refugio (lo entrega la ventana flotante de las ruinas). */
export const REFUGIO_COST = [{ name: 'Madera', qty: 1 }, { name: 'Piedra', qty: 1 }];

const MATERIALES_INICIALES = [{ name: 'Piedra', qty: 5 }, { name: 'Madera', qty: 5 }];

export const QUESTS: QuestDef[] = [
  {
    // PRIMERA misión de todas (Mordekai): recoge 5 Piedra + 5 Madera del suelo de Asgard.
    // Se cumple al TENER ambos en el inventario (retroactivo: cuenta lo ya recogido).
    id: 'recoge_materiales',
    arc: 1,
    name: 'QUESTS.RECOGE_MATERIALES.NAME',
    desc: 'QUESTS.RECOGE_MATERIALES.DESC',
    icon: 'cube-outline',
    track: 'QUESTS.RECOGE_MATERIALES.TRACK',
    // Cadena CON exploración: NO se entregan. El jugador los necesita después para
    // abrir el portal sellado de Asgard (ver `unlockCost` en map-config).
    objective: { type: 'collect', goal: 2, items: MATERIALES_INICIALES },
    reward: { exp: 10, items: [{ name: 'Mesa de trabajo', qty: 1 }] },
    giver: 'Mordekai',
    claimDialogue: { speaker: 'Mordekai', text: 'NPC.MORDEKAI_COLLECT_CLAIM' },
  },
  {
    id: 'primeras_estrellas',
    arc: 1,
    name: 'QUESTS.PRIMERAS_ESTRELLAS.NAME',
    desc: 'QUESTS.PRIMERAS_ESTRELLAS.DESC',
    icon: 'star-outline',
    track: 'QUESTS.PRIMERAS_ESTRELLAS.TRACK',
    objective: { type: 'stars', goal: 100 },
    // El Impulso ya NO se otorga aquí: se compra con estrellas
    // en el panel de mejoras del run (hito 'sprint', 10★).
    reward: { exp: 10 },
    requires: 'recoge_materiales',   // sigue a la misión de recoger materiales
    giver: 'Mordekai',
    // Al cobrarla en la ventana de equipo: se cierra y Mordekai suelta el hint de la rata.
    claimDialogue: { speaker: 'Mordekai', text: 'NPC.MORDEKAI_CLAIM1' },
  },
  {
    id: 'mata_rata',
    arc: 1,
    name: 'QUESTS.MATA_RATA.NAME',
    desc: 'QUESTS.MATA_RATA.DESC',
    icon: 'skull-outline',
    track: 'QUESTS.MATA_RATA.TRACK',
    objective: { type: 'kill', family: 'rats', goal: 1 },
    reward: { exp: 10 },
    giver: 'Mordekai',
    requires: 'primeras_estrellas',   // aparece solo tras cobrar la de la estrella
    claimDialogue: { speaker: 'Mordekai', text: 'NPC.MORDEKAI_CLAIM2' },
  },
];

/** Cadena SIN Modo Exploración (ajuste skipExploration). Solo conserva la primera misión
 *  (mismo id → comparte progreso); su diálogo de cobro manda a 1-1 en vez de a explorar. */
export const QUESTS_NO_EXPLORATION: QuestDef[] = [
  // ── Arranque SIN tutorial (minutos 0-3): pelear primero, menús después ───────
  // Las cuatro se fijan y se cobran SOLAS (autoStart/autoClaim): nadie explica nada, la
  // interfaz va apareciendo cuando hace falta (mochila al caer la daga, talentos al
  // subir de nivel, auto-ataque tras la primera cacería).
  {
    // Nada más aparecer: slimes en Asgard (ver `questSpawns` del mapa 'hogar', que duran
    // hasta cobrar la misión de nivel). Tres bajas a puñetazos → cae la daga.
    id: 'intro_slimes',
    arc: 1,
    name: 'QUESTS.INTRO_SLIMES.NAME',
    desc: 'QUESTS.INTRO_SLIMES.DESC',
    icon: 'skull-outline',
    track: 'QUESTS.INTRO_SLIMES.TRACK',
    // 5 bajas (6 de EXP cada una en Asgard = 30) + 100 de recompensa → nivel 2 seguro
    // (hacen falta 100). Al cobrarla dejan de salir slimes en Asgard (questSpawns de 'hogar').
    objective: { type: 'kill', family: 'slime', goal: 5 },
    reward: { exp: 100, coins: 25, items: [{ name: 'Daga Oxidada', qty: 1 }] },
    giver: 'Mordekai',
    autoStart: true,
    autoClaim: true,
    claimDialogue: { speaker: 'Mordekai', text: 'NPC.MORDEKAI_INTRO_SLIMES_CLAIM' },
  },
  {
    // La daga está en la mochila: el botón de la mochila aparece brillando y la daga
    // brilla dentro (guía de las misiones 'equip'). Equiparla la cobra.
    id: 'intro_equipar',
    arc: 1,
    name: 'QUESTS.INTRO_EQUIPAR.NAME',
    desc: 'QUESTS.INTRO_EQUIPAR.DESC',
    icon: 'shield-half-outline',
    track: 'QUESTS.INTRO_EQUIPAR.TRACK',
    objective: { type: 'equip', goal: 1, itemName: 'Daga Oxidada' },
    reward: { exp: 30 },
    requires: 'intro_slimes',
    giver: 'Mordekai',
    autoClaim: true,
  },
  {
    // Nivel 2 (llega con la recompensa de 'intro_slimes') y gastar el
    // punto de talento (el Perfil brilla). Se cobra sola y EN SILENCIO (sin claimDialogue):
    // Mordekai no manda a nadie al bosque; sale el «!» sobre él y hay que hablarle. El
    // portal de Asgard a 1-1 sigue cerrado hasta que te DA 'caza_slimes'
    // (requiresQuestGiven en map-config). Dejan de salir slimes en Asgard.
    id: 'noexp_nivel_talento',
    arc: 1,
    name: 'QUESTS.NOEXP_NIVEL_TALENTO.NAME',
    desc: 'QUESTS.NOEXP_NIVEL_TALENTO.DESC',
    icon: 'trending-up-outline',
    track: 'QUESTS.NOEXP_NIVEL_TALENTO.TRACK',
    trackLines: ['QUESTS.NOEXP_NIVEL_TALENTO.TRACK_LEVEL', 'QUESTS.NOEXP_NIVEL_TALENTO.TRACK_TALENT'],
    objective: { type: 'levelTalent', goal: 2, level: 2 },
    reward: { coins: 25 },
    requires: 'intro_equipar',
    giver: 'Mordekai',
    autoClaim: true,
  },
  {
    // Primera cacería en 1-1. Al cobrarse aparece el AUTO-ATAQUE (feature
    // 'hud.autoAttack' en unlock-config): el momento «ah, es un idle».
    id: 'caza_slimes',
    arc: 1,
    name: 'QUESTS.CAZA_SLIMES.NAME',
    desc: 'QUESTS.CAZA_SLIMES.DESC',
    icon: 'skull-outline',
    track: 'QUESTS.CAZA_SLIMES.TRACK',
    objective: { type: 'kill', family: 'slime', goal: 10 },
    reward: { exp: 40, coins: 50 },
    requires: 'noexp_nivel_talento',
    giver: 'Mordekai',
    autoClaim: true,
    claimDialogue: { speaker: 'Kugo', text: 'NPC.KUGO_HUNT_CLAIM' },
  },
  {
    // Al cobrar la cacería sale el slime gigante (`questSpawns` de 1-1, enemigo
    // 'slime4_big'). Matarlo la cobra: suelta los PLANOS del banco de trabajo, que es lo
    // que te devuelve a Asgard (mochila y Construir brillan con sus guías).
    id: 'caza_elite',
    arc: 1,
    name: 'QUESTS.CAZA_ELITE.NAME',
    desc: 'QUESTS.CAZA_ELITE.DESC',
    icon: 'skull-outline',
    track: 'QUESTS.CAZA_ELITE.TRACK',
    objective: { type: 'kill', enemyTypes: ['slime4_big'], goal: 1 },
    reward: { exp: 60, coins: 100, items: [{ name: 'Mesa de trabajo', qty: 1 }] },
    requires: 'caza_slimes',
    giver: 'Mordekai',
    autoClaim: true,
    claimDialogue: { speaker: 'Kugo', text: 'NPC.KUGO_ELITE_CLAIM' },
  },
  // ── Después del primer combate: construir y fabricar (Mordekai, en Asgard) ───
  // Aquí NO está 'recoge_materiales' (entregarle 5+5 a Mordekai a cambio de los planos):
  // los planos los suelta el slime gigante, y la madera y la piedra se recogen porque
  // hacen falta para fabricar, no porque nadie las pida.
  {
    // Aprender los planos que da la misión anterior (botón "Aprender" en la ficha del
    // item) y levantar el banco con el botón Construir de Asgard.
    id: 'noexp_mesa_trabajo',
    arc: 1,
    name: 'QUESTS.NOEXP_MESA_TRABAJO.NAME',
    desc: 'QUESTS.NOEXP_MESA_TRABAJO.DESC',
    icon: 'hammer-outline',
    track: 'QUESTS.NOEXP_MESA_TRABAJO.TRACK',
    objective: { type: 'build', goal: 1, buildType: 'workbench' },
    reward: { exp: 10 },
    requires: 'caza_elite',
    giver: 'Mordekai',
    claimDialogue: { speaker: 'Mordekai', text: 'NPC.MORDEKAI_BENCH_CLAIM' },
  },
  {
    // UNA misión con dos objetivos: fabricar y equiparse el Hacha de Hierro (receta de
    // serie) Y el Pico de Hierro (su receta se desbloquea al ofrecerla, startFlags). Se
    // entrega hablando con Mordekai. Conserva el id 'noexp_pico' (antes iba tras la del
    // hacha): la de armas cuelga de él y ya está en las partidas guardadas, y quien ya
    // cobró la del hacha la encuentra ofrecida con el hacha contando.
    id: 'noexp_pico',
    arc: 1,
    name: 'QUESTS.NOEXP_HERRAMIENTAS.NAME',
    desc: 'QUESTS.NOEXP_HERRAMIENTAS.DESC',
    icon: 'hammer-outline',
    track: 'QUESTS.NOEXP_HERRAMIENTAS.TRACK',
    trackLines: ['QUESTS.NOEXP_HERRAMIENTAS.TRACK_AXE', 'QUESTS.NOEXP_HERRAMIENTAS.TRACK_PICK'],
    objective: { type: 'equip', goal: 2, itemNames: ['Hacha de Hierro', 'Pico de Hierro'] },
    reward: { exp: 10 },
    requires: 'noexp_mesa_trabajo',
    startFlags: [RECIPE_IRON_PICKAXE_FLAG],
    giver: 'Mordekai',
    claimDialogue: { speaker: 'Mordekai', text: 'NPC.MORDEKAI_PICK_CLAIM' },
  },
  {
    // Tras las herramientas, la armadura: fabricar y equiparse la coraza (la daga ya cayó
    // en el arranque). Al OFRECERLA se desbloquean las recetas de equipo básico en la mesa
    // de trabajo (startFlags). Se entrega hablando con Mordekai. Id 'noexp_armas': ya está
    // en las partidas guardadas y la tienda se desbloquea con él (unlock-config).
    id: 'noexp_armas',
    arc: 1,
    name: 'QUESTS.NOEXP_ARMAS.NAME',
    desc: 'QUESTS.NOEXP_ARMAS.DESC',
    icon: 'shield-half-outline',
    track: 'QUESTS.NOEXP_ARMAS.TRACK',
    objective: { type: 'equip', goal: 1, itemName: 'Coraza de Marfil' },
    reward: { exp: 40 },
    requires: 'noexp_pico',
    startFlags: [RECIPE_STARTER_GEAR_FLAG],
    giver: 'Mordekai',
    claimDialogue: { speaker: 'Mordekai', text: 'NPC.MORDEKAI_GEAR_CLAIM' },
  },
  {
    // Mordekai te manda a 1-1 a hablar con Kugo. Se cumple y se cobra en el propio
    // diálogo con Kugo (que sigue apareciendo en 1-1 mientras la misión esté pendiente,
    // aunque ya lo hayas reclutado). Al OFRECERSE (cobrar la de la coraza) los árboles y rocas
    // de Asgard dejan de reaparecer (ver HOGAR_NODES_STOP_QUEST en gamescene).
    id: 'noexp_kugo',
    arc: 1,
    name: 'QUESTS.NOEXP_KUGO.NAME',
    desc: 'QUESTS.NOEXP_KUGO.DESC',
    icon: 'chatbubbles-outline',
    track: 'QUESTS.NOEXP_KUGO.TRACK',
    objective: { type: 'talk', goal: 1, npc: 'Kugo' },
    reward: { exp: 10 },
    requires: 'noexp_armas',
    giver: 'Mordekai',
    claimDialogue: { speaker: 'Kugo', text: 'NPC.KUGO_QUEST_CLAIM' },
  },
  // ── Capítulo 2 (Kugo, en 1-1) ──────────────────────────────────────────────
  {
    // Kugo (arriba a la derecha de 1-1) pide reconstruir el refugio: las ruinas del lado
    // izquierdo del mapa piden 1 Madera + 1 Piedra (ventana flotante, como el portal
    // sellado). Al pagarlas se marca el flag del refugio → progreso 1 (retroactivo, sigue
    // el flag). Se entrega hablando con Kugo. El refugio ya levantado se ABRE (ventana).
    id: 'kugo_refugio',
    arc: 2,
    name: 'QUESTS.KUGO_REFUGIO.NAME',
    desc: 'QUESTS.KUGO_REFUGIO.DESC',
    icon: 'home-outline',
    track: 'QUESTS.KUGO_REFUGIO.TRACK',
    objective: { type: 'openPortal', goal: 1, flag: REFUGIO_FLAG },
    reward: { exp: 10 },
    requires: 'noexp_kugo',
    giver: 'Kugo',
    claimDialogue: { speaker: 'Kugo', text: 'NPC.KUGO_REFUGIO_CLAIM' },
  },
  {
    // Construir una forja en Asgard. Se desbloquea en la tienda del refugio (1 Ojo de
    // Slime → receta de la forja) y se construye gratis desde Construir (que brilla).
    // Retroactiva: si ya hay una forja levantada al ofrecerse, sale ya cumplida.
    id: 'kugo_forja',
    arc: 2,
    name: 'QUESTS.KUGO_FORJA.NAME',
    desc: 'QUESTS.KUGO_FORJA.DESC',
    icon: 'hammer-outline',
    track: 'QUESTS.KUGO_FORJA.TRACK',
    objective: { type: 'build', goal: 1, buildType: 'forge', retroactive: true },
    reward: { items: [{ name: 'Mineral de Bronce', qty: 2 }] },
    requires: 'kugo_refugio',
    giver: 'Kugo',
    claimDialogue: { speaker: 'Kugo', text: 'NPC.KUGO_FORJA_CLAIM' },
  },
  {
    // Fundir una barra de bronce en la forja (con los 2 minerales de la recompensa + madera).
    id: 'kugo_barra',
    arc: 2,
    name: 'QUESTS.KUGO_BARRA.NAME',
    desc: 'QUESTS.KUGO_BARRA.DESC',
    icon: 'flame-outline',
    track: 'QUESTS.KUGO_BARRA.TRACK',
    objective: { type: 'forgeBar', goal: 1, bar: 'Barra de Bronce' },
    reward: { exp: 10 },
    requires: 'kugo_forja',
    giver: 'Kugo',
    claimDialogue: { speaker: 'Kugo', text: 'NPC.KUGO_BARRA_CLAIM' },
  },
  {
    // Cierre del capítulo: que siempre quede un objetivo. Manda al siguiente mapa (1-2,
    // portal del fondo de 1-1) a por sus ratas; se entrega a Kugo.
    id: 'kugo_ratas',
    arc: 2,
    name: 'QUESTS.KUGO_RATAS.NAME',
    desc: 'QUESTS.KUGO_RATAS.DESC',
    icon: 'skull-outline',
    track: 'QUESTS.KUGO_RATAS.TRACK',
    objective: { type: 'kill', family: 'rats', goal: 15 },
    reward: { exp: 150, coins: 150 },
    requires: 'kugo_barra',
    giver: 'Kugo',
    claimDialogue: { speaker: 'Kugo', text: 'NPC.KUGO_RATAS_CLAIM' },
  },
];

export interface QuestSave {
  progress: Record<string, number>;
  completed: string[];
  active: string[];
}

const charKey = (id: string) => `quests_char_${id}`;

@Injectable({ providedIn: 'root' })
export class QuestService implements OnDestroy {

  /** Emite cada vez que se completa una misión (para el toast). */
  readonly completed$ = new Subject<QuestDef>();
  /** Emite en cualquier cambio de estado (progreso, completado, activación). */
  readonly changes$ = new Subject<void>();
  /** Emite cada misión `autoClaim` que se acaba de cobrar sola (la UI dice su
   *  `claimDialogue`, que en un cobro normal lo dice quien la cobra). */
  readonly autoClaimed$ = new Subject<QuestDef>();
  /** Lista de misiones activas (fijadas en el HUD). Para el rastreador. */
  readonly active$ = new BehaviorSubject<QuestDef[]>([]);

  private charId: string | null = null;
  /** ¿Este personaje hace el arco 1? Hasta resolverlo (resolveArc1Owner, tras cargar los
   *  flags) se da por hecho que sí. */
  private arc1Owner = true;
  private progress: Record<string, number> = {};
  private completedSet = new Set<string>();
  /** false mientras loadForChar lee el save: completedSet aún es el del personaje anterior. */
  private loaded = false;
  /** true cuando el personaje está cargado DEL TODO (flags incluidos, ver
   *  resolveArc1Owner): hasta entonces nada se cobra solo, porque cobrar da recompensa
   *  y marca flags que la carga de UnlockService pisaría. */
  private ready = false;
  private autoClaiming = false;
  /** Admin completando misiones: los cobros automáticos que provoque no sueltan su diálogo. */
  private adminRunning = false;
  private activeSet = new Set<string>();
  private killSub: Subscription;
  private starSub: Subscription;
  private portalSub: Subscription;
  private invSub: Subscription;
  private buildSub: Subscription;
  private equipSub: Subscription;
  private combatEquipSub: Subscription;
  private levelSub: Subscription;
  private talentSub: Subscription;
  private skipSub: Subscription;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private forge = inject(ForgeService);
  private forgeSub: Subscription;
  // Solo para el admin (completar la misión de nivel/talento haciendo el reparto).
  private charStats = inject(CharacterStatsService);
  private hudSlots = inject(HudSkillSlotsService);

  constructor(
    private storage: StorageService,
    private kills: KillService,
    private playerState: PlayerStateService,
    private runProgress: RunProgressService,
    private unlocks: UnlockService,
    private inventory: InventoryService,
    private gs: GameSettingsService,
    private cityBuild: CityBuildService,
    private gathering: GatheringEquipmentService,
    private equipment: EquipmentService,
    private talent: TalentService,
  ) {
    // Al cambiar "sin exploración" cambia la cadena entera: saneamos lo fijado y
    // re-enganchamos la que toca (ver syncChain).
    this.skipSub = this.gs.skipExploration$.subscribe(() => { this.syncChain(); this.notify(); });
    // Barras fundidas en la forja → misiones 'forgeBar'.
    this.forgeSub = this.forge.produced$.subscribe(bar => this.onForgeBar(bar));
    // Guía de Construir: brilla el edificio que pide la misión 'build' en curso.
    this.cityBuild.guideTypeResolver = () => this.pendingBuildType();
    // Desbloqueos que dependen de una misión ({ type: 'mission' } en unlock-config).
    this.unlocks.setMissionResolver(id => this.missionSatisfied(id));
    // killDetail$ solo emite en bajas reales (no en restoreCharKills), así una
    // misión recién cargada no se autocompleta ni dispara toasts al recargar.
    this.killSub = this.kills.killDetail$.subscribe(({ enemyType }) => {
      this.onKill(enemyType);
    });
    // Estrellas: el progreso sigue el balance actual (max, nunca baja). Las emisiones
    // previas a loadForChar no importan: loadForChar reemplaza `progress` desde el save.
    this.starSub = this.runProgress.stars$.subscribe(balance => this.onStarsBalance(balance));
    // Portales sellados: al marcarse su flag (abrirlos pagando materiales) UnlockService
    // emite changes$ → sincroniza el progreso de las misiones 'openPortal'.
    this.portalSub = this.unlocks.changes$.subscribe(() => this.onPortalFlags());
    // Inventario: al cambiar (recoger/gastar) sincroniza el progreso de las 'collect'.
    this.invSub = this.inventory.changes$.subscribe(() => this.onCollect());
    // Construcción: al colocar un edificio en Asgard sincroniza las misiones 'build'.
    this.buildSub = this.cityBuild.placed$.subscribe(() => this.onBuild());
    // Equipo de recolección: al equipar/cambiar sincroniza las misiones 'equip'.
    this.equipSub = this.gathering.changes$.subscribe(() => this.onEquip());
    // Equipo de combate (arma, armadura…): idem.
    this.combatEquipSub = this.equipment.changes$.subscribe(() => this.onEquip());
    // Nivel y árbol de talentos: sincronizan las misiones 'levelTalent'.
    this.levelSub = this.playerState.lvl$.subscribe(() => this.onLevelTalent());
    this.talentSub = this.talent.changes$.subscribe(() => this.onLevelTalent());
  }

  ngOnDestroy(): void {
    this.killSub?.unsubscribe();
    this.starSub?.unsubscribe();
    this.portalSub?.unsubscribe();
    this.invSub?.unsubscribe();
    this.buildSub?.unsubscribe();
    this.equipSub?.unsubscribe();
    this.combatEquipSub?.unsubscribe();
    this.levelSub?.unsubscribe();
    this.talentSub?.unsubscribe();
    this.skipSub?.unsubscribe();
    if (this.persistTimer) clearTimeout(this.persistTimer);
  }

  /** Definición de una misión por id (para consultarla desde la escena/NPCs). */
  byId(id: string): QuestDef | undefined {
    return this.list().find(q => q.id === id) ?? QUESTS.find(q => q.id === id);
  }

  // ── Ciclo de vida (SaveService) ─────────────────────────────────────────────

  async loadForChar(charId: string, override?: QuestSave): Promise<void> {
    this.charId = charId;
    this.loaded = false;
    this.ready = false;
    this.arc1Owner = true;   // se resuelve en resolveArc1Owner (SaveService, tras los flags)
    // override = datos restaurados del snapshot (nube). Si no, lee la clave local.
    const saved: QuestSave | null = override ?? await this.storage.get(charKey(charId));
    this.progress     = saved?.progress ? { ...saved.progress } : {};
    this.completedSet = new Set(saved?.completed ?? []);
    this.activeSet    = new Set(saved?.active ?? []);
    this.loaded = true;
    // Sanea: una completada no puede seguir activa (saves antiguos / coherencia)
    for (const id of [...this.activeSet]) if (this.completedSet.has(id)) this.activeSet.delete(id);
    this.backfillChain();
    // Sincroniza el progreso de estrellas con el balance actual (global de cuenta).
    this.onStarsBalance(this.runProgress.getStars());
    // Sincroniza el progreso de portales con los flags ya marcados (retroactivo al cargar).
    this.onPortalFlags();
    // Sincroniza el progreso de recogida con el inventario actual (retroactivo al cargar).
    this.onCollect();
    // La cadena puede haber cambiado desde el último guardado (toggle "sin exploración").
    this.syncChain();
    // Equipo actual: si ya llevas puesta la herramienta que pide una misión 'equip'.
    // (Los startFlags NO se marcan aquí: UnlockService carga sus flags DESPUÉS que las
    // misiones en SaveService.loadCharacter y los pisaría. Se marcan al cobrar la previa.)
    this.onEquip();
    // Nivel y talentos actuales (misiones 'levelTalent').
    this.onLevelTalent();
    // Calienta el cache de construcciones/recetas (idempotente) para que el panel
    // Construir y la ficha del item sepan desde el primer frame qué hay aprendido.
    await this.cityBuild.load();
    // Edificios que ya estaban levantados (misiones 'build' retroactivas, p.ej. la forja).
    this.onBuild(true);
    // Si vino del snapshot, sincroniza la clave local para que coincida.
    if (override) this.persistNow();
    this.notify();
  }

  /** Decide si este personaje hace el arco 1. Lo llama SaveService DESPUÉS de cargar los
   *  flags (UnlockService), porque el dueño es un flag de cuenta. Sin dueño aún → lo
   *  reclama este personaje. Si no es el dueño: el arco 1 desaparece para él, y se le dan
   *  de serie las recetas que esas misiones desbloquean (`startFlags`), para no dejarle
   *  la mesa de trabajo coja. */
  resolveArc1Owner(): void {
    if (!this.charId) return;
    const mine = ARC1_OWNER_FLAG + this.charId;
    const owners = this.unlocks.globalFlagsWithPrefix(ARC1_OWNER_FLAG);
    if (!owners.length) this.unlocks.setFlag(mine, 'global');
    this.arc1Owner = !owners.length || owners.includes(mine);
    if (!this.arc1Owner) {
      for (const q of [...QUESTS, ...QUESTS_NO_EXPLORATION]) {
        if (q.arc !== 1) continue;
        this.activeSet.delete(q.id);
        for (const f of q.startFlags ?? []) if (!this.unlocks.hasFlag(f)) this.unlocks.setFlag(f, 'char');
      }
      this.persistNow();
    } else {
      // Recetas de las misiones ya ofrecidas: normalmente se dan al cobrar la previa, pero
      // si la cadena cambia (p.ej. dos misiones fusionadas en una) una misión puede quedar
      // ofrecida sin haberlas dado. Aquí los flags ya están cargados; es idempotente.
      this.grantStartFlags();
    }
    this.ready = true;
    this.notify();
  }

  /** Estado serializable para el GameSnapshot (sube a la nube). */
  getSnapshot(): QuestSave {
    return {
      progress: { ...this.progress },
      completed: [...this.completedSet],
      active: [...this.activeSet],
    };
  }

  async clearAll(): Promise<void> {
    this.progress = {};
    this.completedSet.clear();
    this.activeSet.clear();
    if (this.persistTimer) { clearTimeout(this.persistTimer); this.persistTimer = null; }
    if (this.charId) await this.storage.set(charKey(this.charId), { progress: {}, completed: [], active: [] });
    this.notify();
  }

  // ── Consultas para la UI ────────────────────────────────────────────────────

  /** ¿Cumple el prerequisito? (sin `requires`, o su misión previa ya completada). */
  private prereqMet(q: QuestDef): boolean {
    return !q.requires || this.completedSet.has(q.requires);
  }

  /** Partidas anteriores a un cambio de cadena: si una misión está cobrada, todas las que
   *  hoy la preceden (`requires`, hacia atrás) cuentan como hechas, sin recompensa. Si no,
   *  al intercalar misiones nuevas al principio un personaje avanzado volvería a ver el
   *  arranque (y lo de después se le quedaría escondido tras una previa sin cobrar). */
  private backfillChain(): void {
    const chain = this.list();
    for (const q of chain) {
      if (!this.completedSet.has(q.id)) continue;
      let prev = q.requires;
      while (prev && !this.completedSet.has(prev)) {
        this.completedSet.add(prev);
        this.activeSet.delete(prev);
        prev = chain.find(d => d.id === prev)?.requires;
      }
    }
  }

  /** Saneado de la cadena vigente. El ajuste "sin exploración" puede cambiarse a mitad
   *  de partida, y entonces lo fijado en el HUD es de la OTRA cadena (p.ej. la misión de
   *  estrellas) y la sucesora de la nueva nunca se fijó, porque eso ocurre en `claim()`
   *  y el cobro ya pasó. Aquí: fuera lo que no pertenece a esta cadena, y dentro la
   *  siguiente cuyo prerequisito ya esté cobrado. */
  private syncChain(): void {
    const chain = this.list();
    let changed = false;

    for (const id of [...this.activeSet]) {
      const def = chain.find(q => q.id === id);
      // Fuera lo que no es de esta cadena y lo que aún no toca (su previa sin cobrar):
      // un personaje nuevo no puede arrancar con una misión encadenada ya fijada.
      if (!def || !this.prereqMet(def)) { this.activeSet.delete(id); changed = true; }
    }
    // NINGUNA misión se fija sola (ni las del arranque): todas las da su NPC al hablarle.

    if (changed) { this.notify(); this.persistNow(); }
  }

  /** Cadena vigente según el ajuste "sin exploración" (sin el arco 1 si este personaje
   *  no es su dueño). */
  private list(): QuestDef[] {
    const chain = this.gs.skipExploration ? QUESTS_NO_EXPLORATION : QUESTS;
    return this.arc1Owner ? chain : chain.filter(q => q.arc !== 1);
  }

  /** ¿La misión no pertenece a la cadena vigente? */
  isSkipped(def: QuestDef): boolean {
    return !this.list().some(q => q.id === def.id);
  }

  /** ¿Está desbloqueada la UI de misiones? Espejo de `missionsUnlocked` en la ventana
   *  de equipo: la pestaña de Misiones solo existe cuando Mordekai ya dio la primera
   *  ('recoge_materiales' activa o completada). Antes de eso NO debe encenderse el aviso
   *  (notif-dot), aunque el objetivo ya esté "reclamable" (p.ej. recoger materiales antes
   *  de hablar con Mordekai): el punto rojo apuntaría a una pestaña oculta sin nada que cobrar. */
  available(): QuestDef[] {
    return this.list().filter(q => !this.completedSet.has(q.id) && this.prereqMet(q));
  }

  /** ¿La misión `id` ya se le ha OFRECIDO a este personaje (es de la cadena vigente y
   *  su prerequisito está cobrado)? Sigue siendo true al completarla. */
  isOffered(id: string): boolean {
    const def = this.list().find(q => q.id === id);
    return !!def && this.prereqMet(def);
  }

  /** Misión 'talk' pendiente con este NPC (ofrecida y sin completar), o null. La escena
   *  la usa para seguir mostrando al NPC aunque ya esté reclutado. */
  pendingTalk(npc: string): QuestDef | null {
    return this.available().find(q => q.objective.type === 'talk' && q.objective.npc === npc) ?? null;
  }

  /** Has hablado con `npc`: si tenía una misión 'talk' pendiente, la deja cumplida y la
   *  devuelve (el que llama la cobra en el mismo diálogo); si no, null. */
  onTalk(npc: string): QuestDef | null {
    const def = this.pendingTalk(npc);
    if (!def) return null;
    this.progress[def.id] = def.objective.goal;
    this.notify();
    this.persistNow();
    return def;
  }

  /** Misión vigente de un NPC que reparte misiones (`giver`): la primera que se le
   *  pueda ENTREGAR y, si no hay ninguna, la primera que tenga disponible. null cuando
   *  no le queda nada. Lo usa el marcador flotante !/? de la escena, que si no se
   *  quedaría clavado en la primera misión de la cadena. */
  questForGiver(giver: string): QuestDef | null {
    const mine = this.available().filter(q => q.giver === giver);
    return mine.find(q => this.isClaimable(q)) ?? mine[0] ?? null;
  }

  /** Guía: construible que pide una misión 'build' en curso (p.ej. 'workbench'), o null.
   *  La UI resalta su plano en el inventario mientras no se aprenda. */
  pendingBuildType(): string | null {
    const q = this.available().find(d => d.objective.type === 'build' && !this.isClaimable(d));
    return q?.objective.type === 'build' ? q.objective.buildType : null;
  }

  /** Todos los items que pide equipar la misión en curso y aún no llevas puestos
   *  (p.ej. la daga Y la coraza a la vez): la guía los resalta todos en el inventario. */
  pendingEquipItems(): string[] {
    const q = this.available().find(d => d.objective.type === 'equip' && !this.isClaimable(d));
    if (q?.objective.type !== 'equip') return [];
    return equipItemsOf(q.objective).filter(n => !this.isEquipped(n));
  }

  /** Guía: misión 'levelTalent' en curso con el nivel ya alcanzado y el punto de talento
   *  aún sin asignar. La UI hace brillar el camino (nombre → pestaña de talentos). */
  talentGuidePending(): boolean {
    return this.available().some(d =>
      d.objective.type === 'levelTalent' && !this.isClaimable(d) && this.progressOf(d) === 1);
  }

  /** Misión 'levelTalent' sin entregar y con el nivel ya alcanzado: mientras dure, la
   *  UI guía también el reparto del punto de stats (además del de talento). */
  levelGuideActive(): boolean {
    return this.available().some(d => d.objective.type === 'levelTalent' && this.progressOf(d) >= 1);
  }

  /** ¿Llevas puesto este item en algún slot (recolección o combate)? */
  isEquipped(name: string): boolean {
    return this.gathering.slots.some(sl => sl.item?.name === name)
        || this.equipment.slots.some(sl => sl.item?.name === name);
  }

  completed(): QuestDef[] {
    return this.list().filter(q => this.completedSet.has(q.id));
  }

  /** ¿Cuenta la misión `id` como hecha? Cobrada, o bien fuera de la cadena de este
   *  personaje (sin ella no podría desbloquearse nunca). Sin personaje cargado, no: el
   *  desbloqueo es permanente y no debe concederse antes de tiempo. Lo usan UnlockService
   *  y los portales bloqueados por misión (`requiresQuest`). */
  missionSatisfied(id: string): boolean {
    if (!this.charId || !this.loaded) return false;
    if (this.completedSet.has(id)) return true;
    return !this.list().some(q => q.id === id);
  }

  /** ¿Ya le han DADO la misión `id` al personaje (su NPC se la ha encargado)? Fijada,
   *  con progreso o cobrada; fuera de su cadena cuenta como dada (igual que
   *  missionSatisfied). Lo usan los portales con `requiresQuestGiven`. */
  missionGiven(id: string): boolean {
    if (!this.charId || !this.loaded) return false;
    if (this.completedSet.has(id) || this.activeSet.has(id) || (this.progress[id] ?? 0) > 0) return true;
    return !this.list().some(q => q.id === id);
  }

  /** Misiones fijadas en el HUD (siempre no completadas). */
  active(): QuestDef[] {
    return this.list().filter(q => this.activeSet.has(q.id) && !this.completedSet.has(q.id));
  }

  isCompleted(def: QuestDef): boolean {
    return this.completedSet.has(def.id);
  }

  /** Objetivo alcanzado pero aún sin cobrar: muestra el botón "Completar". */
  isClaimable(def: QuestDef): boolean {
    return !this.completedSet.has(def.id) && (this.progress[def.id] ?? 0) >= def.objective.goal;
  }

  /** ¿Hay alguna misión lista para cobrar? (para avisos). */
  hasClaimable(): boolean {
    return this.list().some(q => this.isClaimable(q));
  }

  isActive(def: QuestDef): boolean {
    return this.activeSet.has(def.id);
  }

  activeCount(): number {
    return this.active().length;
  }

  /** ¿Se puede fijar una más? (hay hueco bajo el máximo) */
  canActivate(): boolean {
    return this.activeCount() < MAX_ACTIVE_QUESTS;
  }

  /** Progreso actual hacia el objetivo (recortado al objetivo). */
  progressOf(def: QuestDef): number {
    return Math.min(def.objective.goal, this.progress[def.id] ?? 0);
  }

  goalOf(def: QuestDef): number {
    return def.objective.goal;
  }

  /** 0..1 para barras de progreso. */
  ratio(def: QuestDef): number {
    return Math.min(1, (this.progress[def.id] ?? 0) / def.objective.goal);
  }

  // ── Activación (fijar/desfijar en el HUD) ───────────────────────────────────

  /** Fija la misión en el HUD. No hace nada si está completada o no hay hueco. */
  activate(def: QuestDef): void {
    if (this.isSkipped(def)) return;            // no pertenece a la cadena vigente
    if (this.completedSet.has(def.id)) return;
    if (this.activeSet.has(def.id)) return;
    if (!this.canActivate()) return;
    this.activeSet.add(def.id);
    this.notify();
    this.persistNow();
  }

  deactivate(def: QuestDef): void {
    if (!this.activeSet.delete(def.id)) return;
    this.notify();
    this.persistNow();
  }

  toggleActive(def: QuestDef): void {
    this.isActive(def) ? this.deactivate(def) : this.activate(def);
  }

  // ── Registro de progreso ────────────────────────────────────────────────────

  private onKill(enemyType: string): void {
    let changed = false;
    for (const def of this.list()) {
      if (this.completedSet.has(def.id)) continue;
      if (def.objective.type !== 'kill') continue;
      // Las bajas solo cuentan para misiones que ya te han DADO (fijadas): matar antes de
      // hablar con el NPC no adelanta nada.
      if (!this.activeSet.has(def.id)) continue;
      // Ya alcanzó el objetivo: no se autocompleta, espera a "Completar".
      if ((this.progress[def.id] ?? 0) >= def.objective.goal) continue;
      if (!matchesKill(def.objective, enemyType)) continue;

      this.progress[def.id] = (this.progress[def.id] ?? 0) + 1;
      changed = true;
    }
    if (changed) {
      this.notify();
      this.schedulePersist();
    }
  }

  /** Progreso de las misiones de estrellas = balance actual (max, nunca baja aunque
   *  el jugador gaste estrellas). No autocompleta: al llegar al objetivo espera a
   *  "Completar" (o a hablar con Mordekai) como el resto. */
  private onStarsBalance(balance: number): void {
    let changed = false;
    for (const def of this.list()) {
      if (def.objective.type !== 'stars') continue;
      if (this.completedSet.has(def.id)) continue;
      const cur = this.progress[def.id] ?? 0;
      if (cur >= def.objective.goal) continue;
      const next = Math.min(def.objective.goal, Math.max(cur, balance));
      if (next !== cur) {
        this.progress[def.id] = next;
        changed = true;
      }
    }
    if (changed) {
      this.notify();
      this.schedulePersist();
    }
  }

  /** Progreso de las misiones 'openPortal' = 1 si su portal ya está abierto (flag marcado
   *  en UnlockService), 0 si no. RETROACTIVO: da igual cuándo recojas los materiales o si
   *  abres el portal antes de aceptar la misión — sigue el estado del flag. No autocompleta:
   *  al llegar al objetivo espera a "Completar" (o a hablar con Mordekai). */
  private onPortalFlags(): void {
    let changed = false;
    for (const def of this.list()) {
      if (def.objective.type !== 'openPortal') continue;
      if (this.completedSet.has(def.id)) continue;
      const cur = this.progress[def.id] ?? 0;
      if (cur >= def.objective.goal) continue;
      if (!this.unlocks.hasFlag(def.objective.flag)) continue;   // portal aún sellado
      this.progress[def.id] = def.objective.goal;
      changed = true;
    }
    if (changed) {
      this.notify();
      this.schedulePersist();
    }
  }

  /** Marca el progreso de las misiones 'build' al COLOCAR un edificio (placed$). Solo
   *  cuentan las misiones que ya le tocan a este personaje (prerequisito cobrado): la
   *  ciudad es global, y sin ese filtro el edificio de un personaje completaría la
   *  misión de otro. No autocompleta: espera a "Completar" (o a Mordekai). */
  private onBuild(onlyRetroactive = false): void {
    let changed = false;
    for (const def of this.list()) {
      if (def.objective.type !== 'build') continue;
      if (onlyRetroactive && !def.objective.retroactive) continue;
      if (this.completedSet.has(def.id)) continue;
      if (!this.prereqMet(def)) continue;
      const cur = this.progress[def.id] ?? 0;
      if (cur >= def.objective.goal) continue;
      if (!this.cityBuild.isBuilt(def.objective.buildType)) continue;   // aún sin construir
      this.progress[def.id] = def.objective.goal;
      changed = true;
    }
    if (changed) {
      this.notify();
      this.schedulePersist();
    }
  }

  /** Barra fundida en la forja: suma en las misiones 'forgeBar' de esa barra (ya
   *  ofrecidas y sin cobrar). No autocompleta: se entrega a Kugo. */
  private onForgeBar(bar: string): void {
    let changed = false;
    for (const def of this.list()) {
      if (def.objective.type !== 'forgeBar' || def.objective.bar !== bar) continue;
      if (this.completedSet.has(def.id) || !this.prereqMet(def)) continue;
      const cur = this.progress[def.id] ?? 0;
      if (cur >= def.objective.goal) continue;
      this.progress[def.id] = cur + 1;
      changed = true;
    }
    if (changed) { this.notify(); this.schedulePersist(); }
  }

  /** Marca el progreso de las misiones 'equip': nº de items pedidos que llevas puestos
   *  (recolección o combate). Solo con el prerequisito cobrado; pegajoso (no baja). */
  private onEquip(): void {
    let changed = false;
    for (const def of this.list()) {
      if (def.objective.type !== 'equip') continue;
      if (this.completedSet.has(def.id)) continue;
      if (!this.prereqMet(def)) continue;
      const cur = this.progress[def.id] ?? 0;
      if (cur >= def.objective.goal) continue;
      const worn = equipItemsOf(def.objective).filter(n => this.isEquipped(n)).length;
      if (worn <= cur) continue;
      this.progress[def.id] = Math.min(worn, def.objective.goal);
      changed = true;
    }
    if (changed) {
      this.notify();
      this.schedulePersist();
    }
  }

  /** Marca el progreso de las misiones 'levelTalent': 1 al llegar al nivel pedido, 2 al
   *  tener además esos puntos de talento gastados. Solo con el prerequisito cobrado;
   *  pegajoso (no baja aunque resetees el árbol). */
  private onLevelTalent(): void {
    let changed = false;
    for (const def of this.list()) {
      const obj = def.objective;
      if (obj.type !== 'levelTalent') continue;
      if (this.completedSet.has(def.id)) continue;
      if (!this.prereqMet(def)) continue;
      const cur = this.progress[def.id] ?? 0;
      if (cur >= obj.goal) continue;
      const leveled = this.playerState.snapshot().lvl >= obj.level;
      // El punto NUEVO del nivel: basta con level−1 gastados (los puntos totales = nivel,
      // pero el del nivel 1 puede no haberse gastado; pedir `level` dejaba la misión
      // colgada con el punto ya asignado).
      const assigned = leveled && this.talent.pointsSpent() >= Math.max(1, obj.level - 1);
      const done = (leveled ? 1 : 0) + (assigned ? 1 : 0);
      if (done <= cur) continue;
      this.progress[def.id] = done;
      changed = true;
    }
    if (changed) {
      this.notify();
      this.schedulePersist();
    }
  }

  /** Marca los `startFlags` de las misiones que ya están ofrecidas (prerequisito
   *  cobrado), p.ej. la receta del pico al ofrecer su misión. Idempotente. */
  private grantStartFlags(): void {
    for (const q of this.list()) {
      if (!q.startFlags?.length || !this.prereqMet(q)) continue;
      for (const f of q.startFlags) if (!this.unlocks.hasFlag(f)) this.unlocks.setFlag(f, 'char');
    }
  }

  /** Progreso de las misiones 'collect' = nº de materiales que ya tienes al completo en el
   *  inventario (goal = todos). RETROACTIVO: sigue el inventario actual, así que lo recogido
   *  antes de aceptar la misión cuenta igual. PEGAJOSO (max, nunca baja): una vez has tenido
   *  todo a la vez, gastarlo (p.ej. abrir el portal) no descompleta la misión. */
  private onCollect(): void {
    let changed = false;
    for (const def of this.list()) {
      if (def.objective.type !== 'collect') continue;
      if (this.completedSet.has(def.id)) continue;
      if (!this.prereqMet(def)) continue;   // aún no ofrecida: no acumula (la cuenta al ofrecerse)
      const done = def.objective.items.filter(it => this.inventory.countByName(it.name) >= it.qty).length;
      const cur = this.progress[def.id] ?? 0;
      const next = Math.max(cur, done);
      if (next !== cur) {
        this.progress[def.id] = next;
        changed = true;
      }
    }
    if (changed) {
      this.notify();
      this.schedulePersist();
    }
  }

  /** Cobra una misión reclamable: entrega recompensa y la pasa a Completadas.
   *  `skipCost`: no gasta los materiales del objetivo (completado desde Admin). */
  claim(def: QuestDef, skipCost = false): void {
    if (!this.isClaimable(def)) return;
    this.completedSet.add(def.id);
    this.activeSet.delete(def.id);   // al completarse deja de estar fijada en el HUD
    // Features que dependen de esta misión (p.ej. el auto-ataque), con su aviso. Va antes
    // de cualquier notify(): si no, la UI las pregunta primero y se conceden en silencio.
    this.unlocks.refresh(false);
    if (!skipCost) this.payObjectiveCost(def);
    this.grantReward(def.reward);
    // Las encadenadas a esta (requires === def.id) quedan OFRECIDAS pero NO se fijan:
    // sale el "!" dorado sobre su NPC (Mordekai, Kugo…) y es él quien la da al hablarle
    // (talkToGiver → intro + activate). Ninguna empieza sola, ni las del arranque.
    this.grantStartFlags();   // las recién ofrecidas desbloquean lo suyo (p.ej. receta)
    this.onEquip();           // si ya llevas puesto lo que pide la siguiente, cuenta ya
    this.onCollect();         // ídem con los materiales que ya lleves encima
    this.onLevelTalent();     // ídem con el nivel y los talentos ya repartidos
    this.onBuild(true);       // ídem con los edificios ya levantados (si la misión lo permite)
    this.completed$.next(def);
    this.notify();
    this.persistNow();  // los completados se guardan al momento (recompensa ya dada)
  }

  // ── Admin (ventana de Admin → Avance) ───────────────────────────────────────

  /** Misiones de la cadena vigente, en orden (Acto 1 del panel de Avance). */
  chain(): QuestDef[] {
    return this.list();
  }

  /** Admin: da por hecha una misión — progreso al objetivo y cobro con su recompensa,
   *  sin gastar los materiales que pida. Encadena igual que un cobro normal. */
  adminComplete(def: QuestDef): void {
    if (this.completedSet.has(def.id)) return;
    this.adminRunning = true;
    try {
      this.adminCompleteNow(def);
    } finally {
      this.adminRunning = false;
    }
  }

  private adminCompleteNow(def: QuestDef): void {
    // Misiones de matar: las bajas quedan apuntadas (contadores y logros), como si las
    // hubieras hecho.
    this.adminRecordKills(def);
    // Misiones de equipar (herramientas, armas): el objeto queda PUESTO, como si lo
    // hubieras fabricado y equipado (si estaba en la mochila, sale de ahí).
    if (def.objective.type === 'equip') {
      for (const name of equipItemsOf(def.objective)) this.adminEquip(name);
    }
    // Abrir portal / reconstruir (flag): queda abierto como si se hubiera pagado.
    if (def.objective.type === 'openPortal') this.unlocks.setFlag(def.objective.flag, 'char');
    // Misiones de construir: el edificio queda levantado en la ciudad.
    if (def.objective.type === 'build') void this.cityBuild.adminPlace(def.objective.buildType);
    // Misión de subir de nivel y repartir puntos: hace el reparto como lo haría el jugador.
    if (def.objective.type === 'levelTalent') this.adminLevelAndAssign(def.objective.level);
    this.progress[def.id] = def.objective.goal;
    this.claim(def, true);
  }

  /** Admin: apunta en KillService las bajas que le FALTAN a una misión de matar, del
   *  enemigo y el mapa donde sale: su grupo de misión (`questSpawns` con `untilQuest`) o,
   *  si no tiene, el primer mapa que lo trae de serie. Así cuentan para logros y stats. */
  private adminRecordKills(def: QuestDef): void {
    const obj = def.objective;
    if (obj.type !== 'kill') return;
    let site: { mapId: string; type: string } | null = null;
    const maps = Object.entries(MAP_REGISTRY);
    for (const [mapId, cfg] of maps) {
      const s = (cfg.questSpawns ?? []).find(q => q.untilQuest === def.id && matchesKill(obj, q.enemyType));
      if (s) { site = { mapId, type: s.enemyType }; break; }
    }
    if (!site) {
      for (const [mapId, cfg] of maps) {
        const s = cfg.spawns.find(q => matchesKill(obj, q.enemyType));
        if (s) { site = { mapId, type: s.enemyType }; break; }
      }
    }
    if (!site) return;
    const left = obj.goal - (this.progress[def.id] ?? 0);
    for (let i = 0; i < left; i++) this.kills.recordKill(site.mapId, site.type);
  }

  /** Admin: equipa `name` en su ranura (combate o recolección; la libre si hay varias).
   *  Lo que ocupaba la ranura vuelve a la mochila. Nada si ya lo llevas puesto. */
  private adminEquip(name: string): void {
    if (this.isEquipped(name) || !ITEM_CATALOG.some(e => e.name === name)) return;
    const item = hydrateItem({ id: this.inventory.generateId(), name });
    const key = item.category ?? item.name;
    const pick = <T extends { accepts: string[]; item: InventoryItem | null }>(slots: T[]) => {
      const ok = slots.filter(s => s.accepts.includes(key));
      return ok.find(s => !s.item) ?? ok[0];
    };
    const eq = pick(this.equipment.slots);
    const ga = eq ? undefined : pick(this.gathering.slots);
    if (!eq && !ga) { console.warn(`[Quests] admin: "${name}" no tiene ranura`); return; }
    if (this.inventory.countByName(name) > 0) this.inventory.consumeByName(name, 1);
    const displaced = eq
      ? this.equipment.equip(`equip-${eq.id}`, item)
      : this.gathering.equip(`gather-${ga.id}`, item);
    if (displaced) this.inventory.addOrDropToWorld(displaced);
  }

  /** Admin: llega al nivel pedido, pone el punto de stats libre en STR y aprende el
   *  ataque del primer árbol (Tajo de Guerrero), dejándolo en la primera ranura del HUD.
   *  Lo que ya esté repartido/aprendido no se toca. */
  private adminLevelAndAssign(level: number): void {
    const need = this.playerState.expToReachLevel(level);
    if (need > 0) this.playerState.addExp(need);
    if (this.charStats.freePoints > 0) this.charStats.increment('STR');
    const attack = TALENT_TREES[0].nodes.find(n => n.tier === 1)?.id;
    if (attack && this.talent.canUnlock(attack)) {
      this.talent.unlock(attack);
      this.hudSlots.assignLearned(attack);
    }
  }

  /** Admin: completa en orden todas las misiones de la cadena vigente. */
  adminCompleteAll(arc?: number): void {
    for (const q of this.list()) if (arc === undefined || (q.arc ?? 1) === arc) this.adminComplete(q);
  }

  /** Misiones de un acto (arco) de la cadena vigente, en orden. */
  arcQuests(arc: number): QuestDef[] {
    return this.list().filter(q => (q.arc ?? 1) === arc);
  }

  /** Admin: vuelve un acto a su INICIO para este personaje: sus misiones quedan sin hacer
   *  (sin progreso, sin cobrar, sin fijar) y los flags que marcan sus objetivos (p.ej. el
   *  refugio reconstruido) se quitan. Las recompensas ya cobradas no se retiran. */
  adminResetArc(arc: number): void {
    for (const q of [...QUESTS, ...QUESTS_NO_EXPLORATION].filter(d => (d.arc ?? 1) === arc)) {
      if (q.objective.type === 'openPortal') this.unlocks.clearFlag(q.objective.flag, 'char');
      delete this.progress[q.id];
      this.completedSet.delete(q.id);
      this.activeSet.delete(q.id);
    }
    this.notify();
    this.persistNow();
  }

  /** Entrega (gasta) los materiales de un objetivo 'collect' marcado con `consume`.
   *  Best-effort: si falta algo no bloquea el cobro — la misión ya estaba ganada. */
  private payObjectiveCost(def: QuestDef): void {
    const obj = def.objective;
    if (obj.type !== 'collect' || !obj.consume) return;
    for (const it of obj.items) this.inventory.consumeByName(it.name, it.qty);
  }

  private grantReward(reward?: QuestReward): void {
    if (!reward) return;
    if (reward.coins) this.playerState.collectCoins(reward.coins);
    if (reward.exp)   this.playerState.addExp(reward.exp);
    if (reward.toLevel) {
      const need = this.playerState.expToReachLevel(reward.toLevel);
      if (need > 0) this.playerState.addExp(need);
    }
    if (reward.runMilestone) this.runProgress.grant(reward.runMilestone);
    for (const want of reward.items ?? []) this.grantItem(want.name, want.qty);
  }

  /** Mete `qty` unidades de un item del catálogo en la mochila (al suelo si no cabe).
   *  Los apilables van en una sola pila; el resto, una unidad por celda. */
  /** Admin: mete items del catálogo en la mochila (si no caben, caen al suelo). */
  adminGrantItems(items: { name: string; qty: number }[]): void {
    for (const it of items) this.grantItem(it.name, it.qty);
  }

  private grantItem(name: string, qty: number): void {
    const entry = ITEM_CATALOG.find(e => e.name === name);
    if (!entry) { console.warn(`[Quests] recompensa desconocida: ${name}`); return; }
    const make = (sum?: number): InventoryItem => hydrateItem({
      id: this.inventory.generateId(), name: entry.name, ...(sum !== undefined ? { sum } : {}),
    });
    if (entry.mergeable) this.inventory.addOrDropToWorld(make(qty));
    else for (let i = 0; i < qty; i++) this.inventory.addOrDropToWorld(make());
  }

  /** Notifica a la UI: refresca rastreador del HUD y suscriptores de changes$. */
  private notify(): void {
    this.autoClaimPass();
    this.active$.next(this.active());
    this.changes$.next();
  }

  /** Cobra las misiones `autoClaim` que ya tienen el objetivo cumplido. Va en notify()
   *  porque todo cambio de progreso pasa por ahí; claim() vuelve a notificar, de ahí el
   *  cerrojo (y el bucle: cobrar una puede dejar cumplida la siguiente). */
  private autoClaimPass(): void {
    if (!this.ready || this.autoClaiming) return;
    this.autoClaiming = true;
    try {
      for (let guard = 0; guard < 20; guard++) {
        // Solo las que su NPC ya te DIO (fijadas): una sin dar no se cobra sola a escondidas.
        const def = this.list().find(q => q.autoClaim && this.activeSet.has(q.id) && this.isClaimable(q));
        if (!def) break;
        this.claim(def);
        if (!this.adminRunning) this.autoClaimed$.next(def);
      }
    } finally {
      this.autoClaiming = false;
    }
  }

  // ── Persistencia ────────────────────────────────────────────────────────────
  // Hay una baja cada pocos segundos: agrupa las escrituras de progreso.

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistNow();
    }, 3000);
  }

  private persistNow(): void {
    if (!this.charId) return;
    if (this.persistTimer) { clearTimeout(this.persistTimer); this.persistTimer = null; }
    const save: QuestSave = {
      progress: this.progress,
      completed: [...this.completedSet],
      active: [...this.activeSet],
    };
    this.storage.set(charKey(this.charId), save);
  }
}

/** ¿La baja de `enemyType` cuenta para este objetivo de matar? */
function matchesKill(obj: KillObjective, enemyType: string): boolean {
  if (obj.enemyTypes?.length) return obj.enemyTypes.includes(enemyType);
  if (obj.family) return enemyType.startsWith(obj.family);
  return true;  // sin filtro: cualquier enemigo
}
