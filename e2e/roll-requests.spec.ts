import { readFileSync } from 'node:fs';
import { CharacterSchema } from 'rules-engine/schemas';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { chat, expect, joinTable, openTool, type Person, test } from './support/app';
import { stateOf } from './support/map';

async function prepareSheet(player: Person, name: string) {
  const send = async (intent: Intent) => {
    const result = await player.page.evaluate(i => (window as unknown as { vtt: VttApi }).vtt.sendIntent(i), intent);
    expect(result, intent.kind).toMatchObject({ ok: true, value: { status: 'applied' } });
  };
  await send({ kind: 'character.create', data: { name } });
  // O Host confirma a intenção antes de enviar a atualização da mesa.
  let characterId = '';
  await expect.poll(async () => {
    const character = Object.values((await stateOf(player)).characters).find(c => c.name === name);
    characterId = character?.id ?? '';
    return characterId;
  }, { message: 'Aguardando a ficha de ' + name }).not.toBe('');
  const fixture = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as { character: unknown };
  const { baseScores, steps } = CharacterSchema.parse(fixture.character);
  await send({ kind: 'character.update', data: { characterId, baseScores, steps } });
}

test('GM requests rolls in Sessão, sees each response and cancels only unanswered prompts', async ({ table: { gm, player, port }, open }) => {
  const bruno = await open('Bruno');
  await joinTable(bruno, port);
  await prepareSheet(player, 'Lia');
  await prepareSheet(bruno, 'Thorin');
  await openTool(gm, 'Sessão');
  await openTool(player, 'Sessão');
  const panel = gm.page.getByRole('region', { name: 'Pedir rolagem' });
  const prompt = (person: Person) => person.page.getByRole('region', { name: 'Pedido de rolagem' });
  await expect(player.page.getByRole('region', { name: 'Pedir rolagem' })).toHaveCount(0);
  await panel.getByLabel('Ana · Lia').check();
  await panel.getByLabel('Bruno · Thorin').check();
  await panel.getByRole('combobox', { name: 'Rolagem' }).selectOption({ label: 'Atletismo' });
  await panel.getByLabel('Secreta para o mestre').check();
  await panel.getByText('Enviar pedido').click();
  await expect(panel.getByRole('status')).toContainText('Ana · Lia · Pendente');
  await expect(prompt(player)).toContainText('Lia · Atletismo · Secreta');
  await expect(prompt(bruno)).toContainText('Thorin · Atletismo · Secreta');
  await bruno.page.getByRole('button', { name: 'Sair da mesa' }).click();
  await expect(panel.getByRole('status')).toContainText('Bruno · Thorin · Pendente (desconectado)');
  await joinTable(bruno, port);
  await expect(prompt(bruno)).toContainText('Thorin · Atletismo · Secreta');
  await expect(chat(gm).locator('.entry.roll')).toHaveCount(0);
  await prompt(player).getByRole('button', { name: 'Rolar' }).click();
  await expect(prompt(player)).toHaveCount(0);
  await expect(panel.getByRole('status')).toContainText('Ana · Lia · Rolou');
  await expect(panel.getByRole('status')).toContainText('Bruno · Thorin · Pendente');
  for (const person of [gm, player]) {
    await expect(chat(person).locator('.entry.roll.secret')).toContainText('Atletismo · Lia');
  }
  await expect(chat(bruno)).toContainText('Fez uma rolagem secreta');
  await expect(chat(bruno)).not.toContainText('Atletismo');
  await panel.getByText('Cancelar pedido').click();
  await expect(prompt(bruno)).toHaveCount(0);
  await expect(panel.getByRole('status')).toContainText('Ana · Lia · Rolou');
  await expect(panel.getByRole('status')).toContainText('Bruno · Thorin · Cancelado');

  await panel.getByLabel('Bruno · Thorin').uncheck();
  await panel.getByLabel('Secreta para o mestre').uncheck();
  for (const target of ['Salvaguarda de Destreza', 'Teste de Força']) {
    await panel.getByRole('combobox', { name: 'Rolagem' }).selectOption({ label: target });
    await panel.getByText('Enviar pedido').click();
    await expect(prompt(player)).toContainText(target);
    await expect(prompt(bruno)).toHaveCount(0);
    await prompt(player).getByRole('button', { name: 'Rolar' }).click();
    await expect(panel.getByRole('status')).toContainText('Ana · Lia · Rolou');
    await expect(chat(bruno).locator('.entry.roll').last()).toContainText(target);
  }
  await expect(chat(gm).locator('.entry.roll')).toHaveCount(3);
});
