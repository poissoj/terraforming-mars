import {IGame} from '../IGame';
import {StoredGameSummary} from '../database/GameSummaryStore';
import {localGameSummary} from './localGameSummary';

/** The compact admin record of a game, written whenever the game is saved. */
export function storedGameSummary(game: IGame): StoredGameSummary {
  return {
    summary: localGameSummary(game),
    playerIds: game.players.map((player) => player.id),
    humanPlayers: game.players.filter((player) => player.aiLevel === undefined).map((player) => player.name),
    hasHuman: game.players.some((player) => player.aiLevel === undefined),
    eventTimesMs: game.gameLog.map((entry) => entry.timestamp),
  };
}
