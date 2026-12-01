import { Injectable } from "@angular/core";

@Injectable({
  providedIn: 'root'
})
export class SceneManager {
  game: Phaser.Game;

  constructor(
   ) {}

  setGame(game: Phaser.Game | null) {
    this.game = game;
  }

}
