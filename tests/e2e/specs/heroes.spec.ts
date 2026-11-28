// Heroes on the scene (plan M4-15, SPEC §3.5, §12.4): with `state=culture` (every hero come) the Кобзар plays by the
// tavern by day and by the Sich fire at night, the Характерник sits in the Sich; the scene keeps its budgets (draw
// calls, ≤ 16 Cossacks — heroes are not counted as Cossacks). @screens: suburb and Sich at 13:00 and 23:00 on every
// phone → reports/screens/<date>/baseline-m4-heroes-<zone>-<hhmm>-<project>.png (Linux baselines).
import { expect, test } from '../helpers/test.ts';
import { AGENT_BUDGET } from '../../../src/content/agents.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { MAX_DRAW_CALLS } from '../helpers/budgets.ts';
import { gotoReady, readStats, readWebGl } from '../helpers/world.ts';

const url = (zone: string, time: string) => `/?time=${time}&freeze&seed=1&zone=${zone}&state=culture`;

test.describe('M4-15 heroes on the scene', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');
  test('both heroes are on the scene by day and at night, within the budgets', async ({ page }) => {
    for (const time of ['13:00', '23:00']) {
      await gotoReady(page, url('sich', time));
      expect((await readWebGl(page)).kind).not.toBeNull();
      const { agents, drawCalls } = await readStats(page);
      expect(agents.hero, time).toBe(AGENT_BUDGET.hero);
      expect(agents.cossack, time).toBeLessThanOrEqual(AGENT_BUDGET.cossack);
      expect(drawCalls, time).toBeLessThanOrEqual(MAX_DRAW_CALLS);
    }
  });
});

test.describe('M4-15 heroes @screens', () => {
  for (const zone of ['suburb', 'sich'] as const)
    for (const hhmm of ['1300', '2300'] as const)
      test(`heroes ${zone} ${hhmm}: the Кобзар and the Характерник in place`, async ({ page }) => {
        await gotoReady(page, url(zone, `${hhmm.slice(0, 2)}:${hhmm.slice(2)}`));
        const { drawCalls } = await readStats(page);
        expect(drawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
        await expectBaseline(page, `m4-heroes-${zone}-${hhmm}`);
      });
});
