import { Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { DialogueService, DialogueLine } from 'src/app/services/dialogue.service';

/**
 * Cuadro de diálogo de NPC. Escucha DialogueService.line$ (lo dispara la escena
 * Phaser al hablar con un NPC) y muestra un bocadillo de pergamino ENCIMA del personaje
 * que habla (la escena publica su posición en `DialogueService.anchor`); si ese personaje
 * no está en pantalla, el bocadillo va abajo, centrado. Se cierra al tocar el mapa o al alejarse. Al cerrarse reproduce una animación de salida antes
 * de quitarse del DOM (por eso gestionamos `line`/`leaving` a mano en vez de un
 * *ngIf directo).
 *
 * Paginación: cada línea se corta en PÁGINAS de 2 líneas visuales (medidas con
 * canvas al ancho real del cuadro). Si una frase ocupa más de 2 líneas, se muestra
 * la primera página con "…" y al pulsar el bocadillo continúa en la siguiente; al
 * agotar las páginas de la línea, avanza a la siguiente línea (o cierra).
 */
@Component({
  selector: 'app-npc-dialogue',
  templateUrl: './npc-dialogue.component.html',
  styleUrls: ['./npc-dialogue.component.scss'],
  standalone: false,
})
export class NpcDialogueComponent implements OnInit, OnDestroy {
  private dialogue = inject(DialogueService);
  private zone = inject(NgZone);

  @ViewChild('dlgText') private dlgTextRef?: ElementRef<HTMLElement>;
  @ViewChild('pos') private posRef?: ElementRef<HTMLElement>;
  private raf?: number;
  /** Frames esperando el ancla desde que se abrió (ver place()). */
  private waitFrames = 0;

  line: DialogueLine | null = null;
  leaving = false;

  /** Páginas (trozos de ≤2 líneas) de la línea actual y página visible. */
  pages: string[] = [];
  pageIndex = 0;

  private static readonly LEAVE_MS = 180;
  /** Ventana tras abrir en la que se ignora el clic (el navegador sintetiza un
   *  'click' al soltar el toque de apertura → pasaría de página al instante). */
  private static readonly OPEN_GUARD_MS = 350;
  private showTime = 0;
  private sub?: Subscription;
  private leaveTimer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    // La escena Phaser corre FUERA de la zona de Angular, así que line$/next$ emiten
    // fuera de zona: hay que reentrar en NgZone para que el cambio se detecte, se
    // renderice el cuadro y `paginate()` (en el setTimeout) encuentre ya el DOM.
    // La tecla espacio (desde la escena Phaser) actúa igual que un toque en el cuadro.
    this.sub = this.dialogue.next$.subscribe(() => this.zone.run(() => this.onBoxClick()));
    this.sub.add(this.dialogue.line$.subscribe(line => this.zone.run(() => {
      if (line) {
        clearTimeout(this.leaveTimer);
        this.leaving = false;
        const wasClosed = !this.line;
        this.line = line;
        this.pages = [];
        this.pageIndex = 0;
        if (wasClosed) { this.showTime = Date.now(); this.waitFrames = 0; }
        this.startTracking();
        // El cuadro se pinta en este ciclo; medimos su ancho en el siguiente tick.
        setTimeout(() => this.paginate());
      } else if (this.line) {
        // Cierre: arranca la animación de salida y quita del DOM al acabar.
        this.leaving = true;
        // Al cerrar, la escena limpia el ancla: dejamos de recolocar YA para que el bocadillo
        // se desvanezca donde está, en vez de saltar abajo durante la animación de salida.
        this.stopTracking();
        clearTimeout(this.leaveTimer);
        this.leaveTimer = setTimeout(() => {
          this.line = null;
          this.leaving = false;
          this.stopTracking();
        }, NpcDialogueComponent.LEAVE_MS);
      }
    })));
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    clearTimeout(this.leaveTimer);
    this.stopTracking();
  }

  // ── Anclaje: el bocadillo sigue la cabeza de quien habla (fuera de la zona Angular) ──
  private startTracking(): void {
    if (this.raf != null) return;
    this.zone.runOutsideAngular(() => {
      const loop = () => {
        const el = this.posRef?.nativeElement;
        if (el) this.place(el);
        this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
    });
  }

  private stopTracking(): void {
    if (this.raf != null) { cancelAnimationFrame(this.raf); this.raf = undefined; }
  }

  /** Coloca el bocadillo centrado sobre la cabeza del personaje, ACOTADO al viewport (el
   *  pico se desplaza para seguir apuntándole). Sin ancla, o con el personaje fuera de
   *  pantalla, quita el anclaje → el CSS lo deja abajo, centrado y sin pico. */
  private place(el: HTMLElement): void {
    const a = this.dialogue.anchor;
    const vw = window.innerWidth, vh = window.innerHeight;
    const on = !!a && a.x >= 0 && a.x <= vw && a.y >= 0 && a.y <= vh;
    if (!on || !a) {
      // Recién abierto, la escena aún no ha publicado el ancla (llega en su siguiente
      // update): el bocadillo sigue OCULTO unos frames en vez de asomar abajo y saltar.
      // Si no llega (quien habla no está en pantalla), se muestra abajo, centrado.
      if (!el.classList.contains('placed') && ++this.waitFrames < 6) return;
      if (el.classList.contains('anchored')) { el.classList.remove('anchored'); el.style.transform = ''; }
      el.classList.add('placed');
      return;
    }
    el.classList.add('anchored', 'placed');
    const M = 6;          // margen a los bordes
    const TOP = 20;       // + la plaquita del nombre, que sobresale por arriba
    const BEAK = 12;      // alto del pico bajo el cuadro
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = Math.max(M, Math.min(a.x - w / 2, vw - M - w));
    const bottom = Math.max(TOP + h, a.y - BEAK);
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(bottom)}px) translateY(-100%)`;
    const beak = el.querySelector('.dlg-beak') as HTMLElement | null;
    if (beak) beak.style.left = `${Math.max(18, Math.min(a.x - left, w - 18))}px`;
  }

  /** Texto visible: la página actual, con "…" si la frase continúa. */
  get displayText(): string {
    const base = this.pages[this.pageIndex] ?? this.line?.text ?? '';
    return this.hasMorePages ? base + ' …' : base;
  }

  /** ¿Quedan más páginas de ESTA línea? */
  get hasMorePages(): boolean {
    return this.pageIndex < this.pages.length - 1;
  }

  /** Toque en el cuadro: continúa la frase (más páginas), avanza de línea, o cierra. */
  onBoxClick(): void {
    if (Date.now() - this.showTime < NpcDialogueComponent.OPEN_GUARD_MS) return;
    if (this.hasMorePages) { this.pageIndex++; return; }
    if (this.line?.hasNext) this.dialogue.advance();
    else this.dialogue.dismiss();
  }

  dismiss(): void { this.dialogue.dismiss(); }

  /**
   * Corta `line.text` en páginas de ≤3 líneas visuales. Mide contra el DOM REAL
   * (un div oculto que hereda fuente + letter-spacing del cuadro), no con canvas:
   * measureText ignora el letter-spacing y el kerning, así que subestimaba las líneas
   * y dejaba el texto en una sola página recortada por el clamp CSS (sin poder avanzar).
   */
  private paginate(): void {
    const el = this.dlgTextRef?.nativeElement;
    if (!el || !this.line) return;
    const avail = el.clientWidth;
    if (avail <= 0) { setTimeout(() => this.paginate()); return; }   // aún sin layout

    const cs = getComputedStyle(el);
    const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
    // Nº de líneas visibles por página (debe coincidir con -webkit-line-clamp del .dlg-text).
    const maxLines = lineHeight * 3 + 1;   // 3 líneas (+1px de tolerancia de redondeo)

    // Div de medición: mismo ancho y tipografía, pero sin recorte y con alto automático.
    const meas = document.createElement('div');
    Object.assign(meas.style, {
      position: 'absolute', visibility: 'hidden', left: '-9999px', top: '0',
      width: avail + 'px', font: cs.font, fontFamily: cs.fontFamily,
      fontSize: cs.fontSize, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle,
      lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing,
      wordSpacing: cs.wordSpacing, whiteSpace: 'normal',
    } as Partial<CSSStyleDeclaration>);
    // Colgado del cuadro padre (no del propio .dlg-text, que es un -webkit-box con
    // line-clamp que falsearía el alto). Hereda el letter-spacing real.
    const host = el.parentElement ?? document.body;
    host.appendChild(meas);

    const fits = (s: string) => { meas.textContent = s; return meas.clientHeight <= maxLines; };

    let pages: string[];
    if (fits(this.line.text)) {
      pages = [this.line.text];   // cabe entero en 3 líneas → una sola página
    } else {
      // Reservamos el " …" en cada página (todas menos la última lo mostrarán).
      pages = [];
      const words = this.line.text.split(/\s+/).filter(Boolean);
      let cur: string[] = [];
      for (const w of words) {
        const test = [...cur, w];
        if (cur.length && !fits(test.join(' ') + ' …')) { pages.push(cur.join(' ')); cur = [w]; }
        else cur = test;
      }
      if (cur.length) pages.push(cur.join(' '));
    }

    host.removeChild(meas);
    this.pages = pages.length ? pages : [this.line.text];
    this.pageIndex = 0;
  }
}
