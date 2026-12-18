import type { VttApi } from '../src/shared/ipc';
import type { SessionState } from '../src/shared/protocol';
import { chat, expect, lobbyForm, openTool, test } from './support/app';
import { createMap, stateOf } from './support/map';

function balances(state: SessionState) {
  return Object.fromEntries(Object.values(state.characters).map(c => [c.name, [c.inventory.currency.sp, c.inventory.currency.gp]]));
}

test('the GM previews and splits saved encounter coins from the treasure tab', async ({ table: { gm, player }, open }) => {
  await createMap(gm, 'Caverna');
  await player.page.evaluate(async () => {
    const api = (window as unknown as { vtt: VttApi }).vtt;
    for (const name of ['Lia', 'Nim', 'Bia']) await api.sendIntent({ kind: 'character.create', data: { name } });
  });
  await openTool(gm, 'Encontros');
  const page = gm.page;
  await page.getByRole('button', { name: 'Ficha de encontro' }).click();
  await page.getByLabel('Novo encontro', { exact: true }).fill('Patrulha');
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await page.getByRole('combobox', { name: 'Encontro', exact: true }).selectOption({ label: 'Patrulha' });
  await page.getByRole('tab', { name: 'Tesouro' }).click();
  const split = page.getByRole('group', { name: 'Dividir moedas do saque' });
  await page.getByRole('spinbutton', { name: 'GP', exact: true }).fill('11');
  await page.getByRole('spinbutton', { name: 'SP', exact: true }).fill('4');
  await expect(split.getByRole('checkbox', { name: /Lia/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Salvar moedas' }).click();
  const submit = split.getByRole('button', { name: /Dividir moedas/ });
  await expect(submit).toBeDisabled();
  await split.getByRole('checkbox', { name: /Lia/ }).check();
  await expect(split).toContainText('Cada personagem recebe: 4 SP · 11 GP');
  await split.getByRole('checkbox', { name: /Nim/ }).check();
  await expect(split).toContainText('Cada personagem recebe: 2 SP · 5 GP');
  await expect(split).toContainText('Fica no saque: 1 GP');
  const before = Object.values((await stateOf(gm)).encounters ?? {})[0];
  expect(before?.inventory.currency.gp).toBe(11);
  await submit.click();
  await expect(submit).toBeDisabled();
  await expect(page.getByRole('spinbutton', { name: 'GP', exact: true })).toHaveValue('1');
  const after = Object.values((await stateOf(gm)).encounters ?? {})[0];
  expect(after?.revision).toBe((before?.revision ?? 0) + 1);
  expect(after?.inventory.currency).toMatchObject({ gp: 1, sp: 0 });
  const expected = { Lia: [2, 5], Nim: [2, 5], Bia: [0, 0] };
  await expect.poll(async () => balances(await stateOf(player))).toEqual(expected);
  expect((await stateOf(player)).encounters).toEqual({});

  await gm.app.close();
  const back = await open('Mestre');
  await lobbyForm(back, 'Hospedar mesa').getByRole('button', { name: 'Hospedar' }).click();
  await expect(chat(back)).toBeVisible();
  const restored = await stateOf(back);
  expect(Object.values(restored.encounters ?? {})[0]).toEqual(after);
  expect(balances(restored)).toEqual(expected);
});
