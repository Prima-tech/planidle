import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { InventoryService } from './inventory.service';
import { UnlockService } from './unlock.service';
import { LOOT_TABLES } from '../physics/griddrops';
import { CityBuildService } from './city-build.service';

/**
 * Mejoras que se compran en el REFUGIO de 1-1 (capítulo 2). Cada una se compra UNA vez
 * (pestañas "Por hacer" / "Completadas"), se paga con materiales y vale para TODOS los
 * personajes: se guarda como flag de CUENTA (`refugio.up.<id>`, viaja con
 * global_data.account.unlocksGlobal). Los efectos los leen los sistemas de juego (p.ej.
 * MapUpgradesService.extraMaxEnemies para los slimes de 1-1).
 */
export interface RefugioUpgradeDef {
  id: string;
  name: string;    // clave i18n
  desc: string;    // clave i18n
  icon: string;    // ion-icon
  effect: string;  // etiqueta corta, tal cual
  cost: { name: string; qty: number }[];
}

export const REFUGIO_UPGRADES: RefugioUpgradeDef[] = [
  // +1 slime a la vez en 1-1 (todos los personajes).
  { id: 'slimeMax', name: 'REFUGIO.UP.SLIME_MAX.NAME', desc: 'REFUGIO.UP.SLIME_MAX.DESC', icon: 'people-outline', effect: '+1',
    cost: [{ name: 'Ojo de Slime', qty: 1 }] },
  // Forja: aprende su receta (cuenta) → se construye GRATIS desde Construir (que brilla
  // mientras la misión de Kugo la pida).
  { id: 'forge', name: 'REFUGIO.UP.FORGE.NAME', desc: 'REFUGIO.UP.FORGE.DESC', icon: 'hammer-outline', effect: 'Forja',
    cost: [{ name: 'Ojo de Slime', qty: 1 }] },
  // Mesa de leñador: aprende su receta (cuenta) → se construye desde Construir.
  { id: 'sawmill', name: 'REFUGIO.UP.SAWMILL.NAME', desc: 'REFUGIO.UP.SAWMILL.DESC', icon: 'construct-outline', effect: 'Tablas',
    cost: [{ name: 'Madera', qty: 5 }] },
];

export const refugioFlag = (id: string) => `refugio.up.${id}`;

@Injectable({ providedIn: 'root' })
export class RefugioService {
  private inventory = inject(InventoryService);
  private unlocks = inject(UnlockService);
  private cityBuild = inject(CityBuildService);

  readonly changes$ = new BehaviorSubject<void>(undefined);

  constructor() {
    // Inventario (materiales) o flags (compras, reinicios) cambian → refresca la ventana.
    this.inventory.changes$.subscribe(() => this.changes$.next());
    this.unlocks.changes$?.subscribe(() => this.changes$.next());
  }

  isDone(id: string): boolean { return this.unlocks.hasFlag(refugioFlag(id)); }
  pending(): RefugioUpgradeDef[] { return REFUGIO_UPGRADES.filter(u => !this.isDone(u.id)); }
  done(): RefugioUpgradeDef[] { return REFUGIO_UPGRADES.filter(u => this.isDone(u.id)); }

  have(name: string): number { return this.inventory.countByName(name); }
  canBuy(u: RefugioUpgradeDef): boolean {
    return !this.isDone(u.id) && u.cost.every(c => this.have(c.name) >= c.qty);
  }

  /** Cobra los materiales y marca la mejora (cuenta). Devuelve true si se compró. */
  buy(u: RefugioUpgradeDef): boolean {
    if (!this.canBuy(u)) return false;
    for (const c of u.cost) this.inventory.consumeByName(c.name, c.qty);
    this.unlocks.setFlag(refugioFlag(u.id), 'global');
    if (u.id === 'forge' || u.id === 'sawmill') void this.cityBuild.learn(u.id);
    this.changes$.next();
    return true;
  }

  /** Admin (Avance → Acto 2 → Inicio): deshace todas las compras del refugio. */
  resetAll(): void {
    for (const u of REFUGIO_UPGRADES) this.unlocks.clearFlag(refugioFlag(u.id), 'global');
    this.changes$.next();
  }

  /** Icono de un material: el de su tabla de botín (p.ej. Ojo de Slime) o, si no, el de
   *  algún item del inventario con ese nombre. */
  iconOf(name: string): string {
    for (const table of Object.values(LOOT_TABLES)) {
      const e = (table ?? []).find(x => x.name === name && x.icon);
      if (e) return e.icon;
    }
    return this.inventory.iconByName?.(name) ?? '';
  }

  /** Slimes extra a la vez en 1-1 (mejora "slimeMax"). */
  extraSlimes(): number { return this.isDone('slimeMax') ? 1 : 0; }
}
