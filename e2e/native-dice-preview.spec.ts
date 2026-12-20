import { expect, openTool, test } from './support/app';
import type { VttApi } from '../src/shared/ipc';

test('native renderer shows a labeled local dice preview without creating a Host roll', async ({ hostedTable: { gm } }, info) => {
  await openTool(gm, 'Sessão');
  await gm.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  const dialog = gm.page.getByRole('dialog', { name: 'Dados 3D' });
  await dialog.getByRole('button', { name: 'Aparência', exact: true }).click();
  const canvas = dialog.getByTestId('native-dice-preview');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  await expect(canvas).toHaveAttribute('data-kind', 'd20');
  await expect(canvas).toHaveAttribute('data-value', '20');
  await canvas.screenshot({ path: info.outputPath('d20.png') });
  await dialog.getByLabel('Tipo de dado').selectOption('d4');
  await expect(canvas).toHaveAttribute('data-kind', 'd4');
  await dialog.getByLabel('Acabamento da prévia').selectOption('jade');
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  await canvas.screenshot({ path: info.outputPath('d4-jade.png') });
  await dialog.getByLabel('Tipo de dado').selectOption('d100');
  await expect(canvas).toHaveAttribute('data-value', '90');
  await canvas.screenshot({ path: info.outputPath('d100-jade.png') });
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(canvas).toHaveCount(0);
  const count = await gm.page.evaluate(async () => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.getTable();
    if (!result.ok || !result.value) throw new Error('Table not available');
    return result.value.state.chat.length;
  });
  expect(count).toBe(0);
});
