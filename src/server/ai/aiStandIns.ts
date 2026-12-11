import {IPlayer} from '../IPlayer';
import {PlayerInput} from '../PlayerInput';
import {InputResponse} from '../../common/inputs/InputResponse';
import {chooseResponse} from './chooseResponse';
import {quickResponse} from './quickResponse';

/** Answers for an AI player when its own engine has none or the game refuses it, tried in order. */
export type AiStandIn = {name: 'typescript' | 'quick', answer: () => InputResponse | undefined};

/**
 * Who stands in for an AI player, in order. Rust AI players always get the TypeScript AI first: a Rust answer it never
 * got or that the game refused becomes a TypeScript decision, never a quick answer. The quick answer is always last,
 * so the game never stops (random answers follow in processWithFallback). TypeScript AI players decide with
 * chooseResponse already, so only the quick answer stands in.
 *
 * This is independent of the admin setting `typescriptFallback`, which only decides who plays a new game whose
 * settings the Rust AI cannot handle (aiCompatibility.ts).
 */
export function aiStandIns(player: IPlayer, input: PlayerInput): Array<AiStandIn> {
  const standIns: Array<AiStandIn> = [];
  if (player.aiEngine === 'rust') {
    standIns.push({name: 'typescript', answer: () => chooseResponse(input, player, player.aiLevel ?? 'normal')});
  }
  standIns.push({name: 'quick', answer: () => quickResponse(input, player)});
  return standIns;
}
