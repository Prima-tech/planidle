import { COIN_SHEETS, coinMetalFor } from '../../utils/coins';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { InventoryItem, InventoryService } from 'src/app/services/inventory.service';
import { PlayerStateService } from 'src/app/services/player-state.service';
import { RegenService } from 'src/app/services/regen.service';
import { RunProgressService } from 'src/app/services/run-progress.service';
import { BUILDABLES, CityBuildService } from 'src/app/services/city-build.service';

type LogType = 'drop' | 'coin' | 'regen-hp' | 'regen-mp' | 'star' | 'recipe';

/** Icono de la casilla redonda (diseño F «píldora ligera»). */
interface LogIcon {
  src?: string;                 // png suelto
  sheet?: string;               // sprite sheet: se pinta un frame de 32px escalado
  sheetSize?: string;
  sheetPos?: string;
  ion?: string;                 // ionicon (vida, maná, estrellas, recetas)
}

interface LogEntry {
  id: number;
  key: string;           // clave de agrupación
  name: string;          // texto tras la cifra
  type: LogType;
  sum: number;           // cantidad acumulada (se pinta como «+N»)
  showSum: boolean;      // las recetas no llevan cifra
  icon: LogIcon;
  rarity: string;        // '' = común
  mergeable: boolean;
  fading: boolean;
  bumped: boolean;
  timerId: ReturnType<typeof setTimeout>;
}

let nextId = 0;
const VISIBLE_MS   = 3000;
const EXTENDED_MS  = 1500; // tiempo extra al actualizar
const FADE_MS      = 400;
const COIN_SHEET   = 'assets/sprites/resources/coin.png';   // tira de 5 frames de 16px

@Component({
  selector: 'app-game-log',
  templateUrl: './game-log.component.html',
  styleUrls: ['./game-log.component.scss'],
  standalone: false
})
export class GameLogComponent implements OnInit, OnDestroy {
  entries: LogEntry[] = [];
  private subs: Subscription[] = [];

  constructor(
    private inventoryService: InventoryService,
    private playerState: PlayerStateService,
    private translate: TranslateService,
    private regen: RegenService,
    private runProgress: RunProgressService,
    private cityBuild: CityBuildService,
  ) {}

  /** Moneda del montón (cobre/plata/oro, divisas estilo WoW). */
  coinSheet(sum: number): string { return COIN_SHEETS[coinMetalFor(sum)]; }

  ngOnInit() {
    this.subs.push(
      this.inventoryService.itemDropped$.subscribe(item => {
        this.push({
          key:       item.name,
          name:      item.name,
          type:      'drop',
          sum:       item.sum ?? 1,
          mergeable: item.mergeable ?? false,
          icon:      this.itemIcon(item),
          rarity:    item.rarity && item.rarity !== 'common' ? item.rarity : '',
        });
      }),
      this.playerState.coinDropped$.subscribe(amount => {
        this.push({
          key:       '__coins__',
          name:      this.translate.instant('GAME_LOG.COINS'),
          type:      'coin',
          sum:       amount,
          mergeable: true,
          icon:      { sheet: COIN_SHEET },
        });
      }),
      this.regen.regenTick$.subscribe(({ hp, mp }) => {
        if (hp > 0) {
          this.push({ key: '__regen_hp__', name: this.translate.instant('STAT.HP'), type: 'regen-hp',
                      sum: hp, mergeable: true, icon: { ion: 'heart' } });
        }
        if (mp > 0) {
          this.push({ key: '__regen_mp__', name: this.translate.instant('STAT.MANA'), type: 'regen-mp',
                      sum: mp, mergeable: true, icon: { ion: 'water' } });
        }
      }),
      // Estrellas del Modo Exploración: cada recogida física suma a una sola línea.
      this.runProgress.starPicked$.subscribe(amount => {
        this.push({
          key:       '__stars__',
          name:      this.translate.instant('GAME_LOG.STARS'),
          type:      'star',
          sum:       amount,
          mergeable: true,
          icon:      { ion: 'star' },
        });
      }),
      // Receta de construcción aprendida: píldora verde con lo que ya puedes levantar.
      this.cityBuild.learned$.subscribe(type => {
        const def = BUILDABLES.find(b => b.type === type);
        const name = def ? this.translate.instant(def.name) : type;
        this.push({
          key:       `__recipe_${type}__`,
          name:      `${this.translate.instant('GAME_LOG.RECIPE_LEARNED')}: ${name}`,
          type:      'recipe',
          sum:       1,
          showSum:   false,
          mergeable: false,
          icon:      { ion: 'reader' },
        });
      }),
    );
  }

  ngOnDestroy() {
    this.subs.forEach(s => s.unsubscribe());
  }

  trackById(_: number, e: LogEntry) { return e.id; }

  /** Icono del objeto: png suelto o frame de su sprite sheet (mismas cuentas que el inventario). */
  private itemIcon(item: InventoryItem): LogIcon {
    if (item.iconSheet != null) {
      const cols = item.iconFrameCols ?? 12;
      const fs   = item.iconFrameSize ?? 32;
      const cs   = item.iconContentSize ?? fs;
      const k    = 32 / cs;
      const f    = item.iconFrame ?? 0;
      return {
        sheet:     item.iconSheet,
        sheetSize: `${cols * fs * k}px auto`,
        sheetPos:  `-${(f % cols) * fs * k}px -${Math.floor(f / cols) * fs * k}px`,
      };
    }
    return item.icon ? { src: item.icon } : {};
  }

  private push(data: { key: string; name: string; type: LogType; sum: number; mergeable: boolean;
                       icon: LogIcon; rarity?: string; showSum?: boolean }) {
    // Buscar entrada existente agrupable (misma clave, stackeable, no desapareciendo)
    const existing = data.mergeable
      ? this.entries.find(e => e.key === data.key && !e.fading)
      : null;

    if (existing) {
      existing.sum += data.sum;
      if (data.type !== 'star') this.bump(existing);   // estrellas: sin "flashazo" al acumular
      this.scheduleRemoval(existing, VISIBLE_MS + EXTENDED_MS);
    } else {
      const entry: LogEntry = {
        id:        nextId++,
        key:       data.key,
        name:      data.name,
        type:      data.type,
        sum:       data.sum,
        showSum:   data.showSum ?? true,
        icon:      data.icon,
        rarity:    data.rarity ?? '',
        mergeable: data.mergeable,
        fading:    false,
        bumped:    false,
        timerId:   null,
      };
      this.entries.push(entry);
      this.scheduleRemoval(entry, VISIBLE_MS);
    }
  }

  private bump(entry: LogEntry) {
    entry.bumped = false;
    // Fuerza el reflow para reiniciar la animación CSS
    setTimeout(() => { entry.bumped = true; }, 10);
    setTimeout(() => { entry.bumped = false; }, 410);
  }

  private scheduleRemoval(entry: LogEntry, delay: number) {
    clearTimeout(entry.timerId);
    entry.fading = false;
    entry.timerId = setTimeout(() => {
      entry.fading = true;
      setTimeout(() => {
        this.entries = this.entries.filter(e => e.id !== entry.id);
      }, FADE_MS);
    }, delay);
  }
}
