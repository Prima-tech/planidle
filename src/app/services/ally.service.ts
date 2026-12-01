import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { AsgardService } from './asgard';
import { StorageService } from './storage.service';
import { UnlockService } from './unlock.service';
import { BuffService } from './buff.service';
import { EquipmentSnapshot } from './equipment.service';
import { ActivityKind } from './activity.service';

/** Otro personaje de la cuenta que se quedó en el mismo mapa que el activo. */
export interface Ally {
  id: string;
  name: string;
  lvl: number;
  activity: ActivityKind | null;
  /** Casilla de los pies donde lo dejaste (snapshot.mapPos), si la hay. */
  mapPos: { x: number; y: number } | null;
  equipment: EquipmentSnapshot;
}

/** Bonus que da CADA aliado presente en el mapa (se suman). */
export const ALLY_BUFF = { stat: 'damagePercent', value: 5 } as const;
/** Prefijo de id de los buffos de aliado en BuffService (la barra los pinta en su fila). */
export const ALLY_BUFF_PREFIX = 'ally:';

/**
 * Aliados del mapa: los OTROS personajes de la cuenta (desbloqueados) cuyo último mapa
 * guardado es el mismo que el del personaje activo. La escena los dibuja quietos donde
 * los dejaste y cada uno da un buffo permanente mientras estés en ese mapa
 * (`ALLY_BUFF`), que la barra de vida enseña en una segunda fila.
 */
@Injectable({ providedIn: 'root' })
export class AllyService {
  private asgard  = inject(AsgardService);
  private storage = inject(StorageService);
  private unlocks = inject(UnlockService);
  private buff    = inject(BuffService);

  readonly allies$ = new BehaviorSubject<Ally[]>([]);
  private loadSeq = 0;

  get allies(): Ally[] { return this.allies$.value; }

  /** Recalcula los aliados de `mapId` y sus buffos. Devuelve la lista (vacía si el
   *  mapa cambió mientras se leía). */
  async load(mapId: string | null | undefined): Promise<Ally[]> {
    const seq = ++this.loadSeq;
    const out: Ally[] = [];
    const chars: any[] = (await this.asgard.getCharacters()) ?? [];
    const currentId = String(this.asgard.selectedPlayer?.id ?? '');
    if (mapId && Array.isArray(chars)) {
      for (const c of chars) {
        if (!c || String(c.id) === currentId) continue;
        if (!this.unlocks.isCharacterReallyUnlocked(c.name)) continue;   // el modo admin no cuenta
        const snap = await this.storage.get(`snapshot_char_${c.id}`);
        // Nunca jugado (sin snapshot) = en Asgard, como lo enseña la selección de personaje.
        // Explorando (Modo Mundo) no está en ningún mapa: su mapId es el último de combate.
        if ((snap?.mapId ?? 'hogar') !== mapId || snap?.activity === 'exploring') continue;
        out.push({
          id: String(c.id),
          name: c.name,
          lvl: snap?.playerState?.lvl ?? c.lvl ?? 1,
          activity: snap?.activity ?? null,
          mapPos: snap?.mapPos ?? null,
          equipment: snap?.equipment ?? {},
        });
      }
    }
    if (seq !== this.loadSeq) return [];
    this.set(out);
    return out;
  }

  /** Sin aliados (p.ej. al salir de la partida). */
  clear(): void { this.loadSeq++; this.set([]); }

  private set(list: Ally[]): void {
    this.buff.removeWhere(b => b.id.startsWith(ALLY_BUFF_PREFIX));
    const now = Date.now();
    for (const a of list) {
      this.buff.apply({
        id: ALLY_BUFF_PREFIX + a.id, stat: ALLY_BUFF.stat, value: ALLY_BUFF.value,
        icon: '', startTime: now, duration: Infinity,
      });
    }
    this.allies$.next(list);
  }
}
