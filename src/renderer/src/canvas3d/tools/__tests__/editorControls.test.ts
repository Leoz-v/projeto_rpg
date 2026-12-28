// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { EditorUI } from '../../ui/editorUI';
import { createHarness } from './editorHarness';

function mountEditor() {
  const root = document.createElement('div');
  document.body.append(root);
  const { controller } = createHarness();
  const ui = new EditorUI(root, controller);
  function control(selector: string) {
    const element = root.querySelector<HTMLElement>(selector);
    if (!element) throw new Error('Controle ausente: ' + selector);
    return element;
  }
  return {
    control,
    controller,
    close: () => {
      ui.destroy();
      controller.destroy();
      root.remove();
    },
  };
}

it('mostra os tamanhos de mapa e os materiais da camada escolhida', ({ onTestFinished }) => {
  const { control, close } = mountEditor();
  onTestFinished(close);
  control('[data-action="new-map"]').click();
  expect(control('[data-preset-w="16"][data-preset-l="16"] strong').textContent).toBe('Escaramuça');
  expect(control('#nm-underlay option[value="1"]').textContent).toBe('Grama de prado');
  control('#nm-cancel').click();
  control('[data-tool="PAINT"]').click();
  control('[data-layer="UNDERLAY"]').click();
  expect(control('[data-layer="UNDERLAY"]').textContent).toBe('Solo base');
  expect(control('.inspector').textContent).toContain('Materiais do solo base');
  expect(control('[data-layer="OVERLAY"]').textContent).toBe('Revestimento');
  control('[data-layer="OVERLAY"]').click();
  expect(control('.inspector').textContent).toContain('Materiais de revestimento');
  expect(control('[data-mat="102"]').textContent).toContain('Piso de madeira');
  control('[data-layer="ERASE_OVERLAY"]').click();
  expect(control('.inspector').textContent).toContain('Remova o revestimento para expor o solo base.');
});

it('traduz os filtros de relevo e formata o passo dos líquidos', ({ onTestFinished }) => {
  const { control, controller, close } = mountEditor();
  onTestFinished(close);
  control('[data-tool="SCULPT"]').click();
  for (const [value, label] of [
    ['UNDERLAY', 'Por material do solo base'],
    ['OVERLAY', 'Por material do revestimento'],
  ] as const) {
    const select = control('#sc-mask-mode') as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    expect(controller.sculpt.maskMode).toBe(value);
    expect(control('#sc-mask-mode option[selected]').textContent).toBe(label);
  }
  control('[data-tool="LIQUID"]').click();
  expect(control('[data-lq-preset="clear_water"]').textContent).toContain('Água cristalina');
  expect(control('[data-lq-step="0.25"]').textContent).toBe('0,25 cél.');
});
