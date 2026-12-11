import {isDeepStrictEqual} from 'util';
import BetterSqlite3 = require('better-sqlite3');
import {GameId} from '../../common/Types';
import {SerializedGame} from '../SerializedGame';
import {AdminGameStorage} from '../../common/admin/AdminGameStorage';

/**
 * A row of `games`: the state as JSON and, for saves stored without repetition, the length of the
 * game's log and replay track that this save stops at.
 */
export type StoredSave = {
  game: string,
  log_length: number | null,
  replay_track_length: number | null,
  /** 1: this save keeps its own replay track (it is not a prefix of the shared one). */
  replay_track_own: number,
};

/** The parts of every save of a game that are stored once, in `game_logs`. */
type SharedGameParts = {
  log: string,
  options: string | null,
  replay_track: string | null,
};

/** How long the space per game is reused: summing it reads the size of every save (about 2 s for 4 GB). */
const SIZES_TTL_MS = 60 * 1000;

const yieldToServer = () => new Promise<void>((resolve) => setImmediate(resolve));

const sameJSON = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function isPrefix(candidate: ReadonlyArray<unknown>, stored: ReadonlyArray<unknown>): boolean {
  if (candidate.length > stored.length) {
    return false;
  }
  for (let index = 0; index < candidate.length; index++) {
    if (!sameJSON(candidate[index], stored[index])) {
      return false;
    }
  }
  return true;
}

/**
 * The parts of the SQLite game state that are the same in every save, stored once per game in
 * `game_logs` instead of in every save: the game log, the game options and the replay track.
 *
 * A compact save keeps its state without those parts in `games.game`; it stores in
 * `games.log_length` / `games.replay_track_length` how much of the shared log / track it used.
 * The log and the track only grow, so a save's copy is a prefix of the game's copy (after an undo
 * the game goes on from an earlier prefix, as in PostgreSQL). Old saves (`log_length` NULL) still
 * carry their whole log; saves without shared options still carry their options.
 */
export class SQLiteGameLogs {
  private sizes: {atMs: number, byGame: Map<GameId, AdminGameStorage>} | undefined;

  public constructor(private readonly db: () => BetterSqlite3.Database) {}

  public initialize(): void {
    this.db().exec('CREATE TABLE IF NOT EXISTS game_logs(game_id varchar NOT NULL, log text NOT NULL, options text, replay_track text, PRIMARY KEY (game_id))');
    // Work left for the next start; 'vacuum': converted games freed space inside the file
    this.db().exec('CREATE TABLE IF NOT EXISTS game_storage_tasks(name varchar NOT NULL, PRIMARY KEY (name))');
    const columns = this.db().prepare<[], {name: string}>('PRAGMA table_info(games)').all();
    if (!columns.some((column) => column.name === 'log_length')) {
      this.db().exec('ALTER TABLE games ADD COLUMN log_length integer');
    }
    if (!columns.some((column) => column.name === 'replay_track_length')) {
      this.db().exec('ALTER TABLE games ADD COLUMN replay_track_length integer');
    }
    if (!columns.some((column) => column.name === 'replay_track_own')) {
      this.db().exec('ALTER TABLE games ADD COLUMN replay_track_own integer NOT NULL DEFAULT 0');
    }
    if (!columns.some((column) => column.name === 'state_bytes')) {
      this.db().exec('ALTER TABLE games ADD COLUMN state_bytes integer');
    }
    const sharedColumns = this.db().prepare<[], {name: string}>('PRAGMA table_info(game_logs)').all();
    if (!sharedColumns.some((column) => column.name === 'options')) {
      this.db().exec('ALTER TABLE game_logs ADD COLUMN options text');
    }
    if (!sharedColumns.some((column) => column.name === 'replay_track')) {
      this.db().exec('ALTER TABLE game_logs ADD COLUMN replay_track text');
    }
    this.backfillStateBytes();
    // Covering index: storageSizes sums only these small columns, without reading the game JSON rows
    this.db().exec('CREATE INDEX IF NOT EXISTS games_size_idx ON games(game_id, state_bytes, log_length)');
    this.maybeReclaimSpace();
  }

  /**
   * Gives the space of converted games back to the disk (VACUUM). SQLite only reuses freed pages inside the file;
   * shrinking it rewrites the whole database and blocks the server meanwhile (about a minute for 4 GB), so it
   * happens once at the start after a conversion, before anybody plays (servers update while nobody plays).
   */
  /**
   * One-time migration: the size of a state used to be computed by reading every game row. Keep it in the
   * row so listing games only sums small integers. The size is in bytes, as octet_length(game) was.
   */
  private backfillStateBytes(): void {
    const missing = this.db().prepare<[], {count: number}>('SELECT COUNT(*) AS count FROM games WHERE state_bytes IS NULL').get()?.count ?? 0;
    if (missing === 0) {
      return;
    }
    const start = Date.now();
    try {
      this.db().exec('UPDATE games SET state_bytes = octet_length(game) WHERE state_bytes IS NULL');
      console.log(`SQLite: filled state sizes for ${missing} saves in ${Math.round((Date.now() - start) / 1000)} s`);
    } catch (error) {
      // The fallback in storageSizes still gives correct values, only more slowly
      console.error('SQLite: filling state sizes failed; the next start tries again:', error);
    }
  }

  private maybeReclaimSpace(): void {
    if (this.db().prepare('SELECT 1 FROM game_storage_tasks WHERE name = ?').get('vacuum') === undefined) {
      return;
    }
    const bytes = () => {
      const pages = this.db().prepare<[], {page_count: number}>('PRAGMA page_count').get()?.page_count ?? 0;
      const pageSize = this.db().prepare<[], {page_size: number}>('PRAGMA page_size').get()?.page_size ?? 0;
      return pages * pageSize;
    };
    const before = bytes();
    const startMs = Date.now();
    try {
      this.db().exec('VACUUM');
      // In WAL mode the rewritten pages pass through the log file first; give its space back too
      this.db().pragma('wal_checkpoint(TRUNCATE)');
      this.db().prepare('DELETE FROM game_storage_tasks WHERE name = ?').run('vacuum');
      console.log(`SQLite: space of converted games given back, ${Math.round(before / 1e6)} MB -> ${Math.round(bytes() / 1e6)} MB in ${Math.round((Date.now() - startMs) / 1000)} s`);
    } catch (error) {
      // E.g. a full disk: the database stays as it was and the next start tries again
      console.error('SQLite: giving back the space of converted games failed, tried again at the next start:', error);
    }
  }

  /** The complete game of a stored save. */
  public compose(gameId: GameId, save: StoredSave): SerializedGame {
    const game = JSON.parse(save.game);
    const needsShared = save.log_length !== null || save.replay_track_length !== null || game.gameOptions === undefined;
    if (!needsShared) {
      return game;
    }
    const shared = this.storedShared(gameId);
    if (save.log_length !== null) {
      const log = shared === undefined ? undefined : JSON.parse(shared.log);
      if (log === undefined || log.length < save.log_length) {
        throw new Error(`Game ${gameId}: the stored log is shorter than a save needs (${log?.length ?? 0} < ${save.log_length}).`);
      }
      log.length = save.log_length;
      game.gameLog = log;
    }
    if (game.gameOptions === undefined) {
      if (shared?.options === null || shared?.options === undefined) {
        throw new Error(`Game ${gameId}: the shared game options are missing.`);
      }
      game.gameOptions = JSON.parse(shared.options);
    }
    if (save.replay_track_length !== null) {
      const track = shared?.replay_track === null || shared?.replay_track === undefined ? undefined : JSON.parse(shared.replay_track);
      if (track === undefined || track.length < save.replay_track_length) {
        throw new Error(`Game ${gameId}: the stored replay track is shorter than a save needs (${track?.length ?? 0} < ${save.replay_track_length}).`);
      }
      track.length = save.replay_track_length;
      game.replayTrack = track;
    }
    return game;
  }

  /**
   * Splits a save into the state stored in the row and the parts stored once; writes the shared parts.
   *
   * Only the newest save of a game (or one after an undo removed the newer ones) sets the game's log,
   * options and replay track. An older save written again keeps them as they are: it only refers to
   * them when its own copy is a prefix of the stored copy, otherwise the row keeps its own copy.
   */
  public store(gameId: GameId, saveId: number, serialized: SerializedGame): {stateJSON: string, logLength: number | null, replayTrackLength: number | null, replayTrackOwn: number} {
    this.sizes?.byGame.delete(gameId);
    const {gameLog, gameOptions, replayTrack, ...rest} = serialized;
    const state: Partial<SerializedGame> = rest;
    const shared = this.storedShared(gameId);
    const storedLog: SerializedGame['gameLog'] | undefined = shared === undefined ? undefined : JSON.parse(shared.log);
    const storedTrack: Array<unknown> | undefined = shared?.replay_track === null || shared?.replay_track === undefined ? undefined : JSON.parse(shared.replay_track);
    const newest = this.db().prepare<[GameId], {save_id: number | null}>('SELECT MAX(save_id) AS save_id FROM games WHERE game_id = ?').get(gameId)?.save_id ?? null;
    const isNewest = shared === undefined || newest === null || saveId >= newest;
    // A resident game whose log an idle sweep dropped (Cache.sweep) must never shorten the stored log
    const log: SerializedGame['gameLog'] = gameLog.length === 0 && storedLog !== undefined ? storedLog : gameLog;
    if (gameLog.length === 0 && storedLog !== undefined) {
      console.error(`SQLite: game ${gameId} saved with an empty log, the stored log is kept`);
    }

    if (isNewest) {
      const track = replayTrack ?? [];
      this.writeShared(gameId, log, gameOptions, track);
      return {stateJSON: JSON.stringify(state), logLength: log.length, replayTrackLength: track.length, replayTrackOwn: 0};
    }

    if (shared?.options === null || shared?.options === undefined || !sameJSON(gameOptions, JSON.parse(shared.options))) {
      state.gameOptions = gameOptions;
    }

    let replayTrackLength: number | null;
    let replayTrackOwn = 0;
    if (replayTrack === undefined) {
      replayTrackLength = 0;
    } else if (storedTrack !== undefined && isPrefix(replayTrack, storedTrack)) {
      replayTrackLength = replayTrack.length;
    } else {
      state.replayTrack = replayTrack;
      replayTrackLength = null;
      replayTrackOwn = 1;
    }

    if (storedLog !== undefined && isPrefix(log, storedLog)) {
      return {stateJSON: JSON.stringify(state), logLength: log.length, replayTrackLength, replayTrackOwn};
    }
    state.gameLog = log;
    return {stateJSON: JSON.stringify(state), logLength: null, replayTrackLength, replayTrackOwn};
  }

  public delete(gameId: GameId): void {
    this.db().prepare('DELETE FROM game_logs WHERE game_id = ?').run(gameId);
    this.sizes?.byGame.delete(gameId);
  }

  public storageSizes(): ReadonlyMap<GameId, AdminGameStorage> {
    if (this.sizes !== undefined && Date.now() - this.sizes.atMs < SIZES_TTL_MS) {
      const missing = this.db().prepare<[], {game_id: GameId}>('SELECT DISTINCT game_id FROM games').all()
        .filter((row) => !this.sizes?.byGame.has(row.game_id));
      for (const {game_id: gameId} of missing) {
        const size = this.sizeOf(gameId);
        if (size !== undefined) {
          this.sizes.byGame.set(gameId, size);
        }
      }
      return this.sizes.byGame;
    }
    const rows = this.db().prepare<[], {game_id: GameId, bytes: number, legacy: number}>(
      `SELECT game_id, ${this.stateBytesExpression()} AS bytes, SUM(log_length IS NULL OR (replay_track_length IS NULL AND replay_track_own = 0)) AS legacy FROM games GROUP BY game_id`).all();
    const shared = new Map(this.db().prepare<[], {game_id: GameId, bytes: number}>(
      'SELECT game_id, octet_length(log) + COALESCE(octet_length(options), 0) + COALESCE(octet_length(replay_track), 0) AS bytes FROM game_logs').all()
      .map((row) => [row.game_id, row.bytes]));
    const byGame = new Map<GameId, AdminGameStorage>();
    for (const row of rows) {
      byGame.set(row.game_id, {bytes: row.bytes + (shared.get(row.game_id) ?? 0), compact: row.legacy === 0});
    }
    this.sizes = {atMs: Date.now(), byGame};
    return byGame;
  }

  /**
   * Rewrites the old saves of a game without their repeated log, options and replay track, one save
   * per transaction with a pause in between, so the running server stays responsive. Each save is
   * read back and must give exactly the game it held before; otherwise its transaction is rolled
   * back and the game keeps it in the old format.
   */
  public async compactGame(gameId: GameId): Promise<AdminGameStorage | undefined> {
    const saveIds = this.db().prepare<[GameId], {save_id: number}>(
      'SELECT save_id FROM games WHERE game_id = ? AND (log_length IS NULL OR (replay_track_length IS NULL AND replay_track_own = 0)) ORDER BY save_id')
      .all(gameId).map((row) => row.save_id);
    // The newest save carries the log, options and track every older save starts with. When they are
    // still in it, they become the game's shared copy, as long as the stored copy is their start (so
    // saves already converted keep theirs); this also mends a copy an older save written again
    // shortened before that could not happen any more (SQLiteGameLogs.store).
    const newest = this.db().prepare<[GameId], StoredSave>(
      'SELECT game, log_length, replay_track_length, replay_track_own FROM games WHERE game_id = ? ORDER BY save_id DESC LIMIT 1').get(gameId);
    if (saveIds.length > 0 && newest !== undefined && (newest.log_length === null || (newest.replay_track_length === null && newest.replay_track_own === 0))) {
      const state = JSON.parse(newest.game);
      const newestLog: Array<unknown> = state.gameLog ?? [];
      const newestTrack: Array<unknown> = state.replayTrack ?? [];
      const newestOptions = state.gameOptions;
      const shared = this.storedShared(gameId);
      const sharedLog: Array<unknown> | undefined = shared === undefined ? undefined : JSON.parse(shared.log);
      const sharedTrack: Array<unknown> | undefined = shared?.replay_track === null || shared?.replay_track === undefined ? undefined : JSON.parse(shared.replay_track);
      const log = sharedLog === undefined || isPrefix(sharedLog, newestLog) ? newestLog : sharedLog;
      const track = sharedTrack === undefined || isPrefix(sharedTrack, newestTrack) ? newestTrack : sharedTrack;
      if (newestOptions !== undefined) {
        this.writeShared(gameId, log, newestOptions, track);
      }
    }
    let failures = 0;
    for (const saveId of saveIds) {
      await yieldToServer();
      try {
        this.db().transaction(() => this.compactSave(gameId, saveId))();
      } catch (error) {
        failures++;
        console.error(`SQLite: save ${saveId} of game ${gameId} stays in the old format:`, error);
      }
    }
    if (failures > 0) {
      console.error(`SQLite: ${failures} of ${saveIds.length} saves of game ${gameId} stay in the old format`);
    }
    if (failures < saveIds.length) {
      this.db().prepare('INSERT INTO game_storage_tasks (name) VALUES (?) ON CONFLICT (name) DO NOTHING').run('vacuum');
    }
    this.sizes?.byGame.delete(gameId);
    return this.sizeOf(gameId);
  }

  private compactSave(gameId: GameId, saveId: number): void {
    const row = this.db().prepare<[GameId, number], StoredSave>(
      'SELECT game, log_length, replay_track_length, replay_track_own FROM games WHERE game_id = ? AND save_id = ?').get(gameId, saveId);
    if (row === undefined || (row.log_length !== null && (row.replay_track_length !== null || row.replay_track_own === 1))) {
      return;
    }
    const original: SerializedGame = JSON.parse(row.game);
    const shared = this.storedShared(gameId);
    if (shared === undefined) {
      throw new Error('the shared game parts are missing');
    }
    const sharedLog: Array<unknown> = JSON.parse(shared.log);
    const sharedTrack: Array<unknown> | undefined = shared.replay_track === null ? undefined : JSON.parse(shared.replay_track);
    const sharedOptions = shared.options;

    let logLength = row.log_length;
    if (logLength === null) {
      const log = original.gameLog ?? [];
      if (!isPrefix(log, sharedLog)) {
        throw new Error('its log is not the start of the stored log');
      }
      logLength = log.length;
    }

    const {gameLog: _gameLog, gameOptions, replayTrack, ...rest} = original;
    const state: Partial<SerializedGame> = rest;
    if (gameOptions !== undefined && (sharedOptions === null || !sameJSON(gameOptions, JSON.parse(sharedOptions)))) {
      state.gameOptions = gameOptions;
    }

    let replayTrackLength: number | null = row.replay_track_length;
    let replayTrackOwn = row.replay_track_own;
    if (replayTrackLength === null) {
      if (replayTrack === undefined) {
        replayTrackLength = 0;
        replayTrackOwn = 0;
      } else if (sharedTrack !== undefined && isPrefix(replayTrack, sharedTrack)) {
        replayTrackLength = replayTrack.length;
        replayTrackOwn = 0;
      } else {
        state.replayTrack = replayTrack;
        replayTrackOwn = 1;
      }
    }

    const stateJSON = JSON.stringify(state);
    this.db().prepare('UPDATE games SET game = ?, log_length = ?, replay_track_length = ?, replay_track_own = ?, state_bytes = ? WHERE game_id = ? AND save_id = ?')
      .run(stateJSON, logLength, replayTrackLength, replayTrackOwn, Buffer.byteLength(stateJSON, 'utf8'), gameId, saveId);
    const written = this.db().prepare<[GameId, number], StoredSave>(
      'SELECT game, log_length, replay_track_length, replay_track_own FROM games WHERE game_id = ? AND save_id = ?').get(gameId, saveId);
    // Saves already compacted for the log (or track) do not carry that property; compose gives
    // them the shared prefix back.
    if (logLength !== null) {
      original.gameLog = row.log_length !== null ?
        sharedLog.slice(0, row.log_length) as SerializedGame['gameLog'] :
        (original.gameLog ?? []);
    }
    if (gameOptions === undefined && sharedOptions !== null) {
      original.gameOptions = JSON.parse(sharedOptions);
    }
    if (replayTrackLength !== null) {
      original.replayTrack = (sharedTrack ?? []).slice(0, replayTrackLength) as NonNullable<SerializedGame['replayTrack']>;
    } else {
      original.replayTrack ??= [];
    }
    if (written === undefined || !isDeepStrictEqual(this.compose(gameId, written), original)) {
      throw new Error('it does not read back as before');
    }
  }

  /** The fast form once the migration is complete; the old form only if a row still lacks its size. */
  private stateBytesExpression(): string {
    const missing = this.db().prepare('SELECT 1 FROM games WHERE state_bytes IS NULL LIMIT 1').get();
    return missing === undefined ? 'SUM(state_bytes)' : 'SUM(COALESCE(state_bytes, octet_length(game)))';
  }

  private sizeOf(gameId: GameId): AdminGameStorage | undefined {
    const row = this.db().prepare<[GameId], {bytes: number | null, legacy: number | null}>(
      `SELECT ${this.stateBytesExpression()} AS bytes, SUM(log_length IS NULL OR (replay_track_length IS NULL AND replay_track_own = 0)) AS legacy FROM games WHERE game_id = ?`).get(gameId);
    if (row === undefined || row.bytes === null) {
      return undefined;
    }
    return {bytes: row.bytes + (this.storedSharedSize(gameId) ?? 0), compact: row.legacy === 0};
  }

  private storedShared(gameId: GameId): SharedGameParts | undefined {
    return this.db().prepare<[GameId], SharedGameParts>('SELECT log, options, replay_track FROM game_logs WHERE game_id = ?').get(gameId);
  }

  private storedSharedSize(gameId: GameId): number | undefined {
    return this.db().prepare<[GameId], {bytes: number}>(
      'SELECT octet_length(log) + COALESCE(octet_length(options), 0) + COALESCE(octet_length(replay_track), 0) AS bytes FROM game_logs WHERE game_id = ?')
      .get(gameId)?.bytes;
  }

  private writeShared(gameId: GameId, log: ReadonlyArray<unknown>, options: unknown, replayTrack: ReadonlyArray<unknown>): void {
    this.db().prepare(
      'INSERT INTO game_logs (game_id, log, options, replay_track) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT (game_id) DO UPDATE SET log = excluded.log, options = excluded.options, replay_track = excluded.replay_track')
      .run(gameId, JSON.stringify(log), JSON.stringify(options), JSON.stringify(replayTrack));
  }
}
