import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { TranslateModule } from '@ngx-translate/core';
import { TopBarComponent } from './top-bar/top-bar.component';
import { StatusBarComponent } from './status-bar/status-bar.component';
import { IconComponent } from './icon/icon.component';
import { InventoryComponent } from './inventory/inventory.component';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { FooterBarComponent } from './footer-bar/footer-bar.component';
import { LayoutComponent } from './layout/layout.component';
import { RouterModule } from '@angular/router';
import { MapSelectedCellComponent } from './map-selected-cell/map-selected-cell.component';
import { ModalContainerComponent } from './modal-container/modal-container.component';
import { GameLogComponent } from './game-log/game-log.component';
import { ChatLogComponent } from './chat-log/chat-log.component';
import { OfflineGainsModalComponent } from './offline-gains-modal/offline-gains-modal.component';
import { FullscreenBtnComponent } from './fullscreen-btn/fullscreen-btn.component';
import { DeathModalComponent } from './death-modal/death-modal.component';
import { EquipmentComponent } from './equipment/equipment.component';
import { ItemDetailComponent } from './item-detail/item-detail.component';
import { CharStatsComponent } from './char-stats/char-stats.component';
import { SummonComponent } from './summon/summon.component';
import { TownChestComponent } from './town-chest/town-chest.component';
import { PlayerPreviewComponent } from './player-preview/player-preview.component';
import { SkillSlotsPanelComponent } from './skill-slots-panel/skill-slots-panel.component';
import { SkillDetailComponent } from './skill-detail/skill-detail.component';
import { GameSettingsPageComponent } from '../pages/game-settings/game-settings.page';
import { HudSkillButtonsComponent } from './hud-skill-buttons/hud-skill-buttons.component';
import { AttackButtonComponent } from './attack-button/attack-button.component';
import { SprintButtonComponent } from './sprint-button/sprint-button.component';
import { FlyButtonComponent } from './fly-button/fly-button.component';
import { RunStatsComponent } from './run-stats/run-stats.component';
import { NpcDialogueComponent } from './npc-dialogue/npc-dialogue.component';
import { PortalUnlockComponent } from './portal-unlock/portal-unlock.component';
import { WorldMapPanelComponent } from './world-map-panel/world-map-panel.component';
import { EnemyNamePipe } from '../pipes/enemy-name.pipe';
import { CompactNumberPipe } from '../pipes/compact-number.pipe';
import { CoinsTextPipe } from '../pipes/coins-text.pipe';
import { CoinsComponent } from './coins/coins.component';
import { CharacterSpriteComponent } from './character-sprite/character-sprite.component';
import { ProgressPanelComponent } from './progress-panel/progress-panel.component';
import { AchievementToastComponent } from './achievement-toast/achievement-toast.component';
import { QuestTrackerComponent } from './quest-tracker/quest-tracker.component';
import { ShopComponent } from './shop/shop.component';
import { AdminPanelComponent } from './admin-panel/admin-panel.component';
import { BuildPanelComponent } from './build-panel/build-panel.component';
import { BuildDeleteModalComponent } from './build-delete-modal/build-delete-modal.component';
import { ThrowConfirmModalComponent } from './throw-confirm-modal/throw-confirm-modal.component';
import { StationTalentsComponent } from './station-talents/station-talents.component';
import { BuildShopComponent } from './build-shop/build-shop.component';
import { ForgeComponent } from './forge/forge.component';
import { MapTeleportHintComponent } from './map-teleport-hint/map-teleport-hint.component';
import { BoxEventBannerComponent } from './box-event-banner/box-event-banner.component';
import { GlobalTalentsComponent } from './global-talents/global-talents.component';
import { MapChestWindowComponent } from './map-chest-window/map-chest-window.component';
import { RefugioWindowComponent } from './refugio-window/refugio-window.component';
import { WorkbenchWindowComponent } from './workbench-window/workbench-window.component';
import { SawmillWindowComponent } from './sawmill-window/sawmill-window.component';
import { PopOnRiseDirective } from '../directives/pop-on-rise.directive';
import { MineWindowComponent } from './mine-window/mine-window.component';
import { MinePitComponent } from './mine-window/mine-pit.component';
import { CaveWorksWindowComponent } from './cave-works-window/cave-works-window.component';
import { CaveWorksHudComponent } from './cave-works-hud/cave-works-hud.component';
import { FarmWindowComponent, MillWindowComponent } from './farm-window/farm-window.component';
import { FarmPenWindowComponent } from './farm-pen-window/farm-pen-window.component';

@NgModule({
  declarations: [
    TopBarComponent,
    StatusBarComponent,
    IconComponent,
    InventoryComponent,
    FooterBarComponent,
    LayoutComponent,
    MapSelectedCellComponent,
    ModalContainerComponent,
    GameLogComponent,
    OfflineGainsModalComponent,
    DeathModalComponent,
    EquipmentComponent,
    ItemDetailComponent,
    CharStatsComponent,
    SummonComponent,
    TownChestComponent,
    PlayerPreviewComponent,
    SkillSlotsPanelComponent,
    SkillDetailComponent,
    GameSettingsPageComponent,
    HudSkillButtonsComponent,
    AttackButtonComponent,
    SprintButtonComponent,
    FlyButtonComponent,
    RunStatsComponent,
    NpcDialogueComponent,
    WorldMapPanelComponent,
    EnemyNamePipe,
    CompactNumberPipe,
    CoinsTextPipe,
    CoinsComponent,
    CharacterSpriteComponent,
    ProgressPanelComponent,
    AchievementToastComponent,
    QuestTrackerComponent,
    ChatLogComponent,
    ShopComponent,
    AdminPanelComponent,
    BuildPanelComponent,
    BuildDeleteModalComponent,
    ThrowConfirmModalComponent,
    StationTalentsComponent,
    BuildShopComponent,
    ForgeComponent,
    MapTeleportHintComponent,
    BoxEventBannerComponent,
    GlobalTalentsComponent,
    MapChestWindowComponent,
    RefugioWindowComponent,
    WorkbenchWindowComponent,
    SawmillWindowComponent,
    PopOnRiseDirective,
    MineWindowComponent,
    MinePitComponent,
    CaveWorksWindowComponent,
    CaveWorksHudComponent,
    FarmWindowComponent,
    MillWindowComponent,
    FarmPenWindowComponent,
    PortalUnlockComponent,
  ],
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    DragDropModule,
    RouterModule,
    TranslateModule,
    FullscreenBtnComponent,
  ],
  exports: [
    TranslateModule,
    TopBarComponent,
    StatusBarComponent,
    IconComponent,
    InventoryComponent,
    FooterBarComponent,
    LayoutComponent,
    MapSelectedCellComponent,
    ModalContainerComponent,
    GameLogComponent,
    OfflineGainsModalComponent,
    DeathModalComponent,
    EquipmentComponent,
    ItemDetailComponent,
    CharStatsComponent,
    SummonComponent,
    TownChestComponent,
    HudSkillButtonsComponent,
    SprintButtonComponent,
    FlyButtonComponent,
    RunStatsComponent,
    NpcDialogueComponent,
    EnemyNamePipe,
    CompactNumberPipe,
    CoinsTextPipe,
    CoinsComponent,
    CharacterSpriteComponent,
    AchievementToastComponent,
    QuestTrackerComponent,
    ChatLogComponent,
  ]
})
export class ComponentModule {}