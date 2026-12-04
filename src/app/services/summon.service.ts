import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { LootEntry } from 'src/app/physics/griddrops';
import type { WeatherKind } from 'src/app/scenes/gamescene/ambient-fx';

@Injectable({ providedIn: 'root' })
export class SummonService {
  readonly request$    = new Subject<string>();
  readonly itemDrop$   = new Subject<LootEntry>();
  /** Admin → Objetos → Animales: id de FARM_ANIMALS a soltar junto al jugador. */
  readonly animal$     = new Subject<string>();
  /** Admin › Clima: clima forzado en los mapas (null = automático). Se mantiene al cambiar de mapa. */
  readonly weather$    = new BehaviorSubject<WeatherKind | null>(null);
  /** Admin › Clima y animaciones: animación a lanzar junto al jugador ('ship-crash'). */
  readonly animation$  = new Subject<string>();
  /** Emite el índice de cofre (0-8) para spawnear en el mapa. */
  readonly chestSpawn$    = new Subject<number>();
  /** Emite el ID del cofre de ciudad que el jugador acaba de abrir. Cada cofre
   *  tiene su propio almacén independiente identificado por este ID. */
  readonly townChestOpen$        = new Subject<string>();
  /** ID del cofre de ciudad cuya ventana está abierta (null = ninguna). */
  readonly townChestIsOpen$      = new BehaviorSubject<string | null>(null);
  /** Phaser pide a Angular que cierre la ventana del cofre (jugador se aleja). */
  readonly townChestCloseRequest$ = new Subject<void>();

  summon(enemyType: string): void {
    this.request$.next(enemyType);
  }

  summonAnimal(id: string): void {
    this.animal$.next(id);
  }

  playAnimation(id: string): void {
    this.animation$.next(id);
  }

  setWeather(k: WeatherKind | null): void {
    this.weather$.next(k);
  }

  dropItem(entry: LootEntry): void {
    this.itemDrop$.next(entry);
  }

  spawnChest(index: number): void {
    this.chestSpawn$.next(index);
  }
}
