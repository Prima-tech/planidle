import { Component, OnDestroy, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { PlayerStateService } from 'src/app/services/player-state.service';
import { AccountShopService, ACCOUNT_SHOP_ITEMS, AccountShopItem } from 'src/app/services/account-shop.service';

@Component({
  selector: 'app-shop',
  templateUrl: './shop.component.html',
  styleUrls: ['./shop.component.scss'],
  standalone: false
})
export class ShopComponent implements OnDestroy {
  private playerState = inject(PlayerStateService);
  private accountShop = inject(AccountShopService);

  readonly items = ACCOUNT_SHOP_ITEMS;
  /** Icono de los sets de equipo (todos los artículos de hoy son sets). */
  readonly icon = 'assets/icon/placeholder/torso.png';

  /** Moneda de la tienda premium: la Marca del condenado (misma que el inventario). */
  readonly specialCoins$ = this.playerState.specialCoins$;
  private coins = 0;
  private coinsSub: Subscription = this.specialCoins$.subscribe(v => this.coins = v);

  /** Artículo mostrado en el detalle: de entrada, el primero que aún se puede comprar. */
  selected: AccountShopItem | null =
    this.items.find(i => !this.owned(i.id) && !this.isLocked(i)) ?? this.items[0] ?? null;

  ngOnDestroy(): void { this.coinsSub.unsubscribe(); }

  select(item: AccountShopItem): void { this.selected = item; }

  owned(id: string): boolean { return this.accountShop.isPurchased(id); }
  isLocked(item: AccountShopItem): boolean {
    return !this.owned(item.id) && !this.accountShop.requirementMet(item);
  }
  canBuy(item: AccountShopItem): boolean {
    return this.coins >= item.price && this.accountShop.requirementMet(item);
  }
  buy(id: string): void {
    if (!this.accountShop.buy(id)) return;
    // Tras comprar, pasa al siguiente artículo disponible (p. ej. II → III).
    const next = this.items.find(i => !this.owned(i.id) && !this.isLocked(i));
    if (next) this.selected = next;
  }

  /** Número romano del set (chapita de la casilla): «equip_set_2» → «II». */
  tier(item: AccountShopItem): string {
    const n = Number(item.id.match(/(\d+)$/)?.[1] ?? 0);
    return ['', 'I', 'II', 'III', 'IV', 'V'][n] ?? String(n);
  }

  reqNameKey(item: AccountShopItem): string {
    return this.items.find(i => i.id === item.requires)?.nameKey ?? '';
  }
}
