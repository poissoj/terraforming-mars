import {AiAdminSettings, AiEngineDecision, aiEngineFor, aiSettingsOf} from '../../common/ai/aiCompatibility';
import {AiSupport, EMPTY_AI_SUPPORT} from '../../common/ai/aiSupportContract';
import {TYPESCRIPT_AI_SUPPORT} from '../../common/ai/typescript/typescriptAiSupport';
import {BoardName} from '../../common/boards/BoardName';
import {NewGameConfig} from '../../common/game/NewGameConfig';
import {rustAiInstalled} from './rust/RustMirror';
import {rustAiSupportFile} from './rust/rustAiSupportFile';
import {cardModuleOf} from '../cards/cardModuleOf';

/**
 * The Rust AI plays the settings it can; every other setting the TypeScript AI can play gets the TypeScript AI instead
 * of no AI at all. No server setting changes this: AI_ENGINE and AI_TYPESCRIPT_FALLBACK in an old .env are ignored.
 *
 * This decides who plays a new game, not who stands in during it: a game started with the Rust AI gives its decisions
 * to the TypeScript AI whenever the Rust AI has no answer (aiStandIns.ts, independent of this setting).
 */
export const RUST_WITH_TYPESCRIPT_FALLBACK: AiAdminSettings = Object.freeze({engine: 'rust', typescriptFallback: true});

export function aiAdminSettings(): AiAdminSettings {
  return RUST_WITH_TYPESCRIPT_FALLBACK;
}

let rustAiSupportForTest: AiSupport | undefined = undefined;

/** What the Rust AI of this server plays: nothing without the program, otherwise its support file. */
export function rustAiSupport(): AiSupport {
  if (rustAiSupportForTest !== undefined) {
    return rustAiSupportForTest;
  }
  return rustAiInstalled() ? rustAiSupportFile.get() : EMPTY_AI_SUPPORT;
}

/** for testing: what the Rust AI plays where no Rust program is installed; undefined restores the real check */
export function setRustAiSupportForTest(support: AiSupport | undefined): void {
  rustAiSupportForTest = support;
}

/** Which AI plays a new game with these settings on this server. */
export function decideAiEngine(config: NewGameConfig, boardName: BoardName | undefined): AiEngineDecision {
  return aiEngineFor(aiSettingsOf(config, boardName, cardModuleOf), {rust: rustAiSupport(), typescript: TYPESCRIPT_AI_SUPPORT}, aiAdminSettings());
}
