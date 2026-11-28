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

  get shipPlanet(): string { return this._shipPlanet; }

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
