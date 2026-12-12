import { expect, openTool, test } from './support/app';

test('the player browses the SRD by name, source and category without editing tools', async ({ table: { player } }) => {
  await openTool(player, 'Compêndio');
  const library = player.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  const results = library.getByRole('list', { name: 'Entradas do compêndio' });
  const search = library.getByLabel('Buscar no compêndio');
  await expect(library.getByText(/Página 1 de /)).toBeVisible();
  await library.getByRole('button', { name: 'Próxima página' }).click();
  await expect(library.getByText(/Página 2 de /)).toBeVisible();
  await search.fill('fireball');
  await library.getByLabel('Categoria').selectOption('spells');
  await library.getByLabel('Fonte').selectOption('srd');
  const fireball = results.getByRole('listitem').filter({ has: player.page.getByText('Fireball', { exact: true }) });
  await fireball.getByText('Fireball', { exact: true }).click();
  await expect(fireball.getByText('3º círculo', { exact: true })).toBeVisible();
  await expect(fireball.getByText('SRD', { exact: true })).toBeVisible();
  await library.getByLabel('Categoria').selectOption('creatures');
  await expect(library.getByText('Nenhuma entrada encontrada.')).toBeVisible();
  await search.fill('goblin warrior');
  const goblin = results.getByRole('listitem').filter({ has: player.page.getByText('Goblin Warrior', { exact: true }) });
  await goblin.getByText('Goblin Warrior', { exact: true }).click();
  await expect(goblin.getByText('CA 15', { exact: true })).toBeVisible();
  await expect(player.page.getByRole('button', { name: 'Homebrew', exact: true })).toHaveCount(0);
});
