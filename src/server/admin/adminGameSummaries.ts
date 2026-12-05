import {AdminGameSummary} from '../../common/admin/AdminGameSummary';
import {AdminGameStorage} from '../../common/admin/AdminGameStorage';
import {GameId, ParticipantId} from '../../common/Types';
import {Database} from '../database/Database';
import {IGameLoader} from '../database/IGameLoader';
import {StoredGameSummary} from '../database/GameSummaryStore';
import {Game} from '../Game';
import {IGame} from '../IGame';
import {withoutAiTrainingGames} from '../aiTraining/aiTrainingGameIds';
import {isAiOnlyGame} from '../aiTraining/aiOnlyGames';
import {isActiveParticipant} from '../server/activeParticipants';
import {participantLanguage} from '../server/participantLanguages';
import {storedGameSummary} from './storedGameSummary';

/**
 * Summaries for the admin pages, without keeping every game in the GameLoader cache.
 *
 * A summary is written with every save. Games saved before summaries existed are converted one by one
 * on first use: the game is deserialized from the database, summarized and then released.
 */
export async function loadAdminGameSummaries(gameLoader: IGameLoader): Promise<Array<StoredGameSummary>> {
  const ledger = withoutAiTrainingGames(await gameLoader.getIds());
  const store = Database.gameSummaries();

  if (store === undefined) {
    // Local filesystem and test databases: keep the old path, but still return the same shape
    const result: Array<StoredGameSummary> = [];
    for (const {gameId} of ledger) {
      const game = await gameLoader.getGame(gameId);
      if (game !== undefined && !isAiOnlyGame(game)) {
        result.push(storedGameSummary(game));
      }
    }
    return result;
  }

  const stored = await store.getGameSummaries();
  const result: Array<StoredGameSummary> = [];
  for (const {gameId} of ledger) {
    let entry = stored.get(gameId);
    if (entry === undefined) {
      entry = await summarizeMissingGame(gameId, store);
    }
    if (entry !== undefined && entry.hasHuman) {
      result.push(entry);
    }
  }
  return result;
}

/** A game saved before summaries existed: build one now, but never put the game in the cache. */
async function summarizeMissingGame(
  gameId: GameId,
  store: NonNullable<ReturnType<typeof Database.gameSummaries>>,
): Promise<StoredGameSummary | undefined> {
  try {
    const game: IGame = Game.deserialize(await Database.getInstance().getGame(gameId));
    const entry = storedGameSummary(game);
    // Keep AI-only games too: without a stored summary they would be deserialized on every admin request.
    await store.saveGameSummary(entry);
    return entry;
  } catch (error) {
    console.error(`Could not summarize game ${gameId}`, error);
    return undefined;
  }
}

/** The client contract, with values that change independently of a save filled in now. */
export function visibleAdminGameSummary(entry: StoredGameSummary, storage?: AdminGameStorage): AdminGameSummary {
  const {summary} = entry;
  const players = summary.players.map((player, index) => {
    const playerId: ParticipantId | undefined = entry.playerIds[index];
    const language = playerId === undefined ? player.language : participantLanguage(playerId) ?? player.language;
    if (summary.isFinished) {
      const {isOnline: _isOnline, ...finished} = player;
      return language === undefined ? finished : {...finished, language};
    }
    const isOnline = playerId !== undefined && isActiveParticipant(playerId);
    return language === undefined ? {...player, isOnline} : {...player, isOnline, language};
  });
  return {...summary, players, ...(storage === undefined ? {} : {storage})};
}
