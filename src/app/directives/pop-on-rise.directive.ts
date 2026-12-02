import { Directive, ElementRef, Input, OnChanges, SimpleChanges, inject } from '@angular/core';

/**
 * Efectillo para números que suben: cuando el valor enlazado AUMENTA, el elemento da un
 * respingo (crece y brilla un instante). Si baja o es el primer valor, no hace nada.
 * Uso: <b [appPopOnRise]="valor">{{ valor }}</b>
 */
@Directive({ selector: '[appPopOnRise]', standalone: false })
export class PopOnRiseDirective implements OnChanges {
  @Input('appPopOnRise') value: number | null = null;
  private el = inject<ElementRef<HTMLElement>>(ElementRef);

  ngOnChanges(ch: SimpleChanges): void {
    const c = ch['value'];
    if (!c || c.firstChange) return;
    if (!(Number(c.currentValue) > Number(c.previousValue))) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const el = this.el.nativeElement;
    if (getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';   // transform no afecta a inline
    el.animate(
      [{ transform: 'scale(1)', filter: 'brightness(1)' },
       { transform: 'scale(1.45)', filter: 'brightness(1.8) drop-shadow(0 0 4px rgba(255,220,120,.9))' },
       { transform: 'scale(1)', filter: 'brightness(1)' }],
      { duration: 260, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.3)' });
  }
}
