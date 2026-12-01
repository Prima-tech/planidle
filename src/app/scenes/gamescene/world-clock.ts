// Reloj del mundo: un día de juego dura GAME_DAY_MS reales (24 min → 1 h de juego = 1 min).
// Se deriva de Date.now(), así que es el mismo en todas las escenas, sobrevive a recargas
// y no hay que guardarlo. Lo usan el ciclo día/noche del mapa (ambient-fx.ts) y el reloj
// bajo el minimapa (LayoutComponent).

export const GAME_DAY_MS = 24 * 60 * 1000;

/** Desfase para pruebas (consola: `__gameClockShift(horas)` adelanta el reloj). */
let shiftMs = 0;
(globalThis as any).__gameClockShift = (hours: number) => { shiftMs += hours * GAME_DAY_MS / 24; return formatGameClock(); };

/** Minuto del día de juego (0..1440, con decimales). */
export function gameMinuteOfDay(now = Date.now()): number {
  return (((now + shiftMs) % GAME_DAY_MS) / GAME_DAY_MS) * 1440;
}

/** Número de día de juego (para sortear cosas «de ese día», como la niebla matinal). */
export function gameDayIndex(now = Date.now()): number {
  return Math.floor((now + shiftMs) / GAME_DAY_MS);
}

const pad = (n: number) => (n < 10 ? '0' : '') + n;

/** «HH:MM» del reloj de juego. */
export function formatGameClock(now = Date.now()): string {
  const m = Math.floor(gameMinuteOfDay(now));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

// Color con el que se MULTIPLICA la escena a cada hora (blanco = luz de día normal).
// Noche azulada, amanecer y atardecer anaranjados.
const NIGHT = 0x7480b8;
const TINT_KEYS: [number, number][] = [
  [0, NIGHT], [300, NIGHT], [360, 0xb7a3b8], [420, 0xf2c4a0], [480, 0xffffff],
  [1050, 0xffffff], [1110, 0xf7c49a], [1170, 0xc79a98], [1230, NIGHT], [1440, NIGHT],
];
// Cuánto es de noche (0..1): enciende luces y luciérnagas, espanta pájaros y mariposas.
const NIGHT_KEYS: [number, number][] = [
  [0, 1], [300, 1], [400, 0], [1110, 0], [1220, 1], [1440, 1],
];

function lerpKeys(keys: [number, number][], m: number): [number, number, number] {
  for (let i = 1; i < keys.length; i++) {
    if (m <= keys[i][0]) {
      const [m0, v0] = keys[i - 1], [m1, v1] = keys[i];
      return [v0, v1, (m - m0) / (m1 - m0 || 1)];
    }
  }
  const last = keys[keys.length - 1][1];
  return [last, last, 0];
}

/** Mezcla dos colores 0xRRGGBB (t = 0..1). */
export function lerpColor(a: number, b: number, t: number): number {
  const r = ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t;
  const g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t;
  const bl = (a & 255) + ((b & 255) - (a & 255)) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

export interface Daylight {
  /** Color multiplicador de la escena (0xffffff = sin cambio). */
  tint: number;
  /** 0 = pleno día, 1 = noche cerrada. */
  night: number;
}

export function daylightAt(minute: number): Daylight {
  const [c0, c1, tc] = lerpKeys(TINT_KEYS, minute);
  const [n0, n1, tn] = lerpKeys(NIGHT_KEYS, minute);
  return { tint: lerpColor(c0, c1, tc), night: n0 + (n1 - n0) * tn };
}

/** ¿Es de noche ahora (para el icono luna/sol del reloj)? */
export function isGameNight(now = Date.now()): boolean {
  return daylightAt(gameMinuteOfDay(now)).night >= 0.5;
}

// Fases del día para el reloj del minimapa (minutos de juego; 1 h de juego = 1 min real).
export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';
const PHASES: [DayPhase, number, number][] = [
  ['dawn', 300, 480],     // 05:00–08:00 → 3 min reales
  ['day', 480, 1050],     // 08:00–17:30 → 9,5 min
  ['dusk', 1050, 1230],   // 17:30–20:30 → 3 min
  ['night', 1230, 1740],  // 20:30–05:00 (del día siguiente) → 8,5 min
];

/** Fase actual y minutos REALES (redondeados hacia arriba) que le quedan. */
export function gameDayPhase(now = Date.now()): { phase: DayPhase; realMinLeft: number } {
  let m = gameMinuteOfDay(now);
  if (m < 300) m += 1440;
  const [phase, , end] = PHASES.find(([, a, b]) => m >= a && m < b) ?? PHASES[3];
  const realMinLeft = Math.max(1, Math.ceil((end - m) * (GAME_DAY_MS / 1440) / 60000));
  return { phase, realMinLeft };
}
