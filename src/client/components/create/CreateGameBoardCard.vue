<template>
  <div>
    <BoardSelector class="create-game-board-selector" :boards="boards" :shuffleMap="shuffleMap"
      :label="false" :boardName="randomBoard ? drawnBoard : undefined"
      @update:boards="onBoards" @update:shuffleMap="onShuffleMap" />
    <CreateGameBoardPreview v-if="!seededGame" :config="boardPreviewConfig"
      :isRandom="randomBoard || shuffleMap" :fitHeight="fitHeight" :allowedBoards="allowedBoards"
      @reroll="reroll" @drawn="onDrawn" @goals="onGoals" />
  </div>
</template>

<script setup lang="ts">
import {computed, watch} from 'vue';
import {BoardName} from '@/common/boards/BoardName';
import {NewGameConfig} from '@/common/game/NewGameConfig';
import {CustomMA} from '@/common/ma/CustomMA';
import BoardSelector from './BoardSelector.vue';
import CreateGameBoardPreview from './CreateGameBoardPreview.vue';

/** Board card content: board pool, random draw and the board preview, all validated before a board is shown. */
const boards = defineModel<Array<BoardName>>('boards', {required: true});
const shuffleMap = defineModel<boolean>('shuffleMap', {required: true});
const seed = defineModel<number>('seed', {required: true});
const drawnBoard = defineModel<BoardName | undefined>('drawnBoard', {default: undefined});
const goals = defineModel<CustomMA | undefined>('goals', {default: undefined});
const props = withDefaults(defineProps<{
  // Settings for the preview; boards and seed come from the model
  config: NewGameConfig;
  // Boards the AI can play; undefined = no restriction
  allowedBoards?: ReadonlyArray<BoardName>;
  // In a fixed-height column: fit the planet into the height left by the other cards
  fitHeight?: boolean;
  // Seeded game: its board comes from the loaded game, not a draw
  seededGame?: boolean;
}>(), {allowedBoards: undefined, fitHeight: false, seededGame: false});

const randomBoard = computed(() => boards.value.length > 1);
const boardPreviewConfig = computed<NewGameConfig>(() => ({
  ...props.config,
  boards: boards.value,
  boardSeed: seed.value,
  shuffleMapOption: shuffleMap.value,
}));

function isBoardAllowed(boardName: BoardName): boolean {
  return props.allowedBoards === undefined || props.allowedBoards.includes(boardName);
}

function canReroll(boardName: BoardName): boolean {
  return randomBoard.value && props.allowedBoards !== undefined &&
    !isBoardAllowed(boardName) &&
    boards.value.some((board) => isBoardAllowed(board));
}

function ensureCompatibleBoard(): void {
  if (drawnBoard.value !== undefined && canReroll(drawnBoard.value)) {
    rerollInvalidBoard();
  }
}

// Manual reroll: keep the current board name and goals while the next preview loads
function reroll(): void {
  seed.value = Math.random();
}

// The displayed board itself became invalid (AI support changed): do not keep its name
function rerollInvalidBoard(): void {
  drawnBoard.value = undefined;
  goals.value = undefined;
  reroll();
}

function onBoards(value: Array<BoardName>): void {
  boards.value = value;
  drawnBoard.value = undefined;
  goals.value = undefined;
}

function onShuffleMap(value: boolean): void {
  shuffleMap.value = value;
}

function onDrawn(boardName: BoardName): void {
  if (canReroll(boardName)) {
    reroll();
    return;
  }
  drawnBoard.value = boardName;
}

function onGoals(value: CustomMA | undefined): void {
  goals.value = value;
}

// The support can arrive after the first draw: reject a board that became invalid
watch(() => props.allowedBoards, ensureCompatibleBoard);
</script>
