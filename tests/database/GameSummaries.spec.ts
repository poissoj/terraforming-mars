import {expect} from 'chai';
import BetterSqlite3 = require('better-sqlite3');
import {GameId} from '../../src/common/Types';
import {IN_MEMORY_SQLITE_PATH, SQLite} from '../../src/server/database/SQLite';
import {storedGameSummary} from '../../src/server/admin/storedGameSummary';
import {loadAdminGameSummaries} from '../../src/server/admin/adminGameSummaries';
import {GameLoader} from '../../src/server/database/GameLoader';
import {restoreTestDatabase, restoreTestGameLoader, setTestDatabase, setTestGameLoader} from '../testing/setup';
import {FakeClock} from '../common/FakeClock';
import {testGame} from '../TestGame';

class TestSQLite extends SQLite {
  constructor(filename: string = IN_MEMORY_SQLITE_PATH) {
    super(filename, true);
  }
  public get database(): BetterSqlite3.Database {
    return this.db;
  }
}

describe('Game summaries', () => {
  let db: TestSQLite;

  beforeEach(async () => {
    db = new TestSQLite();
    await db.initialize();
  });

  it('stores, reads and deletes a summary', async () => {
    const [game] = testGame(2);
    const entry = storedGameSummary(game);

    await db.saveGameSummary(entry);

    const loaded = await db.getGameSummary(game.id as GameId);
    expect(loaded?.summary.id).eq(game.id);
    expect(loaded?.summary.players.map((player) => player.name)).deep.eq(game.players.map((player) => player.name));
    expect(loaded?.playerIds).deep.eq(game.players.map((player) => player.id));
    expect(loaded?.hasHuman).is.true;
    expect(loaded?.eventTimesMs).deep.eq(game.gameLog.map((entry) => entry.timestamp));
    expect((await db.getGameSummaries()).size).eq(1);

    await db.deleteGameSummary(game.id as GameId);
    expect(await db.getGameSummary(game.id as GameId)).is.undefined;
    expect((await db.getGameSummaries()).size).eq(0);
  });

  it('deletes summaries with the game', async () => {
    const [game] = testGame(1);
    await db.saveGameSummary(storedGameSummary(game));

    await db.deleteGame(game.id as GameId);

    expect(await db.getGameSummary(game.id as GameId)).is.undefined;
  });

  it('writes and removes the summary with the game lifecycle', async () => {
    const loader = GameLoader.newTestInstance({sleepMillis: 0, evictMillis: 100, idleMillis: 1000, sweep: 'manual'}, new FakeClock());
    setTestDatabase(db);
    setTestGameLoader(loader);
    try {
      const [game] = testGame(2);
      await loader.add(game);
      await loader.saveGame(game);
      expect(await db.getGameSummary(game.id as GameId)).is.not.undefined;
      expect((await loadAdminGameSummaries(loader)).map((entry) => entry.summary.id)).deep.eq([game.id]);

      await loader.deleteGame(game.id as GameId);
      expect(await db.getGameSummary(game.id as GameId)).is.undefined;
    } finally {
      restoreTestDatabase();
      restoreTestGameLoader();
    }
  });
});
