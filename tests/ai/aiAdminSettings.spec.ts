import {expect} from 'chai';
import {aiAdminSettings} from '../../src/server/ai/aiEngineChoice';
import {serverSettingDefinition} from '../../src/common/admin/serverSettings';

// The Rust AI plays what it can, the TypeScript AI every other setting no other program could play: no .env value
// and no admin setting may change that.
describe('AI admin settings', () => {
  const keys = ['AI_ENGINE', 'AI_TYPESCRIPT_FALLBACK'] as const;
  const previous: Record<string, string | undefined> = {};

  beforeEach(() => keys.forEach((key) => previous[key] = process.env[key]));
  afterEach(() => keys.forEach((key) => {
    if (previous[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previous[key];
    }
  }));

  it('ignores an old .env that asks for another engine or drops the stand-in', () => {
    process.env.AI_ENGINE = 'typescript';
    process.env.AI_TYPESCRIPT_FALLBACK = 'false';
    expect(aiAdminSettings()).deep.eq({engine: 'rust', typescriptFallback: true});
  });

  it('is Rust with the TypeScript stand-in without any setting', () => {
    keys.forEach((key) => delete process.env[key]);
    expect(aiAdminSettings()).deep.eq({engine: 'rust', typescriptFallback: true});
  });

  it('offers no admin switch for the AI engine', () => {
    expect(serverSettingDefinition('AI_ENGINE')).is.undefined;
    expect(serverSettingDefinition('AI_TYPESCRIPT_FALLBACK')).is.undefined;
  });
});
