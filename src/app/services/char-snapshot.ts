import type { GameSnapshot } from './save.service';
import type { ActivityKind } from './activity.service';

/**
 * Reglas comunes para la partida guardada (`GameSnapshot`) de CUALQUIER personaje de la
 * cuenta. Leer la de otro personaje: `SaveService.getCharSnapshot(id)`; interpretar dónde
 * está y qué hace: `charLocation(snap)`. Así la selección de personaje, el roster de la
 * barra, el mapa del mundo y los aliados cuentan lo mismo.
 */

/** Mapa del hogar (Asgard): donde está un personaje que nunca se ha jugado. */
export const HOME_MAP_ID = 'hogar';

/** Clave de almacenamiento local de la partida de un personaje. */
export function charSnapshotKey(charId: string | number): string {
  return `snapshot_char_${charId}`;
}

/** Dónde está y qué hace un personaje según su partida (null = nunca jugado).
 *  - mapId: el guardado; sin partida, Asgard.
 *  - activity: la guardada; en partidas antiguas (sin campo) se deduce del mapa
 *    (Asgard = descansando, cualquier otro = matando).
 *  - exploring: en el Modo Mundo no está en ningún mapa (su mapId es el último de combate). */
export function charLocation(snap: GameSnapshot | null | undefined): {
  mapId: string; activity: ActivityKind; exploring: boolean; played: boolean;
} {
  const mapId = snap?.mapId ?? HOME_MAP_ID;
  const activity: ActivityKind = snap?.activity ?? (mapId === HOME_MAP_ID ? 'idle' : 'killing');
  return { mapId, activity, exploring: activity === 'exploring', played: !!snap };
}
