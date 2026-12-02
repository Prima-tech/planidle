// Objetos que se pueden conseguir HOY jugando, hasta el último mapa jugable (PLAYABLE_MAPS).
// Lo usa la pestaña «Objetos» del panel de admin. La lista se DERIVA de las mismas tablas
// que usa el juego (botín, tiers de recolección, mesa de trabajo, forja, granja, misiones),
// así que al añadir contenido aparece sola; lo que existe en el catálogo pero aún no tiene
// forma de conseguirse (equipo de tiers altos, pociones, mascotas, bolsas…) no sale.

import { ITEM_CATALOG, LOOT_TABLES, LootEntry } from '../physics/griddrops';
import { MAP_REGISTRY } from '../scenes/gamescene/map-config';
import { gemTier, miningTier, treeTier } from '../scenes/gamescene/harvest-config';
import { WORKBENCH_RECIPES } from './workbench.service';
import { SAWMILL_RECIPES } from './sawmill.service';
import { FORGE_BARS } from './forge.service';
import { FARM_CATALOG } from './farm-config';
import { QUESTS, QUESTS_NO_EXPLORATION } from './quest.service';

/** Mapas jugables ahora mismo. Al abrir un mapa nuevo, añadirlo aquí. */
export const PLAYABLE_MAPS = ['hogar', '1-1'];

/** Sueltos que no cuelgan de ninguna tabla: recogibles del suelo de Asgard y la pluma
 *  que dejan las bandadas de pájaros. */
const LOOSE_ITEMS = ['Piedra', 'Madera', 'Pluma'];

/** Objetos aún sin fuente en el juego que salen en el admin para poder probarlos:
 *  pociones pequeñas (equipables en el HUD) y el Yelmo Vikingo (prueba de scripts/lpc-head).
 *  Quitar de aquí cuando tengan botín/tienda. */
const TESTING_ITEMS = ['Poción de Vida Pequeña', 'Poción de Maná Pequeña', 'Yelmo Vikingo', 'Yelmo del Berserker'];

/** Construibles que entran en lo jugable: su plano (item que enseña la receta) cuenta. */
const PLAYABLE_BUILDS = ['workbench', 'sawmill', 'forge', 'fence', 'farmland', 'windmill', 'stable', 'main_house'];

export type PlayableGroupId = 'materials' | 'gear' | 'tools' | 'farm' | 'plans' | 'potions';

export interface PlayableGroup {
  id: PlayableGroupId;
  /** Clave i18n del título del desplegable. */
  label: string;
  items: LootEntry[];
}

const GROUP_ORDER: PlayableGroupId[] = ['potions', 'materials', 'gear', 'tools', 'farm', 'plans'];

function groupOf(e: LootEntry): PlayableGroupId {
  if (e.teachesBuild) return 'plans';
  switch (e.category) {
    case 'Arma': case 'Armadura': case 'Casco': case 'Pantalones': case 'Botas': return 'gear';
    case 'Hacha': case 'Pico': return 'tools';
    case 'Semilla': case 'Cultivo': case 'Producto': return 'farm';
    case 'Poción': return 'potions';
    default: return 'materials';
  }
}

/** Nombres de todo lo que se consigue en los mapas jugables. */
function playableNames(): Set<string> {
  const names = new Set<string>([...LOOSE_ITEMS, ...TESTING_ITEMS]);

  for (const id of PLAYABLE_MAPS) {
    const map = MAP_REGISTRY[id];
    if (!map) continue;
    // Botín de los enemigos del mapa y de sus variantes élite/oblivion.
    for (const s of map.spawns) {
      for (const type of [s.enemyType, `${s.enemyType}_elite`, `${s.enemyType}_oblivion`]) {
        for (const e of LOOT_TABLES[type] ?? []) if (e.type === 'item') names.add(e.name);
      }
    }
    // Recolección: mena y árbol del tier del mapa, y gema si el mapa tiene.
    names.add(miningTier(map.mineTier).dropName);
    names.add(treeTier(map.treeTier).dropName);
    const gem = gemTier(map.gemTier);
    if (gem) names.add(gem.dropName);
  }

  // Misiones: lo que piden y lo que dan.
  for (const q of [...QUESTS, ...QUESTS_NO_EXPLORATION]) {
    for (const it of q.reward?.items ?? []) names.add(it.name);
    if (q.objective.type === 'collect') for (const it of q.objective.items) names.add(it.name);
  }

  // Mesa de trabajo: lo que fabrica y lo que gasta.
  // (y la mesa de leñador: solo la tabla del tier 1; las demás piden madera de tiers altos)
  for (const r of [...WORKBENCH_RECIPES, SAWMILL_RECIPES[0]]) {
    names.add(r.result);
    for (const c of r.cost) names.add(c.name);
  }

  // Granja de Asgard: semillas, cosechas, huevos y leche.
  for (const e of FARM_CATALOG) names.add(e.name);

  // Planos de lo que se puede construir.
  for (const e of ITEM_CATALOG) if (e.teachesBuild && PLAYABLE_BUILDS.includes(e.teachesBuild)) names.add(e.name);

  // Forja: las barras cuyo mineral ya se consigue, con sus calidades («Barra de Cobre superior»…).
  for (const bar of FORGE_BARS) {
    if (!names.has(bar.mineral)) continue;
    for (const e of ITEM_CATALOG) if (e.name === bar.name || e.name.startsWith(`${bar.name} `)) names.add(e.name);
  }

  return names;
}

/** Objetos jugables agrupados por tipo, en el orden del catálogo. Los grupos vacíos no salen. */
export function playableItemGroups(): PlayableGroup[] {
  const names = playableNames();
  const byGroup = new Map<PlayableGroupId, LootEntry[]>();
  const seen = new Set<string>();
  for (const e of ITEM_CATALOG) {
    if (e.type !== 'item' || !names.has(e.name) || seen.has(e.name)) continue;
    seen.add(e.name);
    const g = groupOf(e);
    byGroup.set(g, [...(byGroup.get(g) ?? []), e]);
  }
  return GROUP_ORDER
    .filter(id => byGroup.has(id))
    .map(id => ({ id, label: `ADMIN_PANEL.ITEMS_GROUP.${id.toUpperCase()}`, items: byGroup.get(id)! }));
}
