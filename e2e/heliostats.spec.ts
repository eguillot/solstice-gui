import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { change, countDraws, settled, viewOf } from './view';

// ADR 0010: heliostats on, in standby or disabled, one by one or all at once.

const open = async (page: Page, text: string, name = 'field.yaml') => {
  await page.goto('/');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name, mimeType: 'text/yaml', buffer: Buffer.from(text) });
  await page.locator('.sg-tree__label').first().waitFor();
};
const FIXTURE = readFileSync('tests/fixtures/heliostats.yaml', 'utf8');
const form = (page: Page, name = 'Heliostat') => page.getByRole('form', { name, exact: true });
const line = (page: Page, name: string) =>
  page.locator('.sg-tree__label', { hasText: new RegExp(`^\\W*${name}`) }).first();

test('one heliostat disabled, duplicated, turned on and deleted', async ({ page }) => {
  await open(page, FIXTURE);
  await line(page, 'line_2').click();
  const panel = form(page);
  await expect(panel).toContainText('Now on');
  await panel.getByLabel('Disabled').check();
  await panel.getByLabel('Rest direction').selectOption('south');
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).toContainText('Now disabled, south');
  const selected = page.locator('.sg-tree__label--selected');
  await expect(selected).toContainText('line_2');
  await expect(page.getByLabel('Heliostat states legend')).toHaveText(/disabled/);

  await page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(selected).toContainText('line_4');
  await expect(panel).toContainText('Now disabled, south');
  await panel.getByLabel('On', { exact: true }).check();
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).toContainText('Now on');

  await line(page, 'line_2').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(line(page, 'line_2')).toHaveCount(0);
  await expect(page.getByLabel('Heliostat states legend')).toHaveCount(0);
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('the whole field at once, in one step, with a color for each state', async ({ page }) => {
  const draws = await countDraws(page);
  await open(page, FIXTURE);
  await settled(page, draws);
  const before = await viewOf(page);
  const panel = form(page, 'Heliostats');
  await expect(panel).toContainText('8 on');
  await panel.getByLabel('Standby', { exact: true }).check();
  const apply = panel.getByRole('button', { name: 'Apply to all 8' });
  await expect(apply).toBeDisabled();
  await panel.getByLabel('Standby aim').selectOption('point');
  for (const [axis, value] of [
    ['x', '50'],
    ['y', '0'],
    ['z', '95'],
  ])
    await panel.getByLabel(`Standby point ${axis}`).fill(value ?? '');
  await apply.click();
  await expect(panel).toContainText('8 standby');
  await settled(page, draws);
  expect(change(before, await viewOf(page))).toBeGreaterThan(5);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(panel).toContainText('8 on');
});

test('a heliostat edited while off is not turned on without asking', async ({ page }) => {
  await open(page, FIXTURE);
  await line(page, 'line_1').click();
  const panel = form(page);
  await panel.getByLabel('Disabled').check();
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).toContainText('Now disabled, up');
  await page.getByRole('textbox', { name: 'translation x' }).fill('11');
  await panel.getByLabel('On', { exact: true }).check();
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('the change would be lost');
  await panel.getByRole('button', { name: 'Change it anyway' }).click();
  await expect(panel).toContainText('Now on');
});
