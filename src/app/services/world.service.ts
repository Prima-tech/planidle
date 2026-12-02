import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { HOME_PLANET, MAP_REGISTRY, MapConfig, PLANET_BIOME, asgardOn } from '../scenes/gamescene/map-config';

/** Dónde está posada la nave (Asgard). De momento se guarda en el dispositivo. */
const SHIP_KEY = 'ship_planet';

@Injectable({ providedIn: 'root' })
export class WorldService {
  private currentMapId = 'hogar';
  /** Planeta donde está la nave: decide el anillo de bioma que rodea el núcleo de Asgard. */
  private _shipPlanet = WorldService.readShipPlanet();
  readonly currentMap$ = new BehaviorSubject<MapConfig>(this.config('hogar'));

  /** Casilla (de los pies) del jugador en el mapa actual; la escena la actualiza cada frame
   *  y viaja en el snapshot del personaje. */
  private livePos: { mapId: string; x: number; y: number; px?: number; py?: number } | null = null;
  /** Sitio donde reaparecer al cargar el personaje (login). Solo vale para la PRIMERA
   *  entrada tras cargar: morir o cambiar de mapa entra por la entrada oficial. */
  private resumePos: { mapId: string; x: number; y: number } | null = null;

  get shipPlanet(): string { return this._shipPlanet; }

  /** `px`/`py` = el punto exacto (píxeles del mapa) donde apoya los pies: con él los
   *  aliados aparecen justo donde se dejó al personaje, no solo en su casilla. */
  rememberPos(mapId: string, x: number, y: number, px?: number, py?: number): void {
    const p = this.livePos;
    if (p && p.mapId === mapId && p.x === x && p.y === y && p.px === px && p.py === py) return;
    this.livePos = { mapId, x, y, px, py };
  }

  /** Posición a guardar (solo si es del mapa actual). */
  positionSnapshot(): { x: number; y: number; px?: number; py?: number } | null {
    const p = this.livePos;
    if (!p || p.mapId !== this.currentMapId) return null;
    return p.px === undefined ? { x: p.x, y: p.y } : { x: p.x, y: p.y, px: Math.round(p.px), py: Math.round(p.py) };
  }

  /** Al cargar un personaje: dónde estaba en su mapa guardado. */
  restorePosition(mapId: string, p: { x: number; y: number; px?: number; py?: number } | null | undefined): void {
    this.resumePos = p ? { mapId, x: p.x, y: p.y } : null;
    this.livePos = p ? { mapId, x: p.x, y: p.y, px: p.px, py: p.py } : null;
  }

  /** Portal con `arriveAt`: casilla donde aparecer en el mapa destino (una sola vez). */
  private arrival: { mapId: string; x: number; y: number } | null = null;
  setArrival(mapId: string, at?: { x: number; y: number }): void {
    this.arrival = at ? { mapId, x: at.x, y: at.y } : null;
  }
  takeArrival(mapId: string): { x: number; y: number } | null {
    const a = this.arrival;
    this.arrival = null;
    return a && a.mapId === mapId ? { x: a.x, y: a.y } : null;
  }

  /** La escena lo pide al crearse: devuelve el sitio de reaparición (una sola vez). */
  takeResumePos(mapId: string): { x: number; y: number } | null {
    const p = this.resumePos;
    this.resumePos = null;
    return p && p.mapId === mapId ? { x: p.x, y: p.y } : null;
  }

  getCurrentMap(): MapConfig {
    return this.config(this.currentMapId);
  }

  setCurrentMap(id: string): void {
    this.currentMapId = id;
    this.currentMap$.next(this.config(id));
  }

  /** Lleva la nave a otro planeta. El núcleo (lo construido y todo lo de Asgard) viaja con
   *  ella; solo cambia el anillo exterior. Devuelve true si de verdad cambió de planeta. */
  moveShip(planetId: string): boolean {
    if (!PLANET_BIOME[planetId] || planetId === this._shipPlanet) return false;
    this._shipPlanet = planetId;
    try { localStorage.setItem(SHIP_KEY, planetId); } catch { /* sin almacenamiento: dura la sesión */ }
    if (this.currentMapId === 'hogar') this.currentMap$.next(this.config('hogar'));
    return true;
  }

  /** Config de un mapa; Asgard sale con el anillo del planeta donde está la nave. */
  private config(id: string): MapConfig {
    return id === 'hogar' ? asgardOn(this._shipPlanet) : MAP_REGISTRY[id];
  }

  private static readShipPlanet(): string {
    try {
      const v = localStorage.getItem(SHIP_KEY);
      return v && PLANET_BIOME[v] ? v : HOME_PLANET;
    } catch {
      return HOME_PLANET;
    }
  }
}
