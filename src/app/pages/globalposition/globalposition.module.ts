
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';

import { GlobalpositionPageRoutingModule } from './globalposition-routing.module';
import { GlobalpositionPage } from './globalposition.page';
import { ComponentModule } from 'src/app/components/components.module';
import { FullscreenBtnComponent } from 'src/app/components/fullscreen-btn/fullscreen-btn.component';
import { PixelMeadowComponent } from 'src/app/components/pixel-meadow/pixel-meadow.component';

@NgModule({
    imports: [
        CommonModule,
        FormsModule,
        IonicModule,
        GlobalpositionPageRoutingModule,
        TranslateModule,
        ComponentModule,
        PixelMeadowComponent,
        FullscreenBtnComponent,
    ],
    declarations: [GlobalpositionPage]
})
export class GlobalpositionPageModule { }
