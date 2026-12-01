import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { AsgardService } from './asgard';
import { SaveService } from './save.service';
import { charLocation } from './char-snapshot';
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
  mapPos: { x: number; y: number; px?: number; py?: number } | null;
  equipment: EquipmentSnapshot;
  /** Habilidades que tenía equipadas (ids de nodo de talento), en orden: las que lanza
   *  cuando lucha con el poder «¡Al ataque!». */
  skills: string[];
  /** Daño de su golpe básico (fuerza + arma), como el del jugador sin talentos ni buffos. */
  damage: number;
  /** ¿Lleva arma a distancia (bastón)? Entonces pega de lejos. */
  ranged: boolean;
}

/** Habilidad del poder «¡Al ataque!» (SKILL_REGISTRY) y de su buffo mientras dura. */
export const ALLY_RALLY_ID = 'al_ataque';

/** Lo que un aliado necesita para luchar, sacado de su partida guardada. */
function allyCombat(snap: any): Pick<Ally, 'skills' | 'damage' | 'ranged'> {
  // Habilidades: las del HUD al guardar; en partidas antiguas, las de la barra clásica.
  const raw: (string | null)[] = snap?.hudSkills ?? Object.values(snap?.skillSlots ?? {});
  const skills = [...new Set(raw.filter((id): id is string => !!id && !id.startsWith('item:')))];
  let damage = 10 + (snap?.baseStats?.STR ?? 0);
  let ranged = false;
  for (const it of Object.values(snap?.equipment ?? {}) as any[]) {
    if (!it) continue;
    damage += it.stats?.damage ?? 0;
    if (it.weaponKind === 'ranged') ranged = true;
  }
  return { skills, damage: Math.max(1, Math.floor(damage)), ranged };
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
  private save    = inject(SaveService);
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
        const snap = await this.save.getCharSnapshot(c.id);
        const loc = charLocation(snap);   // nunca jugado = Asgard; explorando = en ningún mapa
        if (loc.mapId !== mapId || loc.exploring) continue;
        out.push({
          id: String(c.id),
          name: c.name,
          lvl: snap?.playerState?.lvl ?? c.lvl ?? 1,
          activity: loc.activity,
          mapPos: snap?.mapPos ?? null,
          equipment: snap?.equipment ?? {},
          ...allyCombat(snap),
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
