// Sistema de desbloqueos. Generaliza el patrón de AchievementService:
//
//   - Las REGLAS viven aquí (estáticas, en código). No se persisten.
//   - El DESBLOQUEO sí se persiste (por personaje o global según scope) en un
//     Set monotónico: una vez true, nunca vuelve a false.
//   - El estado del que dependen las condiciones (nivel, kills, logros, flags)
//     se deriva en vivo de los servicios que ya existen — no se duplica.
//
// Para añadir un desbloqueo nuevo: añade una FeatureDef aquí y consume
// `unlocks.isVisible(id)` / `isLocked(id)` / `isUnlocked(id)` en la plantilla.

export type UnlockScope = 'char' | 'global';

/**
 * Fuentes que pueden satisfacer un desbloqueo. Una feature se desbloquea
 * cuando se cumplen TODAS sus fuentes (AND).
 *
 * Importante: una feature `global` solo debe usar fuentes globales
 * (`kills` global, `achievement` global, `flag`); el nivel/kills de personaje
 * no tienen sentido a nivel de cuenta.
 */
export type UnlockSource =
  | { type: 'level';       value: number }                         // char: nivel del personaje
  | { type: 'kills';       value: number; scope: UnlockScope }     // kills char o globales
  | { type: 'achievement'; id: string }                            // logro desbloqueado (AchievementService)
  | { type: 'mission';     id: string }                            // misión cobrada (QuestService; no bloquea si no está en tu cadena)
  | { type: 'flag';        id: string };                           // evento manual "por definir"

/** Cómo se presenta lo bloqueado: oculto del todo, o visible con candado. */
export type UnlockDisplay = 'hidden' | 'locked';

export interface FeatureDef {
  /** Id único, sin espacios. Convención: 'categoria.cosa' (p.ej. 'panel.chest', 'char.gutts'). */
  id: string;
  scope: UnlockScope;
  display: UnlockDisplay;
  /** Condiciones (AND). `[]` ⇒ desbloqueado desde el inicio. */
  requires: UnlockSource[];
  name?: string;
  desc?: string;
  /** Si está, al desbloquearse (no silencioso) muestra una pastilla tipo logro.
   *  Sin esto el desbloqueo solo actualiza badges, sin toast. */
  toast?: { label: string; icon: string };
}

export const FEATURES: FeatureDef[] = [
  // ── Personajes (global) — solo Gutts disponible al inicio ────────────────────
  // El resto NO aparecen (display 'hidden') hasta desbloquearse. Cambia las
  // condiciones cuando definas cómo se gana cada personaje.
  { id: 'char.gutts',    scope: 'global', display: 'hidden', requires: [],
    name: 'Gutts' },
  // Kugo e Italien se reclutan hablándoles en el mapa 1-1 (ponen su flag global). Ver
  // RECRUIT_NPCS en gamescene.ts. Tras reclutarlos aparecen en el roster.
  { id: 'char.kugo',     scope: 'global', display: 'hidden', requires: [{ type: 'flag', id: 'char_kugo' }],
    name: 'Kugo' },
  { id: 'char.italien',  scope: 'global', display: 'hidden', requires: [{ type: 'flag', id: 'char_italien' }],
    name: 'Italien' },
  // Rake: oculto hasta reclutarlo (pone su flag global 'char_rake'). Define dónde/cómo
  // se gana (p.ej. hablándole en un mapa, como Kugo/Italien).
  { id: 'char.rake',     scope: 'global', display: 'hidden', requires: [{ type: 'flag', id: 'char_rake' }],
    name: 'Rake' },

  // ── Paneles (char) ───────────────────────────────────────────────────────────
  // El botón del cofre de ciudad NO aparece en el footer hasta desbloquearlo.
  { id: 'panel.chest', scope: 'char', display: 'hidden', requires: [{ type: 'level', value: 3 }],
    name: 'Cofre de ciudad' },

  // La tienda de monedas estigma (botón del aro del minimapa) aparece al cobrar la misión
  // de equipar armas, la que te manda a ver a Kugo. Si esa misión no está en la cadena del
  // personaje (no es el dueño del arco 1 o juega con exploración) no le bloquea.
  { id: 'panel.shop', scope: 'char', display: 'hidden', requires: [{ type: 'mission', id: 'noexp_armas' }],
    name: 'Tienda' },

  // Auto-ataque (botón ∞ del HUD): aparece al cobrar la primera cacería de 1-1. También
  // lo da el talento global attack_1 (footer-bar). Si la misión no está en la cadena del
  // personaje (no es el dueño del arco 1 o juega con exploración) no le bloquea.
  { id: 'hud.autoAttack', scope: 'char', display: 'hidden', requires: [{ type: 'mission', id: 'caza_slimes' }],
    name: 'TOAST.AUTO_ATTACK_NAME', toast: { label: 'TOAST.AUTO_ATTACK_LABEL', icon: 'infinite' } },

  // ── Mapas (char) — destinos de teletransporte ────────────────────────────────
  // Todos los 1-x empiezan BLOQUEADOS (display 'locked' = se ven con candado en el
  // mapa, pero no se puede viajar). 'hogar' no está en el registro → siempre libre.
  //   · Los flags 'map_1_x' se marcan al COMPRAR el mapa con estrellas en el panel
  //     de hitos del Modo Mundo (run-milestones.ts: 1-1 = 10★, resto = 1000★
  //     encadenados). Ya NO se desbloquean por metros recorridos.
  { id: 'map.1-1', scope: 'char', display: 'locked', requires: [{ type: 'flag', id: 'map_1_1' }],
    name: 'Mapa 1-1' },
  { id: 'map.1-2', scope: 'char', display: 'locked', requires: [{ type: 'flag', id: 'map_1_2' }], name: 'Mapa 1-2' },
  { id: 'map.1-3', scope: 'char', display: 'locked', requires: [{ type: 'flag', id: 'map_1_3' }], name: 'Mapa 1-3' },
  { id: 'map.1-4', scope: 'char', display: 'locked', requires: [{ type: 'flag', id: 'map_1_4' }], name: 'Mapa 1-4' },
  { id: 'map.1-5', scope: 'char', display: 'locked', requires: [{ type: 'flag', id: 'map_1_5' }], name: 'Mapa 1-5' },
  { id: 'map.1-6', scope: 'char', display: 'locked', requires: [{ type: 'flag', id: 'map_1_6' }], name: 'Mapa 1-6' },
  { id: 'map.1-7', scope: 'char', display: 'locked', requires: [{ type: 'flag', id: 'map_1_7' }], name: 'Mapa 1-7' },
  { id: 'map.1-8', scope: 'char', display: 'locked', requires: [{ type: 'flag', id: 'map_1_8' }], name: 'Mapa 1-8' },
  // Dunaris (planeta desierto): bloqueados hasta que la nave pueda viajar allí (flags 'map_2_x',
  // aún sin forma de conseguirlos; el modo admin los ve abiertos).
  ...Array.from({ length: 8 }, (_, i): FeatureDef => ({
    id: `map.2-${i + 1}`, scope: 'char', display: 'locked', requires: [{ type: 'flag', id: `map_2_${i + 1}` }], name: `Mapa 2-${i + 1}`,
  })),
];

/** Id de feature de un mapa por su id de pin (p.ej. '1-1' → 'map.1-1'). 'hogar'
 *  no está registrado, así que siempre cuenta como desbloqueado. */
export function mapFeatureId(mapId: string): string {
  return `map.${mapId}`;
}

/** Flag de PERSONAJE «ha pisado este mapa» (lo pone el layout al cargar cada escena). El
 *  mapa del mundo solo dibuja los mapas visitados (más Asgard, siempre). */
export function mapVisitedFlag(mapId: string): string {
  return `visited.${mapId}`;
}

/** Id de feature de un personaje del roster por su nombre (p.ej. 'Gutts' → 'char.gutts'). */
export function characterFeatureId(name: string): string {
  return `char.${name.toLowerCase()}`;
}
