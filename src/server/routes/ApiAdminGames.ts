import * as responses from '../server/responses';
import {Handler} from './Handler';
import {Context} from './IHandler';
import {Request} from '../Request';
import {Response} from '../Response';
import {AdminGameSummary} from '../../common/admin/AdminGameSummary';
import {GameId} from '../../common/Types';
import {ImportedGamesStore} from '../admin/ImportedGamesStore';
import {loadAdminGameSummaries, visibleAdminGameSummary} from '../admin/adminGameSummaries';
import {Database} from '../database/Database';
import {IGameStorage} from '../database/GameStorage';

/** All games for the admin overview: own games and imported results, newest first. */
export class ApiAdminGames extends Handler {
  public static readonly INSTANCE = new ApiAdminGames();
  constructor(
    private readonly importedGames: ImportedGamesStore = ImportedGamesStore.getInstance(),
    private readonly storage: () => IGameStorage | undefined = () => Database.gameStorage()) {
    super({validateServerId: true});
  }

  public override async get(_req: Request, res: Response, ctx: Context): Promise<void> {
    // AI training games are filtered inside, like games without a human player
    const entries = await loadAdminGameSummaries(ctx.gameLoader);
    const sizes = await this.storage()?.storageSizes();
    const localSummaries: Array<AdminGameSummary> = entries.map((entry) => {
      return visibleAdminGameSummary(entry, sizes?.get(entry.summary.id as GameId));
    });
    const summaries = [...localSummaries, ...this.importedGames.list()]
      .sort((first, second) => second.createdTimeMs - first.createdTimeMs);
    responses.writeJson(res, ctx, summaries);
  }
}
