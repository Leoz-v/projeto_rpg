import { expect, freePort, hostCampaign, test } from './support/app';
import { stateOf } from './support/map';

test('a GM renames a group through the Tidy sheet and the Host saves it', async ({ open }) => {
  const gm = await open('Mestre');
  await hostCampaign(gm, 'Ficha Quadrone', await freePort());

  const groups = gm.page.getByRole('region', { name: 'Grupos', exact: true });
  await groups.getByRole('button', { name: /Grupos/ }).click();
  await groups.getByRole('textbox', { name: 'Nome do grupo' }).fill('Expedição');
  await groups.getByRole('button', { name: 'Criar', exact: true }).click();
  await groups.getByRole('button', { name: 'Expedição (0)', exact: true }).click();

  const sheet = gm.page.getByRole('dialog', { name: 'Expedição', exact: true });
  await sheet.getByTitle('Alternar para Modo Edição').click();
  const name = sheet.getByRole('textbox', { name: 'Nome do grupo', exact: true });
  await name.fill('Expedição da Mina');
  await name.press('Enter');

  await expect(gm.page.getByRole('dialog', { name: 'Expedição da Mina', exact: true })).toBeVisible();
  await expect(groups.getByRole('button', { name: 'Expedição da Mina (0)', exact: true })).toBeVisible();
  const group = Object.values((await stateOf(gm)).groups ?? {}).find(entry => entry.name === 'Expedição da Mina');
  expect(group?.revision).toBe(2);
});
