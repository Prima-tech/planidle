import { ChangeDetectorRef, Component, HostBinding, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { CaveTool, CaveWorksService } from 'src/app/services/cave-works.service';
import { AsgardService } from 'src/app/services/asgard';

/**
 * Barra de la cueva automática (arriba, centrada; solo dentro de una caverna con `caveWorks`):
 *  - fuera del modo construir: lo que hay en la tolva y el botón «Construir»;
 *  - construyendo: las piezas (taladro, raíl, puesto de gólem, quitar) con su coste y «Salir».
 * La pieza elegida se coloca TOCANDO una casilla del mapa; con el raíl, además, se va tendiendo
 * la vía por donde camina el personaje.
 */
@Component({
  selector: 'app-cave-works-hud',
  templateUrl: './cave-works-hud.component.html',
  styleUrls: ['./cave-works-hud.component.scss'],
  standalone: false,
})
export class CaveWorksHudComponent implements OnInit, OnDestroy {
  readonly cave = inject(CaveWorksService);
  private asgard = inject(AsgardService);
  private cdr = inject(ChangeDetectorRef);
  private subs = new Subscription();
  readonly tools: { id: CaveTool; icon: string }[] = [
    { id: 'drill',  icon: 'hammer-outline' },
    { id: 'rail',   icon: 'reorder-four-outline' },
    { id: 'post',   icon: 'flag-outline' },
    { id: 'remove', icon: 'trash-outline' },
  ];

  ngOnInit(): void {
    for (const o of [this.cave.current$, this.cave.buildMode$, this.cave.tool$, this.cave.changes$]) {
      this.subs.add((o as any).subscribe(() => this.cdr.markForCheck()));
    }
  }
  ngOnDestroy(): void { this.subs.unsubscribe(); }

  /** En el navegador sin pantalla completa, el botón de maximizar ocupa el centro de arriba:
   *  la barra baja un poco para no taparlo. */
  @HostBinding('class.is-lowered') get lowered(): boolean {
    return !!document.querySelector('.fs-btn:not(.fs-btn--docked)');
  }

  get hint(): string { return 'CAVE.HINT_' + this.cave.tool$.value.toUpperCase(); }

  build(on: boolean): void {
    if (on) this.asgard.closeAllMenus();   // las ventanas tapan el mapa
    this.cave.setBuildMode(on);
  }
  pick(t: CaveTool): void { this.cave.setTool(t); }
}
