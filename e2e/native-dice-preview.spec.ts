import { expect, hostCampaign, openTool, test } from './support/app';
import type { VttApi } from '../src/shared/ipc';

test('native renderer shows a labeled local dice preview without creating a Host roll', async ({ hostedTable: { gm } }, info) => {
  await openTool(gm, 'Opções');
  await gm.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  const dialog = gm.page.getByRole('dialog', { name: 'Dados 3D' });
  await dialog.getByRole('button', { name: 'Aparência', exact: true }).click();
  const canvas = dialog.getByTestId('native-dice-preview');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  await expect(canvas).toHaveAttribute('data-kind', 'd20');
  await expect(canvas).toHaveAttribute('data-value', '20');
  if (process.env['E2E_SCREENSHOTS'] === '1') await canvas.screenshot({ path: info.outputPath('d20.png') });
  await dialog.getByLabel('Tipo de dado').selectOption('d4');
  await expect(canvas).toHaveAttribute('data-kind', 'd4');
  await dialog.getByLabel('Mostrar design local').uncheck();
  await dialog.getByLabel('Acabamento da prévia').selectOption('jade');
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  if (process.env['E2E_SCREENSHOTS'] === '1') await canvas.screenshot({ path: info.outputPath('d4-jade.png') });
  await dialog.getByLabel('Tipo de dado').selectOption('d100');
  await expect(canvas).toHaveAttribute('data-value', '90');
  if (process.env['E2E_SCREENSHOTS'] === '1') await canvas.screenshot({ path: info.outputPath('d100-jade.png') });
  await dialog.getByLabel('Tipo de dado').selectOption('d10ones');
  await expect(canvas).toHaveAttribute('data-kind', 'd10ones');
  await expect(canvas).toHaveAttribute('data-value', '0');
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  if (process.env['E2E_SCREENSHOTS'] === '1') await canvas.screenshot({ path: info.outputPath('d100-ones.png') });
  await dialog.getByLabel('Tipo de dado').selectOption('d3');
  await expect(canvas).toHaveAttribute('data-kind', 'd3');
  await expect(canvas).toHaveAttribute('data-value', '3');
  await expect(canvas).toHaveAttribute('data-ready', 'true');
  if (process.env['E2E_SCREENSHOTS'] === '1') await canvas.screenshot({ path: info.outputPath('d3.png') });
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(canvas).toHaveCount(0);
  const count = await gm.page.evaluate(async () => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.getTable();
    if (!result.ok || !result.value) throw new Error('Table not available');
    return result.value.state.chat.length;
  });
  expect(count).toBe(0);
});


test('dice tray and preview initialize 3D textures on a reused WebGL context', async ({ open }) => {
  const gm = await open('Mestre');
  await gm.page.evaluate(() => {
    const canvases = new WeakMap<WebGL2RenderingContext, 'tray' | 'preview'>();
    const uploads = { tray: 0, preview: 0, invalid: 0 };
    Object.assign(window, { diceUploadProbe: () => uploads });
    const getContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext')?.value as
      ((this: HTMLCanvasElement, id: string, options?: WebGLContextAttributes) => RenderingContext | null) | undefined;
    const upload = Object.getOwnPropertyDescriptor(WebGL2RenderingContext.prototype, 'texImage3D')?.value as
      WebGL2RenderingContext['texImage3D'] | undefined;
    if (!getContext || !upload) throw new Error('WebGL methods unavailable');
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, writable: true,
      value: function (this: HTMLCanvasElement, id: string, options?: WebGLContextAttributes) {
        const context = getContext.call(this, id, options);
        const kind = this.matches('[data-testid="native-dice-preview"]') ? 'preview'
          : this.closest('[data-testid="dice-3d-stage"]') ? 'tray' : undefined;
        if (context instanceof WebGL2RenderingContext && kind && !canvases.has(context)) {
          canvases.set(context, kind);
          // Emulate flags left on the same canvas by its previous renderer.
          context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, true);
          context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        }
        return context;
      },
    });
    Object.defineProperty(WebGL2RenderingContext.prototype, 'texImage3D', { configurable: true, writable: true,
      value: function (this: WebGL2RenderingContext, ...args: unknown[]) {
        const kind = canvases.get(this);
        if (kind) {
          uploads[kind]++;
          if (this.getParameter(this.UNPACK_FLIP_Y_WEBGL) === true ||
              this.getParameter(this.UNPACK_PREMULTIPLY_ALPHA_WEBGL) === true) uploads.invalid++;
        }
        Reflect.apply(upload, this, args);
      },
    });
  });
  await hostCampaign(gm, 'Texturas 3D');
  await expect(gm.page.getByTestId('dice-3d-stage')).toHaveAttribute('data-ready', 'true');
  await openTool(gm, 'Opções');
  await gm.page.getByRole('button', { name: 'Dados 3D', exact: true }).click();
  await expect(gm.page.getByTestId('native-dice-preview')).toHaveAttribute('data-ready', 'true');
  const probe = await gm.page.evaluate(() => (window as unknown as {
    diceUploadProbe: () => { tray: number; preview: number; invalid: number }
  }).diceUploadProbe());
  expect(probe.tray).toBeGreaterThan(0);
  expect(probe.preview).toBeGreaterThan(0);
  expect(probe.invalid).toBe(0);
});
