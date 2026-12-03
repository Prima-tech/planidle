import { Pipe, PipeTransform } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { coinsText } from '../utils/coins';

/** Dinero como texto plano estilo WoW: 12345 → «1o 23p 45c». Para dentro de textos traducidos. */
@Pipe({ name: 'coinsText', standalone: false })
export class CoinsTextPipe implements PipeTransform {
  constructor(private translate: TranslateService) {}
  transform(v: number | null | undefined): string {
    return coinsText(Number(v) || 0, this.translate.currentLang || this.translate.defaultLang || 'es');
  }
}
