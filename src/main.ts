import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';

import { AppModule } from './app/app.module';
import { registerIonicons } from './app/ionicons.generated';

// Iconos de Ionicons dentro del bundle: sin esto, cada <ion-icon> pide su SVG por red y,
// si una petición falla, ese icono se queda en blanco hasta recargar.
registerIonicons();

platformBrowserDynamic().bootstrapModule(AppModule)
  .catch(err => console.log(err));
