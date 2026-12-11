import {expect} from 'chai';
import {BoardName} from '../../src/common/boards/BoardName';
import {EMPTY_AI_SUPPORT} from '../../src/common/ai/aiSupportContract';
import {TYPESCRIPT_AI_SUPPORT} from '../../src/common/ai/typescript/typescriptAiSupport';
import {decideAiEngine, setRustAiSupportForTest} from '../../src/server/ai/aiEngineChoice';
import {NewGameConfig} from '../../src/common/game/NewGameConfig';
import {newGameConfigForTest} from '../routes/newGameConfigForTest';

// What the server decides for a new game: Rust where it can, the TypeScript AI for the rest, no AI where neither can
describe('decideAiEngine', () => {
  afterEach(() => setRustAiSupportForTest(undefined));

  function config(changes: Partial<NewGameConfig> = {}): NewGameConfig {
    const base = newGameConfigForTest();
    return {...base, ...changes, players: [
      {...base.players[0], name: 'Human'},
      {name: 'Bot', color: 'blue', beginner: false, handicap: 0, first: false, aiLevel: 'normal'},
    ]};
  }

  it('keeps the Rust AI where it plays the settings', () => {
    setRustAiSupportForTest(TYPESCRIPT_AI_SUPPORT);
    expect(decideAiEngine(config(), BoardName.THARSIS).engine).eq('rust');
  });

  it('gives the TypeScript AI the games the Rust AI cannot play, on every board', () => {
    setRustAiSupportForTest(EMPTY_AI_SUPPORT);
    const base = config();
    const official = {...base, expansions: {...base.expansions, venus: true, colonies: true, turmoil: true}};
    expect(decideAiEngine(official, BoardName.HOLLANDIA).engine).eq('typescript');
  });

  it('has no AI where neither program plays the settings', () => {
    setRustAiSupportForTest(EMPTY_AI_SUPPORT);
    const base = config();
    const decision = decideAiEngine({...base, expansions: {...base.expansions, ares: true}}, BoardName.THARSIS);
    expect(decision.engine).eq('none');
    expect(decision.reasons).deep.include({kind: 'expansion', id: 'ares'});
  });
});
