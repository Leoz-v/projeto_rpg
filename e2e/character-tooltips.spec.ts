import { readFileSync } from 'node:fs';
import { CharacterSchema } from 'rules-engine/schemas';
import type { Locator } from '@playwright/test';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { expect, freePort, hostCampaign, test, type Person } from './support/app';
import { stateOf } from './support/map';

async function openCharacterSheet(gm: Person) {
  const { page } = gm;
  await page.setViewportSize({ width: 1160, height: 780 });
  await hostCampaign(gm, 'Dicas da ficha', await freePort());

  const send = async (intent: Intent) => {
    const result = await page.evaluate(request => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
    expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  };
  await send({ kind: 'character.create', data: { name: 'Thorin' } });
  const character = Object.values((await stateOf(gm)).characters).find(entry => entry.name === 'Thorin');
  if (!character) throw new Error('Personagem não encontrado');
  const fixture = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as { character: unknown };
  const { baseScores, steps } = CharacterSchema.parse(fixture.character);
  await send({ kind: 'character.update', data: { characterId: character.id, baseScores, steps } });
  await send({ kind: 'inventory.add', data: { characterId: character.id, itemId: 'rope' } });
  await page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin', exact: true }).click();

  const sheet = page.getByRole('dialog', { name: 'Thorin', exact: true });
  return { page, sheet };
}

test('skill action menus follow the button until clipped and toggle independently of right-click', async ({ open }) => {
  const { page, sheet } = await openCharacterSheet(await open('Mestre'));
  await sheet.getByRole('tab', { name: 'Perícias e Traços', exact: true }).click();
  const panel = sheet.getByRole('tabpanel', { name: 'Perícias e Traços', exact: true });
  const list = panel.locator('[data-tidy-sheet-part="skills-list"]');
  await list.evaluate(node => Object.assign(node.style, { maxHeight: '120px', overflowY: 'auto' }));
  const trigger = panel.getByRole('button', { name: 'Opções de Acrobacia', exact: true });
  const menu = page.locator('.floating-context-menu[role="menu"]');
  const expectAttached = async () => {
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(menu).toHaveCSS('opacity', '1');
    await expect.poll(() => trigger.evaluate(button => {
      const popup = document.getElementById(button.getAttribute('aria-controls') ?? '');
      if (!popup) return Infinity;
      const anchor = button.getBoundingClientRect();
      const box = popup.getBoundingClientRect();
      return Math.min(Math.abs(box.top - anchor.bottom - 8), Math.abs(anchor.top - box.bottom - 8));
    })).toBeLessThan(1);
  };

  await trigger.click();
  await expectAttached();
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await trigger.click();
  await expect(menu).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.press('Enter');
  await expectAttached();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(menu).toHaveCount(0);

  // A layout scroll followed by right-click may defer its notification until
  // after the menu opens. Replay that notification without additional motion.
  await trigger.evaluate(button => {
    const scroll = button.closest('[data-tidy-sheet-part="skills-list"]');
    if (!scroll) throw new Error('Skills list missing');
    scroll.scrollBy(0, 6);
    const rect = button.getBoundingClientRect();
    button.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, clientX: rect.left + 2, clientY: rect.top + 2,
    }));
  });
  await expect(menu).toHaveCSS('opacity', '1');
  await list.evaluate(node => node.dispatchEvent(new Event('scroll')));
  await expect(menu).toHaveCount(1);
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click({ button: 'right' });
  await expect(menu).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await list.evaluate(node => { node.scrollBy(0, 6); });
  await expect(menu).toHaveCount(0);

  await trigger.click();
  await expectAttached();
  const top = await trigger.evaluate(node => node.getBoundingClientRect().top);
  await list.evaluate(node => { node.scrollBy(0, 6); });
  await expect.poll(() => trigger.evaluate(node => node.getBoundingClientRect().top)).toBeLessThan(top - 4);
  await expectAttached();
  await list.evaluate(node => { node.scrollTop = node.scrollHeight; });
  await expect(menu).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('the character tooltip fits its content on hover and focus, without putting descriptions in skill rows', async ({ open }) => {
  const { page, sheet } = await openCharacterSheet(await open('Mestre'));
  const tip = page.locator('.tidy-tooltip[role="tooltip"]');
  const metrics = (element: Locator) => element.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const { innerWidth, innerHeight } = window;
    return { width: rect.width, height: rect.height, left: rect.left, top: rect.top,
      right: rect.right, bottom: rect.bottom, innerWidth, innerHeight };
  });
  const expectCompact = async (maxHeight: number) => {
    await expect(tip).toHaveCount(1);
    await expect(tip).toBeVisible();
    await expect.poll(async () => {
      const box = await metrics(tip);
      return box.height > 0 && box.height < maxHeight && box.width > 0 &&
        box.left >= 0 && box.top >= 0 && box.right <= box.innerWidth && box.bottom <= box.innerHeight;
    }).toBe(true);
  };

  const editMode = sheet.getByRole('button', { name: 'Alternar para Modo Edição', exact: true });
  await editMode.hover();
  await expect(tip).toHaveText('Modo Jogo — desbloquear edição');
  await expectCompact(64);
  await page.mouse.move(1, 1);
  await expect(tip).toHaveCount(0);

  const theme = sheet.getByRole('button', { name: 'Mudar para tema claro', exact: true });
  await theme.focus();
  await expect(tip).toHaveText('Mudar para tema claro');
  await expectCompact(64);
  const expectAnchored = async () => {
    await expect.poll(async () => {
      const anchor = await metrics(theme);
      const box = await metrics(tip);
      return Math.min(Math.abs(anchor.top - box.bottom - 8), Math.abs(box.top - anchor.bottom - 8));
    }).toBeLessThan(1);
  };
  await expectAnchored();
  await page.setViewportSize({ width: 1024, height: 700 });
  await expectAnchored();
  await expectCompact(64);
  await page.setViewportSize({ width: 1160, height: 780 });
  await expectAnchored();
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await expect(sheet).toBeVisible();

  await sheet.getByRole('tab', { name: 'Inventário', exact: true }).click();
  const capacity = sheet.getByRole('meter', { name: 'Carga transportada', exact: true });
  await capacity.hover();
  await expect(tip.getByRole('heading', { name: /^Distribuição de Peso/ })).toBeVisible();
  await expect(tip).toContainText('Itens');
  await expectCompact(200);
  const compactSkill = async (panel: Locator) => {
    const skill = panel.getByRole('button', { name: 'Rolar Acrobacia', exact: true });
    await expect(skill).toHaveAccessibleDescription(/Atributo: Destreza/);
    const row = panel.locator('[data-tidy-sheet-part="skill-container"][data-key="acrobatics"]');
    const description = row.locator('span[hidden][id$="-description"]');
    await expect(description).toHaveCount(1);
    await expect(description).toBeHidden({ timeout: 2000 });
    await expect.poll(async () => (await metrics(row)).height).toBeLessThan(64);
    expect(await row.innerText()).not.toContain('Atributo:');
    return skill;
  };

  await sheet.getByRole('tab', { name: 'Perícias e Traços', exact: true }).click();
  const sidebarPanel = sheet.getByRole('tabpanel', { name: 'Perícias e Traços', exact: true });
  const sidebarSkill = await compactSkill(sidebarPanel);
  // Keep the first row visible while scrolling a nested list, even on tall displays.
  const list = sidebarPanel.locator('[data-tidy-sheet-part="skills-list"]');
  await list.evaluate(node => Object.assign(node.style, { maxHeight: '120px', overflowY: 'auto' }));
  await sidebarSkill.hover();
  await expect(tip.getByRole('heading', { name: 'Acrobacia', exact: true })).toBeVisible();
  await expect(tip).toContainText('Atributo: Destreza');
  await expectCompact(220);

  await sidebarSkill.focus();
  await page.mouse.move(1, 1);
  const expectCentered = async () => {
    await expect.poll(async () => {
      const anchor = await metrics(sidebarSkill);
      const box = await metrics(tip);
      return Math.abs((anchor.top + anchor.bottom - box.top - box.bottom) / 2);
    }).toBeLessThan(1);
  };
  await expectCentered();
  const before = await metrics(sidebarSkill);
  await list.evaluate(node => { node.scrollBy(0, 6); });
  await expect.poll(async () => (await metrics(sidebarSkill)).top).toBeLessThan(before.top - 4);
  await expectCentered();

  await sheet.getByRole('tab', { name: 'Atributos', exact: true }).click();
  await compactSkill(sheet.locator('.tidy-tab[data-tab="attributes"]'));
  await expect(tip.getByRole('heading', { name: 'Acrobacia', exact: true })).toHaveCount(0);
});
