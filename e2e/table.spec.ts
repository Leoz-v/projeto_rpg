import { createServer } from 'node:net';
import type { VttApi } from '../src/shared/ipc';
import { chat, confirm, expect, freePort, hostCampaign, joinTable, lobbyForm, openTool, requestJoin, say, test } from './support/app';

test('host a campaign, join it and talk', async ({ table: { gm, player } }) => {
  for (const person of [gm, player]) {
    await openTool(person, 'Sessão');
    const list = person.page.getByRole('region', { name: 'Jogadores' }).getByRole('listitem');
    await expect(list).toHaveCount(2);
    await expect(list.nth(0)).toContainText('Mestre');
    await expect(list.nth(1)).toContainText('Ana');
  }
  await say(player, 'Olá, mesa!');
  await say(gm, 'Vamos começar.');
  for (const person of [gm, player]) {
    await expect(chat(person).getByText('Olá, mesa!')).toBeVisible();
    await expect(chat(person).getByText('Vamos começar.')).toBeVisible();
  }
});

test('two simultaneous host requests create only one campaign', async ({ open }) => {
  const gm = await open('Mestre');
  const port = await freePort();
  const results = await gm.page.evaluate((listenPort) => {
    const vtt = (window as unknown as { vtt: VttApi }).vtt;
    const host = (name: string) => vtt.hostTable({ campaign: { kind: 'new', name }, displayName: 'Mestre', port: listenPort });
    return Promise.all([host('Campanha única'), host('Campanha concorrente')]);
  }, port);
  const winners = results.filter((result) => result.ok);
  expect(winners).toHaveLength(1);
  const winner = winners[0];
  if (!winner?.ok) throw new Error('Nenhuma mesa abriu');
  const name = winner.value.state.campaign.name;
  const campaigns = await gm.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.listCampaigns());
  expect(campaigns).toMatchObject({ ok: true, value: [{ name }] });
  const player = await open('Ana');
  await joinTable(player, port);
  await expect(player.page.getByRole('heading', { level: 1, name })).toBeVisible();
});

test('public rolls share the same result and secret rolls hide the GM result', async ({ table: { gm, player } }) => {
  await say(player, '/r 2d6+3 Dano');
  const totals: string[] = [];
  for (const person of [gm, player]) {
    const roll = chat(person).locator('.entry.roll');
    await expect(roll).toHaveCount(1);
    await expect(roll).toContainText('Dano');
    totals.push(await roll.locator('.total').innerText());
  }
  expect(totals[0]).toBe(totals[1]);
  expect(totals[0]).toMatch(/^=\s*\d+$/);
  const total = Number(totals[0]?.replace('=', ''));
  expect(total).toBeGreaterThanOrEqual(5);
  expect(total).toBeLessThanOrEqual(15);

  await say(gm, '/gr 1d20 Emboscada');
  await expect(chat(gm).locator('.entry.roll.secret')).toContainText('Emboscada');
  await expect(chat(player).getByText('Fez uma rolagem secreta para o mestre.')).toBeVisible();
  await expect(chat(player)).not.toContainText('Emboscada');
  await expect(chat(player).locator('.entry.roll')).toHaveCount(1);
});

test('the player leaves and comes back with the chat', async ({ table: { gm, player, port } }) => {
  await say(player, 'Guardem isto.');
  await player.page.getByRole('button', { name: 'Sair da mesa' }).click();
  await expect(gm.page.getByText('(desconectado)')).toBeAttached();
  await joinTable(player, port);
  await expect(chat(player).getByText('Guardem isto.')).toBeVisible();
  await expect(gm.page.getByText('(desconectado)')).toHaveCount(0);
});

test('hosting retries an occupied port and returns the actual port', async ({ open }) => {
  const gm = await open('Mestre');
  const server = createServer();
  const occupiedPort = await new Promise<number>((done, fail) => {
    server.once('error', fail);
    server.listen(0, () => {
      const address = server.address();
      if (address !== null && typeof address === 'object') done(address.port);
      else fail(new Error('Sem porta ocupada para o teste'));
    });
  });
  try {
    const port = await hostCampaign(gm, 'Porta alternativa', occupiedPort);
    expect(port).not.toBe(occupiedPort);
    const player = await open('Ana');
    await joinTable(player, port);
    await expect(player.page.getByRole('heading', { level: 1, name: 'Porta alternativa' })).toBeVisible();
  } finally {
    await new Promise<void>((done, fail) => {
      server.close((error) => {
        if (error) fail(error);
        else done();
      });
    });
  }
});

test('the GM chooses the maximum number of players and the app remembers it', async ({ open }) => {
  const gm = await open('Mestre');
  const limit = lobbyForm(gm, 'Hospedar mesa').getByLabel('Máximo de jogadores');
  await expect(limit).toHaveValue('8');
  await limit.fill('12');
  await expect(gm.page.getByText('Os mapas podem demorar a chegar a todos.')).toBeVisible();
  await limit.fill('1');
  await expect(gm.page.getByText('Os mapas podem demorar a chegar a todos.')).toHaveCount(0);
  const port = await hostCampaign(gm, 'Mesa pequena');
  await joinTable(await open('Ana'), port);
  const late = await open('Bruno');
  await requestJoin(late, port);
  await expect(late.page.getByRole('alert')).toHaveText('A mesa está cheia');
  await gm.page.getByRole('button', { name: 'Encerrar mesa' }).click();
  await confirm(gm, 'Encerrar mesa');
  await expect(limit).toHaveValue('1');
});

test('the GM cannot join the table as a player', async ({ open }) => {
  const gm = await open('Mestre');
  const port = await hostCampaign(gm, 'Mina Perdida');
  // O mesmo perfil (o mesmo id de jogador) numa segunda janela.
  const again = await open('Mestre');
  await requestJoin(again, port);
  await expect(again.page.getByRole('alert')).toContainText('já está conectado');
});

test('the campaign survives closing the app', async ({ table: { gm, player }, open }) => {
  await say(player, 'Guardem isto.');
  await expect(chat(gm).getByText('Guardem isto.')).toBeVisible();
  await gm.app.close();
  await expect(player.page.getByRole('button', { name: 'Jogador' })).toBeVisible({ timeout: 30_000 });

  const back = await open('Mestre');
  await lobbyForm(back, 'Hospedar mesa').getByRole('button', { name: 'Hospedar' }).click();
  await expect(chat(back).getByText('Guardem isto.')).toBeVisible();
});
