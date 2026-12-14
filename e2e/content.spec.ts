import type { VttApi } from '../src/shared/ipc';
import { publishedContent } from '../src/shared/protocol';
import { expect, openTool, test } from './support/app';
import { stateOf } from './support/map';

/** Ferramenta de criação (notas 0231 e 0234): uma espécie copiada do SRD, editada, publicada e usada pelo jogador. */
test('GM creates a species from the SRD, edits it in the generated form and publishes it', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const section = gm.page.getByRole('region', { name: 'Espécies' });
  await section.getByLabel('Nome', { exact: true }).fill('Anão da montanha');
  await section.getByLabel('Começar de').selectOption({ label: 'Dwarf' });
  await section.getByRole('button', { name: 'Criar rascunho' }).click();
  await section.getByRole('button', { name: 'Editar: Anão da montanha' }).click();

  const sheet = gm.page.getByRole('dialog', { name: 'Anão da montanha', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar espécie' });
  const speed = editor.getByLabel('Deslocamento (ft)', { exact: true });
  await expect(speed).toHaveValue('30');

  // Um valor inválido mostra o erro junto do campo e impede salvar.
  await speed.fill('7');
  await expect(editor.getByText(/impedem? salvar/)).toBeVisible();
  await expect(speed).toHaveAttribute('aria-invalid', 'true');
  await expect(editor.getByRole('button', { name: 'Salvar' })).toBeDisabled();

  await speed.fill('40');
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({ revision: 2, definition: { speed: 40 } });
  expect(publishedContent((await stateOf(player)).content)).toEqual([]);

  await editor.getByRole('button', { name: 'Publicar' }).click();
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(r => r.definition.name)).toEqual(['Anão da montanha']);
  await sheet.getByRole('button', { name: 'Fechar ficha' }).click();

  // O jogador vê a espécie no compêndio e na criação de personagem.
  await openTool(player, 'Compêndio');
  const library = player.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  await expect(library.getByRole('button', { name: 'Abrir pacote: Origens publicadas' })).toContainText('1 entrada');
  const options = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.creationOptions());
  expect(options).toMatchObject({ ok: true, value: { species: expect.arrayContaining([expect.objectContaining({ name: 'Anão da montanha', speed: 40 })]) } });
});

test('GM copies an SRD background, changes an ability option and the player can pick it', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const section = gm.page.getByRole('region', { name: 'Antecedentes' });
  await section.getByLabel('Nome', { exact: true }).fill('Escriba');
  await section.getByLabel('Começar de').selectOption({ label: 'Acolyte' });
  await section.getByRole('button', { name: 'Criar rascunho' }).click();
  await section.getByRole('button', { name: 'Editar: Escriba' }).click();

  const sheet = gm.page.getByRole('dialog', { name: 'Escriba', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar antecedente' });
  const third = editor.getByRole('group', { name: 'Atributos do antecedente' }).getByLabel('3º');
  await expect(third).toHaveValue('5');
  // Repetir um atributo é recusado pelo schema do motor.
  await third.selectOption({ label: 'Inteligência' });
  await expect(editor.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  await third.selectOption({ label: 'Destreza' });
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({ revision: 2, definition: { abilityOptions: ['int', 'wis', 'dex'] } });
  await editor.getByRole('button', { name: 'Publicar' }).click();
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(r => r.definition.name)).toEqual(['Escriba']);

  const options = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.creationOptions());
  expect(options).toMatchObject({ ok: true, value: { backgrounds: expect.arrayContaining([expect.objectContaining({ name: 'Escriba', abilityOptions: ['int', 'wis', 'dex'] })]) } });
});
