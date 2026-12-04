import { AsgardService } from '../services/asgard';
import { BuffService } from '../services/buff.service';
import { AllyService } from '../services/ally.service';
import { CharacterStatsService } from '../services/character-stats.service';
import { EquipmentService } from '../services/equipment.service';
import { InventoryService } from '../services/inventory.service';
import { KillService } from '../services/kill.service';
import { MapService } from '../services/map.service';
import { MapStatsService } from '../services/map-stats.service';
import { PlayerBridgeService } from '../services/player-bridge.service';
import { PlayerStateService } from '../services/player-state.service';
import { WorldService } from '../services/world.service';
import { SummonService } from '../services/summon.service';
import { SkillActivationService } from '../services/skill-activation.service';
import { AutoAttackService } from '../services/auto-attack.service';
import { GameSettingsService } from '../services/game-settings.service';
import { HudSkillSlotsService } from '../services/hud-skill-slots.service';
import { SkillEquipService } from '../services/skill-equip.service';
import { TalentService } from '../services/talent.service';
import { InteractionService } from '../services/interaction.service';
import { CityBuildService } from '../services/city-build.service';
import { GatheringEquipmentService } from '../services/gathering-equipment.service';
import { GatheringSkillsService } from '../services/gathering-skills.service';
import { ChopEnergyService } from '../services/chop-energy.service';
import { UnlockService } from '../services/unlock.service';
import { ActivityService } from '../services/activity.service';
import { DialogueService } from '../services/dialogue.service';
import { AmbientChatService } from '../services/ambient-chat.service';
import { ForgeService } from '../services/forge.service';
import { MapUpgradesService } from '../services/map-upgrades.service';
import { MapDominionService } from '../services/map-dominion.service';
import { AdminService } from '../services/admin.service';
import { GlobalTalentsService } from '../services/global-talents.service';
import { AudioService } from '../services/audio.service';
import { QuestService } from '../services/quest.service';
import { GameLogService } from '../services/game-log.service';
import { RunProgressService } from '../services/run-progress.service';
import { PortalUnlockService } from '../services/portal-unlock.service';
import type { FarmService } from '../services/farm.service';
import type { CaveWorksService } from '../services/cave-works.service';
import { TranslateService } from '@ngx-translate/core';

/** Claves del registro Phaser. Úsalas en registry.set() para evitar typos. */
export const REGISTRY_KEYS = {
  PLAYER_BRIDGE:    'playerBridgeService',
  WORLD:            'worldService',
  INVENTORY:        'inventoryService',
  PLAYER_STATE:     'playerStateService',
  KILL:             'killService',
  MAP:              'mapService',
  MAP_STATS:        'mapStatsService',
  EQUIPMENT:        'equipmentService',
  SUMMON:           'summonService',
  CHAR_STATS:       'characterStatsService',
  ASGARD:           'asgardService',
  SKILL_ACTIVATION: 'skillActivationService',
  BUFF:             'buffService',
  ALLY:             'allyService',
  AUTO_ATTACK:      'autoAttackService',
  GAME_SETTINGS:    'gameSettingsService',
  HUD_SKILL_SLOTS:  'hudSkillSlotsService',
  SKILL_EQUIP:      'skillEquipService',
  TALENT:           'talentService',
  INTERACTION:      'interactionService',
  CITY_BUILD:       'cityBuildService',
  GATHERING:        'gatheringEquipmentService',
  GATHERING_SKILLS: 'gatheringSkillsService',
  CHOP_ENERGY:      'chopEnergyService',
  FARM:             'farmService',
  CAVE_WORKS:       'caveWorksService',
  UNLOCK:           'unlockService',
  ACTIVITY:         'activityService',
  DIALOGUE:         'dialogueService',
  AMBIENT_CHAT:     'ambientChatService',
  FORGE:            'forgeService',
  MAP_UPGRADES:     'mapUpgradesService',
  MAP_DOMINION:     'mapDominionService',
  ADMIN:            'adminService',
  GLOBAL_TALENTS:   'globalTalentsService',
  AUDIO:            'audioService',
  QUESTS:           'questService',
  RUN_PROGRESS:     'runProgressService',
  PORTAL_UNLOCK:    'portalUnlockService',
  TRANSLATE:        'translateService',
  GAME_LOG:         'gameLogService',
} as const;

/** Wrapper tipado sobre game.registry. Úsalo en preload() de cada escena. */
export class GameRegistry {
  constructor(private game: Phaser.Game) {}

  get playerBridge(): PlayerBridgeService    { return this.game.registry.get(REGISTRY_KEYS.PLAYER_BRIDGE); }
  get world():        WorldService           { return this.game.registry.get(REGISTRY_KEYS.WORLD); }
  get inventory():    InventoryService       { return this.game.registry.get(REGISTRY_KEYS.INVENTORY); }
  get playerState():  PlayerStateService     { return this.game.registry.get(REGISTRY_KEYS.PLAYER_STATE); }
  get kill():         KillService            { return this.game.registry.get(REGISTRY_KEYS.KILL); }
  get map():          MapService             { return this.game.registry.get(REGISTRY_KEYS.MAP); }
  get mapStats():     MapStatsService        { return this.game.registry.get(REGISTRY_KEYS.MAP_STATS); }
  get equipment():    EquipmentService       { return this.game.registry.get(REGISTRY_KEYS.EQUIPMENT); }
  get summon():       SummonService          { return this.game.registry.get(REGISTRY_KEYS.SUMMON); }
  get charStats():       CharacterStatsService    { return this.game.registry.get(REGISTRY_KEYS.CHAR_STATS); }
  get asgard():          AsgardService            { return this.game.registry.get(REGISTRY_KEYS.ASGARD); }
  get skillActivation(): SkillActivationService   { return this.game.registry.get(REGISTRY_KEYS.SKILL_ACTIVATION); }
  get buff():            BuffService              { return this.game.registry.get(REGISTRY_KEYS.BUFF); }
  get allies():          AllyService              { return this.game.registry.get(REGISTRY_KEYS.ALLY); }
  get autoAttack():      AutoAttackService        { return this.game.registry.get(REGISTRY_KEYS.AUTO_ATTACK); }
  get gameSettings():    GameSettingsService      { return this.game.registry.get(REGISTRY_KEYS.GAME_SETTINGS); }
  get hudSlots():        HudSkillSlotsService     { return this.game.registry.get(REGISTRY_KEYS.HUD_SKILL_SLOTS); }
  get skillEquip():      SkillEquipService        { return this.game.registry.get(REGISTRY_KEYS.SKILL_EQUIP); }
  get talent():          TalentService            { return this.game.registry.get(REGISTRY_KEYS.TALENT); }
  get interaction():     InteractionService        { return this.game.registry.get(REGISTRY_KEYS.INTERACTION); }
  get cityBuild():       CityBuildService          { return this.game.registry.get(REGISTRY_KEYS.CITY_BUILD); }
  get gathering():       GatheringEquipmentService { return this.game.registry.get(REGISTRY_KEYS.GATHERING); }
  get gatheringSkills(): GatheringSkillsService    { return this.game.registry.get(REGISTRY_KEYS.GATHERING_SKILLS); }
  get chopEnergy(): ChopEnergyService              { return this.game.registry.get(REGISTRY_KEYS.CHOP_ENERGY); }
  get farm():            FarmService               { return this.game.registry.get(REGISTRY_KEYS.FARM); }
  get caveWorks():       CaveWorksService          { return this.game.registry.get(REGISTRY_KEYS.CAVE_WORKS); }
  get unlocks():         UnlockService             { return this.game.registry.get(REGISTRY_KEYS.UNLOCK); }
  get activity():        ActivityService           { return this.game.registry.get(REGISTRY_KEYS.ACTIVITY); }
  get dialogue():        DialogueService           { return this.game.registry.get(REGISTRY_KEYS.DIALOGUE); }
  get ambientChat():     AmbientChatService        { return this.game.registry.get(REGISTRY_KEYS.AMBIENT_CHAT); }
  get forge():           ForgeService              { return this.game.registry.get(REGISTRY_KEYS.FORGE); }
  get mapUpgrades():     MapUpgradesService        { return this.game.registry.get(REGISTRY_KEYS.MAP_UPGRADES); }
  get mapDominion():     MapDominionService        { return this.game.registry.get(REGISTRY_KEYS.MAP_DOMINION); }
  get admin():           AdminService              { return this.game.registry.get(REGISTRY_KEYS.ADMIN); }
  get globalTalents():   GlobalTalentsService      { return this.game.registry.get(REGISTRY_KEYS.GLOBAL_TALENTS); }
  get audio():           AudioService              { return this.game.registry.get(REGISTRY_KEYS.AUDIO); }
  get quests():          QuestService              { return this.game.registry.get(REGISTRY_KEYS.QUESTS); }
  get runProgress():     RunProgressService        { return this.game.registry.get(REGISTRY_KEYS.RUN_PROGRESS); }
  get portalUnlock():    PortalUnlockService       { return this.game.registry.get(REGISTRY_KEYS.PORTAL_UNLOCK); }
  get translate():       TranslateService          { return this.game.registry.get(REGISTRY_KEYS.TRANSLATE); }
  get gameLog():         GameLogService            { return this.game.registry.get(REGISTRY_KEYS.GAME_LOG); }
}
