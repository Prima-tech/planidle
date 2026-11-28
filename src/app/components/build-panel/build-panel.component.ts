import { Component, ElementRef, HostListener, inject } from '@angular/core';
import { AdminService } from 'src/app/services/admin.service';
import { BuildCategory, BuildableDef, CityBuildService } from 'src/app/services/city-build.service';
import { WorldService } from 'src/app/services/world.service';

/** Filtro de la rejilla: todo o una categoría. */
type BuildFilter = 'all' | BuildCategory;

/** Ficha de la rejilla: el construible y si aún está bloqueado (sin receta). */
interface BuildCard {
  def: BuildableDef;
  locked: boolean;
}

@Component({
  selector: 'app-build-panel',
  templateUrl: './build-panel.component.html',
  styleUrls: ['./build-panel.component.scss'],
  standalone: false,
})
export class BuildPanelComponent {

  private cityBuild = inject(CityBuildService);
  private admin = inject(AdminService);
  private world = inject(WorldService);

  /** Fuera de Asgard: el menú se puede mirar, pero los edificios solo se levantan allí. */
  get outsideCity(): boolean {
    return this.world.currentMap$.value?.id !== 'hogar';
  }
  /** Categorías: pestañas flotantes a la derecha (icono + título). */
  readonly FILTERS: { key: BuildFilter; label: string; icon: string }[] = [
    { key: 'all',     label: 'BUILD.CAT_ALL',     icon: 'grid-outline' },
    { key: 'craft',   label: 'BUILD.CAT_CRAFT',   icon: 'hammer-outline' },
    { key: 'storage', label: 'BUILD.CAT_STORAGE', icon: 'archive-outline' },
    { key: 'trade',   label: 'BUILD.CAT_TRADE',   icon: 'storefront-outline' },
  ];
  filter: BuildFilter = 'all';

  /** Edificio con la ficha de información abierta (null = cerrada). */
  selected: BuildableDef | null = null;
  infoStyle: { [key: string]: string } = {};
  private host = inject(ElementRef) as ElementRef<HTMLElement>;

  readonly CHEST_FRAME_SIZE = 32;
  readonly CHEST_COLS       = 10;

  setFilter(f: BuildFilter): void {
    this.filter = f;
    this.selected = null;
  }

  /** Fichas de la rejilla: primero lo aprendido (también lo que ya está al máximo, que se
   *  ve pero no deja construir otro), luego lo que aún no tiene receta, en silueta y con
   *  candado (no desvela qué es).
   *  En modo admin, el catálogo entero construible (lo que hacía la antigua pestaña Admin). */
  get cards(): BuildCard[] {
    const inFilter = (d: BuildableDef) => this.filter === 'all' || (d.category ?? 'craft') === this.filter;
    const defs = this.cityBuild.buildables.filter(inFilter);
    if (this.admin.isAdmin) return defs.map(def => ({ def, locked: false }));
    const open   = defs.filter(d => this.cityBuild.isAvailable(d));
    const locked = defs.filter(d => !this.cityBuild.isAvailable(d));
    return [...open.map(def => ({ def, locked: false })), ...locked.map(def => ({ def, locked: true }))];
  }

  trackCard(_: number, c: BuildCard): string { return c.def.type; }

  /** ¿Hay edificios colocados que se puedan mover? */
  get hasBuildings(): boolean {
    return this.cityBuild.hasBuildings();
  }

  /** Guía: el banco de trabajo aprendido y sin construir brilla ("constrúyeme"). */
  isGuide(def: BuildableDef): boolean {
    return def.type === this.cityBuild.guideType() && this.cityBuild.isGuideBuild(def.type);
  }

  /** Tocar una casilla abre (o cierra) su ficha de información, como la ficha de objeto:
   *  arriba del todo, a la derecha de la ventana y por fuera de las pestañas flotantes.
   *  Lo bloqueado no se desvela. */
  pick(card: BuildCard): void {
    if (card.locked) return;
    if (this.selected === card.def) { this.selected = null; return; }
    this.selected = card.def;
    const rect = this.host.nativeElement.getBoundingClientRect();
    this.infoStyle = { top: Math.max(8, rect.top) + 'px', left: (rect.right + 52) + 'px' };
  }

  /** Cierra la ficha al tocar fuera de las casillas y de la propia ficha. */
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.selected) return;
    const target = event.target as HTMLElement;
    if (target.closest('.bp-cell') || target.closest('.bp-info')) return;
    this.selected = null;
  }

  /** Construir desde la ficha: arranca el ghost (el footer cierra todas las ventanas). */
  build(): void {
    const def = this.selected;
    if (!def || this.isMaxed(def) || this.outsideCity) return;
    this.selected = null;
    this.cityBuild.startPlacement(def);
  }

  /** Etiqueta de la categoría (la misma que el filtro). */
  catKey(def: BuildableDef): string {
    return 'BUILD.CAT_' + (def.category ?? 'craft').toUpperCase();
  }

  descKey(def: BuildableDef): string {
    return 'BUILD.DESC.' + def.type.toUpperCase();
  }

  builtCount(def: BuildableDef): number {
    return this.cityBuild.countBuilt(def.type);
  }

  buildLimit(def: BuildableDef): number {
    return this.cityBuild.buildLimit(def.type);
  }

  /** Ya tiene el máximo de este tipo: la ficha lo marca y Construir se desactiva.
   *  En modo admin no hay tope (para probar). */
  isMaxed(def: BuildableDef): boolean {
    return !this.admin.isAdmin && this.cityBuild.isAtLimit(def.type);
  }

  /** Entra en modo "mover edificio": pinchar un edificio del mapa lo edita. */
  startMove(): void {
    this.cityBuild.startMoveMode();
  }

  /** Entra en modo "borrar edificio": pinchar un edificio pide confirmación. */
  startDelete(): void {
    this.cityBuild.startDeleteMode();
  }

  /** Sprite del edificio encajado en una casilla de `box` px (lado mayor = box), sin deformar.
   *  Cacheado por tipo y tamaño para no crear objetos nuevos en cada detección de cambios. */
  cellSpriteStyle(def: BuildableDef, box = 40): Record<string, string> {
    const key = `${def.type}@${box}`;
    const hit = this.spriteCache.get(key);
    if (hit) return hit;
    let style: Record<string, string>;
    if (def.previewSrc && def.previewSheet) {
      const r = def.previewSrc, sheet = def.previewSheet;
      const s = box / Math.max(r.w, r.h);
      style = {
        'background-image':    `url(${def.previewUrl})`,
        'background-size':     `${sheet.w * s}px ${sheet.h * s}px`,
        'background-position': `-${r.x * s}px -${r.y * s}px`,
        width:  `${r.w * s}px`,
        height: `${r.h * s}px`,
      };
    } else {
      const size = this.CHEST_FRAME_SIZE;
      const s = box / size;
      style = {
        'background-image':    `url(assets/sprites/resources/${def.spriteKey}.png)`,
        'background-size':     `${this.CHEST_COLS * size * s}px auto`,
        'background-position': `-${def.frame * size * s}px 0px`,
        width:  `${box}px`,
        height: `${box}px`,
      };
    }
    this.spriteCache.set(key, style);
    return style;
  }
  private spriteCache = new Map<string, Record<string, string>>();

  /** Recorte del frame para el preview de la ficha.
   *  - Con `previewSrc` (estaciones): recorte explícito en px de la hoja `previewUrl`.
   *  - Sin él (cofre/tienda): rejilla por defecto de la hoja 'chests' (10 cols, 32×32, ×2). */
  frameStyle(def: BuildableDef): Record<string, string> {
    if (def.previewSrc && def.previewSheet) {
      const s = def.previewScale ?? 1;
      const r = def.previewSrc, sheet = def.previewSheet;
      return {
        'background-image':    `url(${def.previewUrl})`,
        'background-repeat':   'no-repeat',
        'background-size':     `${sheet.w * s}px ${sheet.h * s}px`,
        'background-position': `-${r.x * s}px -${r.y * s}px`,
        'image-rendering':     'pixelated',
        'width':               `${r.w * s}px`,
        'height':              `${r.h * s}px`,
      };
    }
    const scale = def.previewScale ?? 2;
    const size  = this.CHEST_FRAME_SIZE;
    return {
      'background-image':    `url(assets/sprites/resources/${def.spriteKey}.png)`,
      'background-repeat':   'no-repeat',
      'background-size':     `${this.CHEST_COLS * size * scale}px auto`,
      'background-position': `-${def.frame * size * scale}px 0px`,
      'image-rendering':     'pixelated',
      'width':               `${size * scale}px`,
      'height':              `${size * scale}px`,
    };
  }
}
