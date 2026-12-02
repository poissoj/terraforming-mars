<template>
  <div class="create-game-board-preview" :aria-busy="loading || rerolling">
    <ScaledBoard v-if="preview !== undefined" :class="{'create-game-board-preview--loading': loading}"
      :spaces="preview.spaces" :boardName="preview.boardName" planetOnly :maxScale="MAX_SCALE" :maxPlanetShare="MAX_PLANET_SHARE" :maxHeight="MAX_HEIGHT" :fitHeight="fitHeight" />
    <!-- New draw: bottom right next to the planet; it spins while the next board is on its way -->
    <button v-if="preview !== undefined && isRandom" type="button" :class="['create-game-icon-button', 'create-game-board-preview-reroll', {'create-game-board-preview-reroll--loading': rerolling}]"
      :disabled="rerolling" :title="$t('Draw again')" :aria-label="$t('Draw again')" @click="reroll">
      <svg class="create-game-head-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.34 5.66" /><path d="M20 4v7h-7" /></svg>
    </button>
    <p v-else-if="failed" class="create-game-note"><span v-i18n>The board could not be loaded.</span> {{ failureText }}</p>
  </div>
</template>

<script lang="ts">
import {defineComponent, PropType} from 'vue';
import {describeFailure, failureOf, fetchOrFail} from '@/client/utils/requestFailure';
import {paths} from '@/common/app/paths';
import {BoardName} from '@/common/boards/BoardName';
import {NewGameConfig} from '@/common/game/NewGameConfig';
import {BoardPreviewModel} from '@/common/models/BoardPreviewModel';
import ScaledBoard from '@/client/components/board/ScaledBoard.vue';

// Short pause after a change, so a quick series of clicks loads only once
const DEBOUNCE_MS = 150;
// The planet may grow beyond its original size, so it fills the column on large screens
const MAX_SCALE = 2;
// ...but never wider than 90 % of the card, so it does not crowd the card's edges
const MAX_PLANET_SHARE = 0.9;
// The board card height must not follow the window width: on wide screens the planet would push the page down
const MAX_HEIGHT = 400;

/**
 * Board of the game being created, built by the server from the same settings and board seed as the game itself
 * (api/boardpreview) – what is shown here is exactly the board the game gets.
 */
export default defineComponent({
  name: 'CreateGameBoardPreview',
  components: {ScaledBoard},
  emits: ['reroll', 'drawn', 'goals'],
  props: {
    config: {type: Object as PropType<NewGameConfig>, required: true},
    // Shown when the board or its bonuses are drawn: offers a new draw
    isRandom: {type: Boolean, default: false},
    // In a fixed-height column: also fit the planet into the height left by the other cards
    fitHeight: {type: Boolean, default: false},
    // A board not allowed (e.g. the AI cannot play it) is reported to the parent but never rendered
    allowedBoards: {type: Array as PropType<ReadonlyArray<BoardName> | undefined>, default: undefined},
  },
  data() {
    return {
      MAX_SCALE,
      MAX_PLANET_SHARE,
      MAX_HEIGHT,
      preview: undefined as BoardPreviewModel | undefined,
      loading: false,
      rerolling: false,
      failed: false,
      failureText: '',
      timer: undefined as ReturnType<typeof setTimeout> | undefined,
      // Answers can overtake each other: only the latest request counts
      requestNumber: 0,
    };
  },
  computed: {
    // Only the settings the board depends on; player names and the like do not reload it
    boardKey(): string {
      const {boards, boardSeed, shuffleMapOption, expansions, includedCards} = this.config;
      return JSON.stringify({boards, boardSeed, shuffleMapOption, expansions, includedCards});
    },
  },
  watch: {
    boardKey() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.load(), DEBOUNCE_MS);
    },
  },
  mounted() {
    this.load();
  },
  beforeUnmount() {
    clearTimeout(this.timer);
  },
  methods: {
    reroll(): void {
      this.rerolling = true;
      this.$emit('reroll');
    },
    async load(): Promise<void> {
      const requestNumber = ++this.requestNumber;
      this.loading = true;
      try {
        const response = await fetchOrFail(paths.API_BOARD_PREVIEW, {method: 'POST', body: JSON.stringify(this.config), headers: {'Content-Type': 'application/json'}});
        const preview = await response.json() as BoardPreviewModel;
        if (requestNumber === this.requestNumber) {
          this.failed = false;
          // Never show a board the AI cannot play: report it so the card draws again
          if (this.allowedBoards !== undefined && !this.allowedBoards.includes(preview.boardName)) {
            this.$emit('drawn', preview.boardName);
            return;
          }
          this.preview = preview;
          this.$emit('drawn', preview.boardName);
          this.$emit('goals', {milestones: preview.milestones, awards: preview.awards});
        }
      } catch (error) {
        console.error(error);
        if (requestNumber === this.requestNumber) {
          this.failureText = describeFailure(failureOf(error));
          this.failed = true;
        }
      } finally {
        if (requestNumber === this.requestNumber) {
          this.loading = false;
          this.rerolling = false;
        }
      }
    },
  },
});
</script>
