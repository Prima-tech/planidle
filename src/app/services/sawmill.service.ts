import { Injectable } from '@angular/core';
import { WorkbenchRecipe, WorkbenchService } from './workbench.service';

/** Nombre de la madera / tabla de un tier (1 = sin sufijo, como en el catálogo). */
const woodName = (t: number) => (t === 1 ? 'Madera' : `Madera Tier ${t}`);
export const plankName = (t: number) => (t === 1 ? 'Tabla' : `Tabla Tier ${t}`);

/** Madera que pide cada tabla. */
export const SAWMILL_WOOD_PER_PLANK = 2;

/** Recetas de la mesa de leñador: una por tier, sierra la madera de ese tier en tablas. */
export const SAWMILL_RECIPES: WorkbenchRecipe[] = [1, 2, 3, 4, 5, 6, 7, 8].map(t => ({
  id: `plank_t${t}`,
  result: plankName(t),
  cost: [{ name: woodName(t), qty: SAWMILL_WOOD_PER_PLANK }],
}));

/**
 * Mesa de leñador: la misma mecánica que la mesa de trabajo (lotes con tiempo, nivel,
 * EXP y talentos de velocidad / ahorro / doble objeto) pero con SUS recetas y SU nivel.
 * Hereda toda la lógica de WorkbenchService; la ventana es SawmillWindowComponent.
 */
@Injectable({ providedIn: 'root' })
export class SawmillService extends WorkbenchService {
  override readonly recipes: WorkbenchRecipe[] = SAWMILL_RECIPES;
  protected override get storageKey(): string { return 'sawmill_state_v1'; }
}
