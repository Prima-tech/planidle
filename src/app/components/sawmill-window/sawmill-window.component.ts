import { Component } from '@angular/core';
import { SawmillService } from 'src/app/services/sawmill.service';
import { WorkbenchWindowComponent } from '../workbench-window/workbench-window.component';

/**
 * Ventana de la MESA DE LEÑADOR: la misma que la mesa de trabajo (libro de recetas +
 * detalle + pestaña de mejoras) con el servicio y el título de la mesa de leñador.
 * Recetas: serrar la madera de cada tier en tablas (SAWMILL_RECIPES).
 */
@Component({
  selector: 'app-sawmill-window',
  templateUrl: '../workbench-window/workbench-window.component.html',
  styleUrls: ['../workbench-window/workbench-window.component.scss'],
  standalone: false,
})
export class SawmillWindowComponent extends WorkbenchWindowComponent {
  protected static override service = SawmillService;
  protected static override titleKey = 'SAWMILL.TITLE';
}
