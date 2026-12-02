import {shallowMount, flushPromises} from '@vue/test-utils';
import {expect} from 'chai';
import {globalConfig} from '../getLocalVue';
import CreateGameBoardPreview from '@/client/components/create/CreateGameBoardPreview.vue';
import {BoardName} from '@/common/boards/BoardName';
import {NewGameConfig} from '@/common/game/NewGameConfig';

describe('CreateGameBoardPreview', () => {
  const originalFetch = window.fetch;
  afterEach(() => {
    window.fetch = originalFetch;
  });

  it('shows the board the server builds and reports the drawn board', async () => {
    let body = '';
    window.fetch = (async (_url: string, init: {body: string}) => {
      body = String(init.body);
      return new Response(JSON.stringify({boardName: BoardName.HELLAS, spaces: []}));
    }) as typeof fetch;
    const config = {boards: [BoardName.THARSIS, BoardName.HELLAS], boardSeed: 0.4, expansions: {}} as unknown as NewGameConfig;
    const wrapper = shallowMount(CreateGameBoardPreview, {
      ...globalConfig,
      props: {config, isRandom: true},
    });
    await flushPromises();
    expect(JSON.parse(body).boardSeed).eq(0.4);
    expect(wrapper.emitted('drawn')).deep.eq([[BoardName.HELLAS]]);
    expect(wrapper.findComponent({name: 'ScaledBoard'}).props('boardName')).eq(BoardName.HELLAS);
  });

  it('shows a loading state as soon as the reroll button is clicked', async () => {
    window.fetch = (async () => {
      return new Response(JSON.stringify({boardName: BoardName.HELLAS, spaces: []}));
    }) as typeof fetch;
    const config = {boards: [BoardName.THARSIS, BoardName.HELLAS], boardSeed: 0.4, expansions: {}} as unknown as NewGameConfig;
    const wrapper = shallowMount(CreateGameBoardPreview, {
      ...globalConfig,
      props: {config, isRandom: true},
    });
    await flushPromises();

    const button = wrapper.find('.create-game-board-preview-reroll');
    await button.trigger('click');
    expect(wrapper.emitted('reroll')).has.length(1);
    expect(button.classes()).includes('create-game-board-preview-reroll--loading');
    expect(wrapper.find('.create-game-board-preview').attributes('aria-busy')).eq('true');
  });

  it('does not render a board the AI cannot play', async () => {
    window.fetch = (async () => {
      return new Response(JSON.stringify({boardName: BoardName.HELLAS, spaces: []}));
    }) as typeof fetch;
    const config = {boards: [BoardName.THARSIS, BoardName.HELLAS], boardSeed: 0.4, expansions: {}} as unknown as NewGameConfig;
    const wrapper = shallowMount(CreateGameBoardPreview, {
      ...globalConfig,
      props: {config, isRandom: true, allowedBoards: [BoardName.THARSIS]},
    });
    await flushPromises();
    expect(wrapper.findComponent({name: 'ScaledBoard'}).exists()).is.false;
    expect(wrapper.emitted('drawn')).deep.eq([[BoardName.HELLAS]]);
    expect(wrapper.emitted('goals')).is.undefined;
  });
});
