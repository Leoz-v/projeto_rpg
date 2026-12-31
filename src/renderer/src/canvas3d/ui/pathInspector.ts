import { getOverlayMaterials, getUnderlayMaterials, VOID_OVERLAY_ID } from '../terrain/materials';
import { pathDefaults, pathLabels, type PathPreset } from '../tools/pathTool';
import type { ToolController } from '../tools/toolController';
import { formatEditorNumber } from './editorLocale';

export function renderPathInspector(root: HTMLElement, controller: ToolController) {
  const { path, pathPoints, applyingPath } = controller;
  const count = pathPoints.length;
  const selecting = controller.pathMode === 'select';
  const paths = controller.paths.filter(p => p.layer === controller.activeLayer);
  const mode = `<div class="grid-2">
    <button class="btn small ${selecting ? '' : 'active'}" data-path-mode="draw">Desenhar</button>
    <button class="btn small ${selecting ? 'active' : ''}" data-path-mode="select">Selecionar e ajustar</button>
  </div>`;
  const picker = selecting ? `<select id="path-picker" aria-label="Traçados da camada">
    <option value="">Selecione um traçado</option>
    ${paths.map((p, i) => `<option value="${i}" ${p === controller.selectedPath ? 'selected' : ''}>${i + 1} · ${pathLabels[p.settings.preset]} · ${p.points.length} pontos</option>`).join('')}
  </select>` : '';
  const river = path.preset === 'river';
  const material = (field: 'core' | 'shoulder' | 'verge', label: string) => {
    const choices = field === 'core' ? getOverlayMaterials() : getUnderlayMaterials();
    return `<label class="field"><span class="field-row">${label}</span>
      <select data-material="${field}">${choices.filter(m => m.id !== VOID_OVERLAY_ID).map(m =>
        `<option value="${m.id}" ${path[field] === m.id ? 'selected' : ''}>${m.name}</option>`).join('')}</select>
    </label>`;
  };
  const check = (field: 'rounded' | 'grade' | 'decorate', label: string) =>
    `<label class="checkbox-row"><input type="checkbox" data-toggle="${field}"
      ${path[field] ? 'checked' : ''} />${label}</label>`;
  const readout = (field: string, value: number) =>
    formatEditorNumber(value, 1) + (field === 'depthFeet' ? ' ft' : path.isRoad || river ? ' células' : '×');
  const range = (field: 'width' | 'depthFeet', label: string, min: number, max: number) =>
    `<label class="field"><span class="field-row">${label}<strong>${readout(field, path[field])}</strong></span>
      <input type="range" data-range="${field}" min="${min}" max="${max}" step="0.5" value="${path[field]}" /></label>`;

  root.innerHTML = `
    <div class="section path-settings">
      <div class="section-title">Traçado</div>
      ${mode}${picker}
      ${selecting && !controller.selectedPath ? `<div class="hint-box">${paths.length ?
        'Clique em um traçado no mapa ou escolha na lista.' : 'Não há traçados editáveis nesta camada.'}</div>` : `
      <select aria-label="Tipo de traçado" id="path-preset">
        ${Object.entries(pathLabels).map(([id, name]) =>
          `<option value="${id}" ${path.preset === id ? 'selected' : ''}>${name}</option>`).join('')}
      </select>
      ${path.isRoad || river ? range('width', 'Largura', river ? 2 : 1, 10) : range('width', 'Largura do modelo', 0.5, 4)}
      ${path.isRoad || river || path.preset === 'hedge' ? check('rounded', 'Suavizar curvas') : ''}
      ${river ? range('depthFeet', 'Profundidade', 1, 15) +
        '<div class="hint-box">A água fica nivelada abaixo da margem mais baixa do traçado.</div>' : ''}
      ${path.preset === 'bridge' ? '<div class="hint-box">Marque as duas margens. A ponte fica na altura da mais alta.</div>' : ''}
    </div>
    ${path.isRoad ? `<div class="section path-settings">
      <div class="section-title">Estrada</div>
      ${material('core', 'Centro')}
      <div class="grid-2">${material('shoulder', 'Acostamento')}${material('verge', 'Margem')}</div>
      ${check('grade', 'Nivelar o terreno ao longo da estrada')}
      ${check('decorate', 'Plantar nas margens')}
    </div>` : ''}
    <div class="section">
      <div class="section-title">${count} ${count === 1 ? 'ponto marcado' : 'pontos marcados'}</div>
      <button class="btn primary" id="path-apply" ${count < 2 || applyingPath ? 'disabled' : ''}>
        ${applyingPath ? 'Aplicando…' : selecting ? 'Aplicar alterações' : 'Aplicar traçado'}</button>
      <div class="grid-2">
        <button class="btn small" id="path-pop" ${count > (selecting ? 2 : 0) ? '' : 'disabled'}>Retirar ponto</button>
        <button class="btn small" id="path-clear" ${count ? '' : 'disabled'}>Cancelar</button>
      </div>
      ${selecting ? `<div class="hint-box">Arraste um ponto para mover. Shift + clique insere um ponto. Backspace retira o ponto marcado. Enter aplica e Esc cancela.</div>
        <button class="btn small danger" id="path-delete" ${applyingPath ? 'disabled' : ''}>Excluir traçado</button>`
        : '<div class="hint-box">Marque dois ou mais pontos no mapa. Enter aplica, Backspace retira o último ponto e Esc cancela.</div>'}`}
    </div>`;

  root.querySelector<HTMLButtonElement>('[data-path-mode="draw"]')!.onclick = () => {
    if (selecting) controller.setPathMode('draw');
  };
  root.querySelector<HTMLButtonElement>('[data-path-mode="select"]')!.onclick = () => {
    if (!selecting) controller.setPathMode('select');
  };
  const list = root.querySelector<HTMLSelectElement>('#path-picker');
  if (list) list.onchange = () => { controller.selectPath(list.value ? paths[Number(list.value)] ?? null : null); };
  if (selecting && !controller.selectedPath) return;
  const remove = root.querySelector<HTMLButtonElement>('#path-delete');
  if (remove) remove.onclick = () => { void controller.applyPath(true); };
  const preset = root.querySelector<HTMLSelectElement>('#path-preset')!;
  preset.onchange = () => { controller.setPathSettings(pathDefaults(preset.value as PathPreset)); };
  root.querySelectorAll<HTMLSelectElement>('[data-material]').forEach(el => {
    el.onchange = () => { controller.setPathSettings({ ...controller.path, [el.dataset.material!]: Number(el.value) }); };
  });
  root.querySelectorAll<HTMLInputElement>('[data-toggle]').forEach(el => {
    el.onchange = () => { controller.setPathSettings({ ...controller.path, [el.dataset.toggle!]: el.checked }); };
  });
  root.querySelectorAll<HTMLInputElement>('[data-range]').forEach(el => {
    el.oninput = () => {
      const field = el.dataset.range!;
      el.parentElement!.querySelector('strong')!.textContent = readout(field, el.valueAsNumber);
      controller.setPathSettings({ ...controller.path, [field]: el.valueAsNumber }, false);
    };
  });
  root.querySelector<HTMLButtonElement>('#path-apply')!.onclick = () => { void controller.applyPath(); };
  root.querySelector<HTMLButtonElement>('#path-pop')!.onclick = () => { controller.removePathPoint(); };
  root.querySelector<HTMLButtonElement>('#path-clear')!.onclick = () => { controller.setPathMode(controller.pathMode); };
}
