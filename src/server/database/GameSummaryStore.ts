import {AdminGameSummary} from '../../common/admin/AdminGameSummary';
import {GameId, PlayerId} from '../../common/Types';

/**
 * What the admin page stores about a game instead of keeping the whole game in memory.
 *
 * The summary is enough for the games table. The other fields stay server-side: they let the dashboard
 * count activity without loading the game either.
 */
export type StoredGameSummary = {
  summary: AdminGameSummary;
  /** Player ids, in the same order as summary.players: online state and language are read live. */
  playerIds: ReadonlyArray<PlayerId>;
  /** Names of the human players, for the dashboard's activity count. */
  humanPlayers: ReadonlyArray<string>;
  hasHuman: boolean;
  /** Times of the game log entries, for the dashboard's days and weeks. */
  eventTimesMs: ReadonlyArray<number>;
};

/** A database that keeps admin summaries next to the games. */
export interface IGameSummaryStore {
  getGameSummaries(): Promise<ReadonlyMap<GameId, StoredGameSummary>>;
  getGameSummary(gameId: GameId): Promise<StoredGameSummary | undefined>;
  saveGameSummary(entry: StoredGameSummary): Promise<void>;
  deleteGameSummary(gameId: GameId): Promise<void>;
}

export function isGameSummaryStore(database: unknown): database is IGameSummaryStore {
  const candidate = database as Partial<IGameSummaryStore> | undefined;
  return typeof candidate?.getGameSummaries === 'function' &&
    typeof candidate.getGameSummary === 'function' &&
    typeof candidate.saveGameSummary === 'function' &&
    typeof candidate.deleteGameSummary === 'function';
}
