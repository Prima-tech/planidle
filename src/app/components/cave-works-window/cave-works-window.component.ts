import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription, interval } from 'rxjs';
import { CaveCost, CaveDrill, CaveGolem, CavePost, ChestUpgradeId, ChestUpgradeView, CaveWorksService, DRILL_MAX_LVL, GOLEM_MAX_LVL, STORE_MAX_LVL } from 'src/app/services/cave-works.service';
import { AudioService } from 'src/app/services/audio.service';

/**
 * Ventana de la cueva automática (izquierda, lenguaje de la fragua). Enseña lo que se haya
 * tocado en la caverna (`CaveWorksService.selected`):
 *  - el COFRE DE LA MINA (donde llega todo): pestaña Cofre (lo que hay dentro, recoger, abrir
 *    geodas, producción) y pestaña Mejoras (capacidad, engranajes, imán de geodas);
 *  - un TALADRO: ritmo, estado de su vía y mejora de la broca;
 *  - un PUESTO DE GÓLEM: forjar un gólem eligiendo núcleo o, si ya hay uno, su estado y mejora.
 */
@Component({
  selector: 'app-cave-works-window',
  templateUrl: './cave-works-window.component.html',
  styleUrls: ['./cave-works-window.component.scss'],
  standalone: false,
})
export class CaveWorksWindowComponent implements OnInit, OnDestroy {
  readonly cave = inject(CaveWorksService);
  private audio = inject(AudioService);
  private cdr = inject(ChangeDetectorRef);
  private subs = new Subscription();
  readonly DRILL_MAX = DRILL_MAX_LVL;
  readonly GOLEM_MAX = GOLEM_MAX_LVL;
  readonly STORE_MAX = STORE_MAX_LVL;
  /** Pestaña del cofre: lo que hay dentro o su menú de mejoras. */
  tab: 'chest' | 'upgrades' = 'chest';
  /** Núcleo elegido para forjar. */
  core = 1;
  /** Lo que ha salido de la última geoda. */
  geodeReward: { name: string; qty: number } | null = null;
  confirmDismiss = false;

  ngOnInit(): void {
    this.core = this.cave.cores().slice(-1)[0] ?? 1;
    this.subs.add(this.cave.changes$.subscribe(() => { this.confirmDismiss = this.confirmDismiss && !!this.golem; this.cdr.markForCheck(); }));
    this.subs.add(interval(1000).subscribe(() => this.cdr.markForCheck()));   // energía de los gólems
  }
  ngOnDestroy(): void { this.subs.unsubscribe(); }

  get type(): 'hopper' | 'drill' | 'post' {
    const sel = this.cave.selected;
    if (sel?.type === 'drill' && this.cave.drill(sel.id)) return 'drill';
    if (sel?.type === 'post' && this.cave.post(sel.id)) return 'post';
    return 'hopper';
  }
  get drill(): CaveDrill | null { const s = this.cave.selected; return s?.type === 'drill' ? this.cave.drill(s.id) : null; }
  get post(): CavePost | null { const s = this.cave.selected; return s?.type === 'post' ? this.cave.post(s.id) : null; }
  get golem(): CaveGolem | null { return this.post?.golem ?? null; }

  get storeItems(): { name: string; qty: number }[] {
    return Object.entries(this.cave.state?.store ?? {}).map(([name, qty]) => ({ name, qty }));
  }
  get fillPct(): number { const cap = this.cave.storeCap(); return cap ? Math.min(100, 100 * this.cave.storeTotal() / cap) : 0; }
  get connected(): number { return (this.cave.state?.drills ?? []).filter(d => this.cave.routeOf(d)).length; }
  get golemCount(): number { return (this.cave.state?.posts ?? []).filter(p => p.golem).length; }

  fmt(n: number): string { return (Math.round(n * 10) / 10).toString().replace('.', ','); }
  pct(n: number): number { return Math.round(n * 100); }
  missing(cost: CaveCost[]): boolean { return !this.cave.canAfford(cost); }

  /** Estado de la vía de un taladro (clave i18n + si es bueno). */
  drillState(d: CaveDrill): { key: string; ok: boolean } {
    const s = this.cave.state;
    if (this.cave.routeOf(d)) return this.cave.storeFull() ? { key: 'CAVE.ST_FULL', ok: false } : { key: 'CAVE.ST_OK', ok: true };
    return { key: s?.block ? 'CAVE.ST_BLOCKED' : 'CAVE.ST_NO_RAIL', ok: false };
  }

  collect(): void { if (this.cave.collect() > 0) this.audio.play('pickup'); }
  openGeode(): void {
    const r = this.cave.openGeode();
    if (r) { this.geodeReward = r; this.audio.play('unlock'); }
  }
  upgradeChest(id: ChestUpgradeId): void { if (this.cave.upgradeChest(id)) this.audio.play('unlock'); }
  /** Números de la descripción de una mejora del cofre: lo que hay ahora. */
  upParams(u: ChestUpgradeView): Record<string, string | number> {
    if (u.id === 'cap') return { now: this.cave.storeCap() };
    if (u.id === 'speed') return { now: Math.round((this.cave.prodMult() - 1) * 100) };
    return { now: this.fmt(this.cave.geodePct()) };
  }
  trackId(_: number, it: { id: string }): string { return it.id; }
  upgradeDrill(): void { if (this.drill && this.cave.upgradeDrill(this.drill.id)) this.audio.play('unlock'); }
  forge(): void { if (this.post && this.cave.forgeGolem(this.post.id, this.core)) this.audio.play('unlock'); }
  upgradeGolem(): void { if (this.post && this.cave.upgradeGolem(this.post.id)) this.audio.play('unlock'); }
  dismiss(): void {
    if (!this.post) return;
    if (!this.confirmDismiss) { this.confirmDismiss = true; return; }
    this.confirmDismiss = false;
    this.cave.dismissGolem(this.post.id);
  }
  /** Fuerza de un gólem recién forjado con ese núcleo (menas/min). */
  coreRate(core: number): number { return this.cave.golemRate({ name: '', core, lvl: 1, born: 0 }); }
  trackName(_: number, it: { name: string }): string { return it.name; }
}
