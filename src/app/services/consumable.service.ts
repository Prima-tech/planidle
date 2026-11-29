import { inject, Injectable } from '@angular/core';
import { InventoryItem, InventoryService } from './inventory.service';
import { PlayerBridgeService } from './player-bridge.service';
import { PlayerStateService } from './player-state.service';
import { ITEM_CATALOG } from '../physics/griddrops';

/** Prefijo de una ranura del HUD que lleva un OBJETO (poción) en vez de una habilidad. */
export const HUD_ITEM_PREFIX = 'item:';

/** Recarga de cada poción usada desde el HUD (por nombre de objeto). */
const HUD_POTION_COOLDOWN_MS = 10_000;

/**
 * Consumibles (pociones): qué restauran, si se pueden equipar en el HUD y cómo se usan.
 * Una poción es cualquier objeto de categoría 'Poción' con `stats.healing` (vida) y/o
 * `stats.mana` (maná). Se gasta del inventario por nombre.
 */
@Injectable({ providedIn: 'root' })
export class ConsumableService {
  private inventory   = inject(InventoryService);
  private playerBridge = inject(PlayerBridgeService);
  private playerState = inject(PlayerStateService);

  private lastUse: Record<string, number> = {};

  /** ¿Se puede equipar en una ranura del HUD? Hoy solo las pociones. */
  isEquippable(item: Pick<InventoryItem, 'category' | 'stats'> | null | undefined): boolean {
    if (!item || item.category !== 'Poción') return false;
    return (item.stats?.['healing'] ?? 0) > 0 || (item.stats?.['mana'] ?? 0) > 0;
  }

  /** ¿Tiene efecto al usarlo? (vida y/o maná). */
  isConsumable(item: Pick<InventoryItem, 'stats'> | null | undefined): boolean {
    return (item?.stats?.['healing'] ?? 0) > 0 || (item?.stats?.['mana'] ?? 0) > 0;
  }

  /** Aplica el efecto de unos stats de poción. Devuelve false si no había nada que
   *  restaurar (vida y maná ya llenos de lo que da): así no se gasta en balde. */
  apply(stats: Record<string, number> | undefined): boolean {
    const heal = stats?.['healing'] ?? 0;
    const mana = stats?.['mana'] ?? 0;
    const status = this.playerBridge.player?.status;
    const st = this.playerState.snapshot();
    const hpMissing = !!status && status.HP < status.HPMax;
    const mpMissing = st.mp < st.mpMax;
    const useHp = heal > 0 && hpMissing;
    const useMp = mana > 0 && mpMissing;
    if (!useHp && !useMp) return false;
    if (useHp) this.playerBridge.healPlayer(heal, true);
    if (useMp) this.playerState.setMp(Math.min(st.mp + mana, st.mpMax), st.mpMax);
    return true;
  }

  // ── Pociones en el HUD ─────────────────────────────────────────────────────────

  /** Nombre del objeto de una ranura del HUD (`item:<nombre>`), o null si es una habilidad. */
  itemNameOf(slotValue: string | null | undefined): string | null {
    return slotValue?.startsWith(HUD_ITEM_PREFIX) ? slotValue.slice(HUD_ITEM_PREFIX.length) : null;
  }

  /** Datos de catálogo de un objeto por nombre (icono y stats aunque no quede ninguno). */
  catalogEntry(name: string) {
    return ITEM_CATALOG.find(e => e.name === name) ?? null;
  }

  count(name: string): number {
    return this.inventory.countByName(name);
  }

  /** Usa una unidad desde el HUD: necesita existencias, recarga lista y algo que curar. */
  useFromHud(name: string): boolean {
    if (this.cooldownRatio(name) > 0) return false;
    if (this.count(name) <= 0) return false;
    const entry = this.catalogEntry(name);
    if (!entry || !this.apply(entry.stats as Record<string, number>)) return false;
    this.inventory.consumeByName(name, 1);
    this.lastUse[name] = Date.now();
    return true;
  }

  /** 0 = lista, 1 = recién usada. */
  cooldownRatio(name: string): number {
    const elapsed = Date.now() - (this.lastUse[name] ?? 0);
    return Math.max(0, 1 - elapsed / HUD_POTION_COOLDOWN_MS);
  }

  cooldownRemaining(name: string): number {
    const elapsed = Date.now() - (this.lastUse[name] ?? 0);
    return Math.max(0, (HUD_POTION_COOLDOWN_MS - elapsed) / 1000);
  }
}
