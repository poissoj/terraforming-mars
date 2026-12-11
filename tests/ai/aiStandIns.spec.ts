import {expect} from 'chai';
import {IPlayer} from '../../src/server/IPlayer';
import {testGame} from '../TestGame';
import {SelectOption} from '../../src/server/inputs/SelectOption';
import {aiStandIns} from '../../src/server/ai/aiStandIns';
import {processWithFallback} from '../../src/server/ai/aiDriver';
import {DecisionRecord, setDecisionRecorder} from '../../src/server/ai/decisionTrace';
import {InputResponse} from '../../src/common/inputs/InputResponse';
import {PlayerInput} from '../../src/server/PlayerInput';

describe('AI stand-ins', () => {
  it('Rust AI players always get the TypeScript AI first, then the quick answer', () => {
    const [, player] = testGame(2);
    player.aiEngine = 'rust';
    const names = aiStandIns(player, new SelectOption('Pass')).map((standIn) => standIn.name);
    expect(names).deep.eq(['typescript', 'quick']);
  });

  it('TypeScript AI players get only the quick answer (they already decided with the TypeScript AI)', () => {
    const [, player] = testGame(2);
    player.aiEngine = 'ts';
    expect(aiStandIns(player, new SelectOption('Pass')).map((standIn) => standIn.name)).deep.eq(['quick']);
  });

  it('the TypeScript stand-in records its decision, so the game keeps its AI decision lines', () => {
    const [game, player] = testGame(2);
    player.aiEngine = 'rust';
    player.aiLevel = 'normal';
    const records: Array<DecisionRecord> = [];
    setDecisionRecorder((record) => records.push(record));
    try {
      const standIn = aiStandIns(player, new SelectOption('Pass')).find((candidate) => candidate.name === 'typescript');
      expect(standIn?.answer()).deep.eq({type: 'option'});
    } finally {
      setDecisionRecorder(undefined);
    }
    expect(records).has.length(1);
    expect(records[0].gameId).eq(game.id);
    expect(records[0].human).is.undefined;
  });

  it('plays the next stand-in when one has no answer or the game refuses it', () => {
    const input = new SelectOption('Pass') as PlayerInput;
    const processed: Array<InputResponse> = [];
    let waiting = true;
    const [game, real] = testGame(2);
    const player: Pick<IPlayer, 'process' | 'getWaitingFor' | 'name' | 'game' | 'id'> = {
      name: 'Bot',
      id: real.id,
      game,
      getWaitingFor: () => waiting ? input : undefined,
      process: (response: InputResponse) => {
        if ((response as {type: string}).type === 'bad') {
          throw new Error('not an option');
        }
        processed.push(response);
        waiting = false;
      },
    };
    const reasons: Array<string> = [];
    const quick = {type: 'option'} as InputResponse;
    processWithFallback(player, input, {chosen: {type: 'bad'} as unknown as InputResponse, fromRust: true},
      [{name: 'typescript', answer: () => undefined}, {name: 'quick', answer: () => quick}], (reason) => reasons.push(reason));
    expect(processed).deep.eq([quick]);
    expect(reasons).deep.eq(['the game refused its answer: not an option']);
  });
});
