import {mount, shallowMount} from '@vue/test-utils';
import {expect} from 'chai';
import {globalConfig} from '../getLocalVue';
import CreateGameBoardCard from '@/client/components/create/CreateGameBoardCard.vue';
import CreateGameBoardPreview from '@/client/components/create/CreateGameBoardPreview.vue';
import {BoardName} from '@/common/boards/BoardName';
import {NewGameConfig} from '@/common/game/NewGameConfig';

function boardProps(overrides: Record<string, unknown> = {}) {
  return {
    boards: [BoardName.THARSIS, BoardName.HELLAS],
    shuffleMap: false,
    seed: 0.1,
    drawnBoard: undefined,
    goals: undefined,
    config: {} as NewGameConfig,
    allowedBoards: [BoardName.THARSIS],
    ...overrides,
  };
}

function mountCard(overrides: Record<string, unknown> = {}) {
  return shallowMount(CreateGameBoardCard, {
    ...globalConfig,
    props: boardProps(overrides),
  });
}

function draw(wrapper: ReturnType<typeof mountCard>, boardName: BoardName): void {
  wrapper.findComponent(CreateGameBoardPreview).vm.$emit('drawn', boardName);
}

function lastEmitted(wrapper: ReturnType<typeof mountCard>, event: string) {
  return wrapper.emitted(event)?.at(-1)?.[0];
}

describe('CreateGameBoardCard', () => {
  function mountWithSelector(overrides: Record<string, unknown> = {}) {
    return mount(CreateGameBoardCard, {
      ...globalConfig,
      props: boardProps(overrides),
      global: {
        ...globalConfig.global,
        stubs: {...globalConfig.global.stubs, teleport: true, CreateGameBoardPreview: true},
      },
    });
  }

  it('shows the name of a fixed board', () => {
    const wrapper = mountWithSelector({boards: [BoardName.HELLAS]});
    expect(wrapper.find('.create-game-board-selector').text().toLowerCase()).contains(BoardName.HELLAS);
  });

  it('shows the name of the drawn board in a random pool', () => {
    const wrapper = mountWithSelector({drawnBoard: BoardName.HELLAS});
    expect(wrapper.find('.create-game-board-selector').text().toLowerCase()).contains(BoardName.HELLAS);
  });

  it('returns from a random pool to a fixed board through the popup', async () => {
    const wrapper = mountWithSelector();
    await wrapper.find('#boardSelector-checkbox').setValue(true);
    const popup = wrapper.findComponent({name: 'BoardPopup'});
    expect(popup.exists()).is.true;

    await popup.findAll('.create-game-switch')[0].setValue(false);
    await popup.find('.dialog-frame-foot .btn-primary').trigger('click');

    expect(lastEmitted(wrapper, 'update:boards')).to.have.length(1);
  });

  it('keeps the current board name while a manual reroll loads', () => {
    const wrapper = mountCard({drawnBoard: BoardName.THARSIS});

    wrapper.findComponent(CreateGameBoardPreview).vm.$emit('reroll');
    expect(lastEmitted(wrapper, 'update:seed')).not.eq(0.1);
    expect(wrapper.emitted('update:drawnBoard')).is.undefined;
  });

  it('rerolls a random board the AI cannot play', () => {
    const wrapper = mountCard();

    draw(wrapper, BoardName.HELLAS);
    expect(lastEmitted(wrapper, 'update:seed')).not.eq(0.1);
  });

  it('accepts a board the AI can play', () => {
    const wrapper = mountCard();

    draw(wrapper, BoardName.THARSIS);
    expect(lastEmitted(wrapper, 'update:drawnBoard')).eq(BoardName.THARSIS);
  });

  it('accepts the drawn board when the pool has no board the AI can play', () => {
    const wrapper = mountCard({boards: [BoardName.HELLAS, BoardName.ELYSIUM]});

    draw(wrapper, BoardName.HELLAS);
    expect(lastEmitted(wrapper, 'update:drawnBoard')).eq(BoardName.HELLAS);
  });
});
