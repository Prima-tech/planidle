// Historia de Italien: así se le encuentra (sustituye a su reclutamiento al hablarle en 1-1).
//
//  1. Acabado el acto 1, al entrar en 1-1 cae su nave (platillo, ship-crash.ts) en el claro
//     junto al camino. Los restos se quedan para siempre.             → flag `italien.ship`
//  2. Se habla con la nave: sale Italien (sin decir nada).              → flag `italien.out`
//  3. Se habla con él (conversación normal): cuenta lo que le ha pasado y se va a Asgard a
//     montar su mesa de trabajo; al cerrar la charla se desvanece y la nave desaparece.
//                                                                     → flag `italien.work.<ms>`
//  4. En Asgard, junto a su mesa: «estoy trabajando» con temporizador encima (como el huerto).
//  5. Al acabar, se habla con él y se une al equipo (flag de reclutamiento `char_italien`).
//
// Todo con flags de CUENTA (el reclutamiento lo es: el roster es de cuenta). La hora de inicio
// del trabajo va dentro del propio flag para que viaje con los demás a la nube.

import type { UnlockService } from 'src/app/services/unlock.service';

/** Lo que tarda Italien en su mesa de Asgard. */
export const ITALIEN_WORK_MS = 20 * 60 * 1000;

export const ITALIEN_SHIP_FLAG = 'italien.ship';
export const ITALIEN_OUT_FLAG = 'italien.out';
export const ITALIEN_WORK_PREFIX = 'italien.work.';
export const ITALIEN_RECRUIT_FLAG = 'char_italien';

/** Nombre del «NPC» hablable que es la nave estrellada. */
export const ITALIEN_SHIP_NPC = 'ItalienShip';

/** 1-1: casilla del centro de los restos (claro junto al camino) y donde se queda Italien al salir. */
export const ITALIEN_SHIP_MAP = '1-1';
export const ITALIEN_SHIP_TILE = { x: 25, y: 24 };
export const ITALIEN_OUT_TILE = { x: 27, y: 26 };
/** Dónde cayó la nave si no es el sitio de serie (admin «Nave que cae»): `italien.at.<mapa>.<x>.<y>`. */
export const ITALIEN_AT_PREFIX = 'italien.at.';

/** Mapa y casilla de los restos: los guardados al caer, o el claro de 1-1. */
export function italienShipSpot(u: UnlockService): { map: string; x: number; y: number } {
  const f = u.globalFlagsWithPrefix(ITALIEN_AT_PREFIX)[0];
  if (f) {
    const [map, x, y] = f.slice(ITALIEN_AT_PREFIX.length).split('.');
    if (map && !isNaN(+x) && !isNaN(+y)) return { map, x: +x, y: +y };
  }
  return { map: ITALIEN_SHIP_MAP, ...ITALIEN_SHIP_TILE };
}
/** Asgard: donde trabaja Italien, 3 casillas a la izquierda de Mordekai (98,67); su mesa, delante (fila de abajo). */
export const ITALIEN_BENCH_TILE = { x: 95, y: 67 };

export type ItalienStage = 'none' | 'crashed' | 'out' | 'working' | 'done';

/** Hora (ms) a la que empezó a trabajar, o 0. */
export function italienWorkStart(u: UnlockService): number {
  const f = u.globalFlagsWithPrefix(ITALIEN_WORK_PREFIX)[0];
  return f ? Number(f.slice(ITALIEN_WORK_PREFIX.length)) || 0 : 0;
}

/** ms que le quedan de trabajo (0 = terminado). */
export function italienWorkLeft(u: UnlockService, now = Date.now()): number {
  const t = italienWorkStart(u);
  return t ? Math.max(0, t + ITALIEN_WORK_MS - now) : 0;
}

export function italienStage(u: UnlockService): ItalienStage {
  if (u.isCharacterReallyUnlocked('Italien')) return 'done';
  if (italienWorkStart(u)) return 'working';
  if (u.hasFlag(ITALIEN_OUT_FLAG)) return 'out';
  if (u.hasFlag(ITALIEN_SHIP_FLAG)) return 'crashed';
  return 'none';
}

/** Admin: vuelve a empezar la historia (quita todos sus flags, también el reclutamiento). */
export function resetItalienStory(u: UnlockService): void {
  for (const f of u.globalFlagsWithPrefix(ITALIEN_WORK_PREFIX)) u.clearFlag(f, 'global');
  u.clearFlag(ITALIEN_OUT_FLAG, 'global');
  u.clearFlag(ITALIEN_SHIP_FLAG, 'global');
  for (const f of u.globalFlagsWithPrefix(ITALIEN_AT_PREFIX)) u.clearFlag(f, 'global');
  u.setCharacterUnlocked('Italien', false);
}

/** Admin: da por terminado el trabajo (el inicio pasa a hace ITALIEN_WORK_MS). */
export function finishItalienWork(u: UnlockService): void {
  if (!italienWorkStart(u)) return;
  for (const f of u.globalFlagsWithPrefix(ITALIEN_WORK_PREFIX)) u.clearFlag(f, 'global');
  u.setFlag(`${ITALIEN_WORK_PREFIX}${Date.now() - ITALIEN_WORK_MS}`, 'global');
}

/** «12:05» / «1h 3m». */
export function fmtLeft(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60), r = s % 60;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(r).padStart(2, '0')}`;
}
