import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { MINIMAP_STYLE_ATTR, MINIMAP_STYLE_EVENT } from '../scenes/gamescene/constants';

/**
 * Estilo visual (tema) de TODA la app. Selector en Ajustes (un botón por estilo,
 * uno activo a la vez). Se persiste en localStorage y se aplica pintando el
 * atributo `data-appstyle` en <html>; las piezas que quieran variar por tema usan
 * `:host-context([data-appstyle="cyberpunk"]) …` en su SCSS.
 *
 * - `wood` es el estilo PRINCIPAL (por defecto). Toda pieza nueva se maqueta en
 *   wood salvo indicación expresa.
 * - El resto de estilos redefinen la barra de vida (top-bar) y, algunos, el
 *   bocadillo de diálogo. Lo que no tenga override cae al look wood automáticamente
 *   (base sin `:host-context`).
 */
export type AppStyleId = 'wood' | 'oscuro' | 'cyberpunk' | 'arcano' | 'sangre' | 'holo' | 'real' | 'sylvan' | 'ember' | 'desert' | 'jrpg';

export interface AppStyleDef {
  id: AppStyleId;
  nameKey: string;   // clave i18n del nombre del botón
}

export const APP_STYLES: AppStyleDef[] = [
  { id: 'wood', nameKey: 'SETTINGS.STYLE.WOOD' },
  { id: 'oscuro', nameKey: 'SETTINGS.STYLE.DARK_WOOD' },   // negro grisáceo + hierro + oro (src/theme/_menus.scss, slate)
  { id: 'cyberpunk', nameKey: 'SETTINGS.STYLE.CYBERPUNK' },
  { id: 'arcano', nameKey: 'SETTINGS.STYLE.ARCANE' },
  { id: 'sangre', nameKey: 'SETTINGS.STYLE.BLOOD' },
  { id: 'holo', nameKey: 'SETTINGS.STYLE.HOLO' },
  { id: 'real', nameKey: 'SETTINGS.STYLE.ROYAL' },
  { id: 'sylvan', nameKey: 'SETTINGS.STYLE.SYLVAN' },
  { id: 'ember', nameKey: 'SETTINGS.STYLE.EMBER' },
  { id: 'desert', nameKey: 'SETTINGS.STYLE.DESERT' },
  { id: 'jrpg', nameKey: 'SETTINGS.STYLE.JRPG' },
];

/**
 * Estilo de la BARRA DE VIDA (top-bar + info de mapa), independiente del tema.
 * `default` = la del tema activo (no pinta nada). El resto pinta `data-hpbar` en
 * <html> y top-bar.component.scss lo sobrescribe encima del tema.
 */
export type HpBarStyleId = 'default' | 'blason' | 'hierro' | 'cristal' | 'jrpg' | 'reliquia';

export const HP_BAR_STYLES: { id: HpBarStyleId; nameKey: string }[] = [
  { id: 'default', nameKey: 'SETTINGS.HP_BAR.DEFAULT' },
  { id: 'blason', nameKey: 'SETTINGS.HP_BAR.CREST' },
  { id: 'hierro', nameKey: 'SETTINGS.HP_BAR.IRON' },
  { id: 'cristal', nameKey: 'SETTINGS.HP_BAR.GLASS' },
  { id: 'jrpg', nameKey: 'SETTINGS.HP_BAR.JRPG' },
  { id: 'reliquia', nameKey: 'SETTINGS.HP_BAR.RELIC' },
];

/** Estilo del MINIMAPA, independiente del tema. 'runas' (por defecto) = aro de piedra con runas,
 *  filete de madera y botones de piedra rúnica; 'brujula' = aro de latón de brújula con
 *  botones de madera en arco; 'default' = aro de piedra antiguo; el
 *  resto = mapa cuadrado en un panel (marco con barra, botones arriba, esquinas de hierro,
 *  medallón). Geometría en MM_GEOMETRY (mobile-hud) + layout.component.scss. */
export type MinimapStyleId = 'default' | 'runas' | 'brujula' | 'marco' | 'cabecera' | 'esquinas' | 'medallon';

export const MINIMAP_STYLES: { id: MinimapStyleId; nameKey: string }[] = [
  { id: 'runas', nameKey: 'SETTINGS.MINIMAP.RUNES' },
  { id: 'brujula', nameKey: 'SETTINGS.MINIMAP.COMPASS' },
  { id: 'default', nameKey: 'SETTINGS.MINIMAP.DEFAULT' },
  { id: 'marco', nameKey: 'SETTINGS.MINIMAP.FRAME' },
  { id: 'cabecera', nameKey: 'SETTINGS.MINIMAP.TOP_BUTTONS' },
  { id: 'esquinas', nameKey: 'SETTINGS.MINIMAP.IRON_CORNERS' },
  { id: 'medallon', nameKey: 'SETTINGS.MINIMAP.MEDALLION' },
];

/** Estilo de los BOCADILLOS de diálogo de los NPC (npc-dialogue), independiente del
 *  tema. 'default' = el del tema activo; 'runa' = losa rúnica (piedra oscura + cian).
 *  Pinta `data-dialogue` en <html>; overrides al final de npc-dialogue.component.scss. */
export type DialogueStyleId = 'default' | 'runa';

export const DIALOGUE_STYLES: { id: DialogueStyleId; nameKey: string }[] = [
  { id: 'default', nameKey: 'SETTINGS.DIALOGUE.DEFAULT' },
  { id: 'runa', nameKey: 'SETTINGS.DIALOGUE.RUNE' },
];

const DIALOGUE_KEY = 'dialogue_style';
const DIALOGUE_ATTR = 'data-dialogue';

const MINIMAP_KEY = 'minimap_style_v2';   // v2: el nuevo defecto (runas) pisa lo guardado antes

const HP_BAR_KEY = 'hpbar_style';
const HP_BAR_ATTR = 'data-hpbar';

const STORAGE_KEY = 'app_style';
const ATTR = 'data-appstyle';
const DEFAULT: AppStyleId = 'wood';

@Injectable({ providedIn: 'root' })
export class AppStyleService {

  readonly styles = APP_STYLES;
  readonly hpBarStyles = HP_BAR_STYLES;
  readonly minimapStyles = MINIMAP_STYLES;
  readonly dialogueStyles = DIALOGUE_STYLES;
  private readonly _current$: BehaviorSubject<AppStyleId>;
  private _hpBar: HpBarStyleId = 'default';
  private _minimap: MinimapStyleId = 'runas';
  private _dialogue: DialogueStyleId = 'default';

  constructor() {
    const saved = this.read();
    this._current$ = new BehaviorSubject<AppStyleId>(saved);
    this.apply(saved);   // pinta el atributo al arrancar (sin parpadeo)
    this._hpBar = this.readHpBar();
    this.applyHpBar(this._hpBar);
    this._minimap = this.readMinimap();
    this.applyMinimap(this._minimap);
    this._dialogue = this.readDialogue();
    this.applyDialogue(this._dialogue);
  }

  get dialogue(): DialogueStyleId { return this._dialogue; }
  isDialogue(id: DialogueStyleId): boolean { return this._dialogue === id; }

  /** Cambia el estilo de los bocadillos de diálogo: persiste y lo aplica en caliente. */
  setDialogue(id: DialogueStyleId): void {
    if (id === this._dialogue) return;
    this._dialogue = id;
    try { localStorage.setItem(DIALOGUE_KEY, id); } catch { /* sin storage */ }
    this.applyDialogue(id);
  }

  private applyDialogue(id: DialogueStyleId): void {
    if (id === 'default') document.documentElement.removeAttribute(DIALOGUE_ATTR);
    else document.documentElement.setAttribute(DIALOGUE_ATTR, id);
  }

  private readDialogue(): DialogueStyleId {
    try {
      const v = localStorage.getItem(DIALOGUE_KEY);
      if (DIALOGUE_STYLES.some(s => s.id === v)) return v as DialogueStyleId;
    } catch { /* sin storage */ }
    return 'default';
  }

  get minimap(): MinimapStyleId { return this._minimap; }
  isMinimap(id: MinimapStyleId): boolean { return this._minimap === id; }

  /** Cambia el estilo del minimapa: persiste, pinta el atributo y avisa a la escena
   *  del HUD (Phaser) para que lo redibuje con su forma (redonda/cuadrada). */
  setMinimap(id: MinimapStyleId): void {
    if (id === this._minimap) return;
    this._minimap = id;
    try { localStorage.setItem(MINIMAP_KEY, id); } catch { /* sin storage */ }
    this.applyMinimap(id);
    window.dispatchEvent(new Event(MINIMAP_STYLE_EVENT));
  }

  private applyMinimap(id: MinimapStyleId): void {
    if (id === 'default') document.documentElement.removeAttribute(MINIMAP_STYLE_ATTR);
    else document.documentElement.setAttribute(MINIMAP_STYLE_ATTR, id);
  }

  private readMinimap(): MinimapStyleId {
    try {
      const v = localStorage.getItem(MINIMAP_KEY);
      if (MINIMAP_STYLES.some(s => s.id === v)) return v as MinimapStyleId;
    } catch { /* sin storage */ }
    return 'runas';
  }

  get hpBar(): HpBarStyleId { return this._hpBar; }
  isHpBar(id: HpBarStyleId): boolean { return this._hpBar === id; }

  /** Cambia el estilo de la barra de vida: persiste y lo aplica en caliente. */
  setHpBar(id: HpBarStyleId): void {
    if (id === this._hpBar) return;
    this._hpBar = id;
    try { localStorage.setItem(HP_BAR_KEY, id); } catch { /* sin storage */ }
    this.applyHpBar(id);
  }

  private applyHpBar(id: HpBarStyleId): void {
    if (id === 'default') document.documentElement.removeAttribute(HP_BAR_ATTR);
    else document.documentElement.setAttribute(HP_BAR_ATTR, id);
  }

  private readHpBar(): HpBarStyleId {
    try {
      const v = localStorage.getItem(HP_BAR_KEY);
      if (HP_BAR_STYLES.some(s => s.id === v)) return v as HpBarStyleId;
    } catch { /* sin storage */ }
    return 'default';
  }

  get current(): AppStyleId { return this._current$.value; }
  get current$() { return this._current$.asObservable(); }

  isActive(id: AppStyleId): boolean { return this._current$.value === id; }

  /** Cambia el estilo activo: persiste y lo aplica en caliente a toda la app. */
  set(id: AppStyleId): void {
    if (id === this._current$.value) return;
    try { localStorage.setItem(STORAGE_KEY, id); } catch { /* sin storage */ }
    this.apply(id);
    this._current$.next(id);
  }

  private apply(id: AppStyleId): void {
    document.documentElement.setAttribute(ATTR, id);
  }

  private read(): AppStyleId {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      if (APP_STYLES.some(s => s.id === v)) return v as AppStyleId;
    } catch { /* sin storage */ }
    return DEFAULT;
  }
}
