
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';

import { LoginPageRoutingModule } from './login-routing.module';
import { LoginPage } from './login.page';
import { FullscreenBtnComponent } from 'src/app/components/fullscreen-btn/fullscreen-btn.component';
import { PixelMeadowComponent } from 'src/app/components/pixel-meadow/pixel-meadow.component';

@NgModule({
    imports: [
        PixelMeadowComponent,
        FullscreenBtnComponent,
        CommonModule,
        FormsModule,
        IonicModule,
        LoginPageRoutingModule,
        TranslateModule
    ],
    declarations: [LoginPage]
})
export class LoginPageModule { }
