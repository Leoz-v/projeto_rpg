/**
 * Studio modal dialogs for creating maps (size presets + custom dimensions + templates),
 * saving maps (workspace `maps/` folder + `.vttmap.json` download), and loading maps
 * (workspace list + `.vttmap.json` file import).
 */

import { confirmAction } from '../../store/confirm';
import { formatEditorNumber } from './editorLocale';
import {
  MAP_SIZE_PRESETS,
  MAX_MAP_TILES,
  MIN_MAP_TILES,
  clampMapDimension,
  sanitizeMapId,
  type CreateMapOptions,
  type MapTemplateId,
  type SavedMapSummary,
} from '../map/mapDocument';
import {
  deleteMapFromStorage,
  describeSaveTarget,
  exportMapToDownload,
  importMapFromFile,
  listSavedMaps,
  loadMapFromStorageWithMeta,
  openMapFromFilePicker,
  saveMapToStorage,
  saveMapToTarget,
  saveMapWithFilePicker,
  supportsOpenFilePicker,
  supportsSaveFilePicker,
  type MapSaveTarget,
} from '../map/mapStorage';
import { TILE_SIZE_FEET, TILE_SIZE_METERS } from '../terrain/constants';
import { CAVE_ROCK_UNDERLAY_ID, DEFAULT_UNDERLAY_ID, getUnderlayMaterials } from '../terrain/materials';
import type { ToolController } from '../tools/toolController';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('pt-BR', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export class MapModalsController {
  private readonly controller: ToolController;
  private readonly modalHost: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly onRefreshUI: () => void;
  private readonly isVttCampaignMode: boolean;

  private toastTimer: number | null = null;
  private activeModal: 'new' | 'save' | 'load' | null = null;
  private isSaving = false;
  private readonly onBackdropClick: (e: MouseEvent) => void;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  // Draft state for New Map modal
  private draft: CreateMapOptions = {
    name: 'Novo encontro',
    width: 32,
    length: 32,
    template: 'flat',
    baseUnderlayId: 1,
    baseElevationFeet: 0,
    includeStarterProps: true,
  };

  constructor(
    rootEl: HTMLElement,
    controller: ToolController,
    onRefreshUI: () => void,
    options?: { isVttCampaignMode?: boolean }
  ) {
    this.controller = controller;
    this.onRefreshUI = onRefreshUI;
    this.isVttCampaignMode = options?.isVttCampaignMode === true;

    this.modalHost = document.createElement('div');
    this.modalHost.className = 'modal-backdrop hidden';
    rootEl.appendChild(this.modalHost);

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'studio-toast hidden';
    rootEl.appendChild(this.toastEl);

    this.onBackdropClick = (e: MouseEvent): void => {
      if (e.target === this.modalHost) this.close();
    };
    this.onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === 'Escape' && this.activeModal !== null) {
        this.close();
      }
    };

    this.modalHost.addEventListener('click', this.onBackdropClick);
    window.addEventListener('keydown', this.onKeyDown);
  }

  get isOpen(): boolean {
    return this.activeModal !== null;
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.modalHost.removeEventListener('click', this.onBackdropClick);
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.close();
    this.modalHost.remove();
    this.toastEl.remove();
  }

  showToast(message: string, isError = false): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden', 'error');
    if (isError) this.toastEl.classList.add('error');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
      this.toastTimer = null;
    }, 3400);
  }

  close(): void {
    this.activeModal = null;
    this.modalHost.classList.add('hidden');
    this.modalHost.innerHTML = '';
  }

  private async confirmDiscardUnsaved(actionLabel: string): Promise<boolean> {
    if (!this.controller.isDirty) return true;
    return confirmAction({
      title: 'Descartar alterações não salvas?',
      detail: 'O mapa atual tem alterações não salvas que serão substituídas.',
      action: actionLabel,
      danger: true,
    });
  }

  openNewMap(): void {
    this.activeModal = 'new';
    this.draft = {
      name: 'Novo encontro',
      width: this.controller.grid.width,
      length: this.controller.grid.length,
      template: 'flat',
      baseUnderlayId: 1,
      baseElevationFeet: 0,
      includeStarterProps: true,
    };
    this.renderNewMapModal();
    this.modalHost.classList.remove('hidden');
  }

  /**
   * Standard Save (`Ctrl+S` / Save button):
   *  - If the current map is already linked to a saved workspace slot or an opened disk file,
   *    writes directly in-place without prompting "Save As".
   *  - If the map has not been saved yet, opens the Save As dialog.
   */
  async saveCurrentMap(): Promise<void> {
    if (this.isSaving) return;
    const target = this.controller.saveTarget;
    if (!target) {
      this.openSaveAsMap();
      return;
    }

    this.isSaving = true;
    try {
      const overrideId = target.kind === 'storage' ? target.id : undefined;
      const doc = this.controller.buildMapDocument(undefined, overrideId);
      const saved = await saveMapToTarget(target, doc);
      this.controller.markSaved({
        id: saved.id,
        name: saved.name,
        createdAt: doc.createdAt,
        saveTarget: saved.saveTarget,
        clearDirty: !this.isVttCampaignMode,
      });
      this.onRefreshUI();
      this.showToast(`Mapa "${saved.name}" salvo → ${saved.locationLabel}`);
    } catch (err) {
      this.showToast(`Falha ao salvar diretamente (${(err instanceof Error ? err.message : String(err))}). Escolha um novo local.`, true);
      this.openSaveAsMap();
    } finally {
      this.isSaving = false;
    }
  }

  openSaveAsMap(): void {
    this.activeModal = 'save';
    void this.renderSaveMapModal(this.controller.mapName);
    this.modalHost.classList.remove('hidden');
  }

  openSaveMap(): void {
    this.openSaveAsMap();
  }

  openLoadMap(): void {
    this.activeModal = 'load';
    void this.renderLoadMapModal();
    this.modalHost.classList.remove('hidden');
  }

  private renderNewMapModal(): void {
    const d = this.draft;
    const underlays = getUnderlayMaterials();
    const feetW = d.width * TILE_SIZE_FEET;
    const feetL = d.length * TILE_SIZE_FEET;
    const metersW = formatEditorNumber(d.width * TILE_SIZE_METERS, 0);
    const metersL = formatEditorNumber(d.length * TILE_SIZE_METERS, 0);

    this.modalHost.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Novo mapa">
        <div class="modal-header">
          <div>
            <h3>Novo mapa</h3>
            <p class="modal-sub">Escolha o tamanho da grade e o terreno inicial. Cada célula mede 5 ft (1,5 m).</p>
          </div>
          <button class="btn small" id="nm-close" title="Fechar" aria-label="Fechar">✕</button>
        </div>

        <div class="modal-body">
          <div class="field">
            <div class="field-row"><span>Nome do mapa</span></div>
            <input type="text" id="nm-name" value="${escapeHtml(d.name)}" placeholder="ex.: Ponte da Emboscada" />
          </div>

          <div class="field">
            <div class="field-row">
              <span>Tamanhos</span>
              <strong>${d.width}×${d.length} células · ${feetW}×${feetL} ft (${metersW}×${metersL} m)</strong>
            </div>
            <div class="preset-grid">
              ${MAP_SIZE_PRESETS.map((p) => {
                const active = d.width === p.width && d.length === p.length;
                return `<button class="preset-card ${active ? 'active' : ''}" data-preset-w="${p.width}" data-preset-l="${p.length}">
                  <strong>${p.label}</strong>
                  <span>${p.width}×${p.length} · ${p.width * TILE_SIZE_FEET}×${p.length * TILE_SIZE_FEET} ft</span>
                </button>`;
              }).join('')}
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <div class="field-row"><span>Largura (células)</span><strong>${feetW} ft</strong></div>
              <input type="number" id="nm-width" min="${MIN_MAP_TILES}" max="${MAX_MAP_TILES}" step="2" value="${d.width}" />
            </div>
            <div class="field">
              <div class="field-row"><span>Comprimento (células)</span><strong>${feetL} ft</strong></div>
              <input type="number" id="nm-length" min="${MIN_MAP_TILES}" max="${MAX_MAP_TILES}" step="2" value="${d.length}" />
            </div>
          </div>

          <div class="field">
            <div class="field-row"><span>Terreno inicial</span></div>
            <div class="grid-3">
              <button class="btn small ${d.template === 'flat' ? 'active' : ''}" data-tpl="flat">Plano</button>
              <button class="btn small ${d.template === 'rolling_hills' ? 'active' : ''}" data-tpl="rolling_hills">Colinas</button>
              <button class="btn small ${d.template === 'dungeon' ? 'active' : ''}" data-tpl="dungeon">Masmorra</button>
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <div class="field-row"><span title="Material que preenche o terreno inicial, sob os revestimentos">Solo base</span></div>
              <select id="nm-underlay">
                ${underlays
                  .map(
                    (m) =>
                      `<option value="${m.id}" ${d.baseUnderlayId === m.id ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="field">
              <div class="field-row"><span>Elevação inicial</span><strong>${d.baseElevationFeet >= 0 ? '+' : ''}${formatEditorNumber(d.baseElevationFeet, Number.isInteger(d.baseElevationFeet) ? 0 : 1)} ft</strong></div>
              <input type="range" id="nm-elev" min="-10" max="20" step="2.5" value="${d.baseElevationFeet}" />
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button class="btn" id="nm-cancel">Cancelar</button>
          <button class="btn primary" id="nm-create">Criar mapa (${d.width}×${d.length})</button>
        </div>
      </div>
    `;

    const nameEl = this.modalHost.querySelector<HTMLInputElement>('#nm-name');
    if (nameEl) {
      nameEl.oninput = () => {
        d.name = nameEl.value;
      };
    }

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-preset-w]').forEach((btn) => {
      btn.onclick = () => {
        d.width = clampMapDimension(Number(btn.dataset.presetW));
        d.length = clampMapDimension(Number(btn.dataset.presetL));
        this.renderNewMapModal();
      };
    });

    const wEl = this.modalHost.querySelector<HTMLInputElement>('#nm-width');
    const lEl = this.modalHost.querySelector<HTMLInputElement>('#nm-length');
    if (wEl) {
      wEl.onchange = () => {
        d.width = clampMapDimension(Number(wEl.value));
        this.renderNewMapModal();
      };
    }
    if (lEl) {
      lEl.onchange = () => {
        d.length = clampMapDimension(Number(lEl.value));
        this.renderNewMapModal();
      };
    }

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-tpl]').forEach((btn) => {
      btn.onclick = () => {
        const tpl = btn.dataset.tpl as MapTemplateId;
        d.template = tpl;
        if (tpl === 'dungeon') {
          d.baseUnderlayId = CAVE_ROCK_UNDERLAY_ID;
        } else if (d.baseUnderlayId === CAVE_ROCK_UNDERLAY_ID) {
          d.baseUnderlayId = DEFAULT_UNDERLAY_ID;
        }
        this.renderNewMapModal();
      };
    });

    const underlaySel = this.modalHost.querySelector<HTMLSelectElement>('#nm-underlay');
    if (underlaySel) {
      underlaySel.onchange = () => {
        d.baseUnderlayId = Number(underlaySel.value);
      };
    }

    const elevEl = this.modalHost.querySelector<HTMLInputElement>('#nm-elev');
    if (elevEl) {
      elevEl.oninput = () => {
        d.baseElevationFeet = Number(elevEl.value);
        const readout = elevEl.closest('.field')?.querySelector<HTMLElement>('.field-row > strong');
        if (readout) {
          readout.textContent = `${d.baseElevationFeet >= 0 ? '+' : ''}${formatEditorNumber(d.baseElevationFeet, Number.isInteger(d.baseElevationFeet) ? 0 : 1)} ft`;
        }
      };
    }

    const closeBtn = this.modalHost.querySelector<HTMLButtonElement>('#nm-close');
    const cancelBtn = this.modalHost.querySelector<HTMLButtonElement>('#nm-cancel');
    const createBtn = this.modalHost.querySelector<HTMLButtonElement>('#nm-create');
    if (closeBtn) closeBtn.onclick = () => { this.close(); };
    if (cancelBtn) cancelBtn.onclick = () => { this.close(); };
    if (createBtn) {
      createBtn.onclick = async () => {
        if (!(await this.confirmDiscardUnsaved('Criar novo mapa'))) return;
        createBtn.disabled = true;
        createBtn.textContent = 'Criando…';
        try {
          const finalW = wEl ? clampMapDimension(Number(wEl.value)) : d.width;
          const finalL = lEl ? clampMapDimension(Number(lEl.value)) : d.length;
          const finalName = nameEl?.value.trim() || 'Mapa sem nome';
          await this.controller.createNewMap(
            {
              ...d,
              name: finalName,
              width: finalW,
              length: finalL,
            },
            { markDirty: this.isVttCampaignMode }
          );
          this.close();
          this.onRefreshUI();
          this.showToast(
            `Mapa "${finalName}" criado (${finalW}×${finalL} · ${finalW * TILE_SIZE_FEET}×${finalL * TILE_SIZE_FEET} ft)`
          );
        } catch (err) {
          this.showToast(`Falha ao criar mapa: ${(err instanceof Error ? err.message : String(err))}`, true);
          createBtn.disabled = false;
          createBtn.textContent = `Criar mapa (${d.width}×${d.length})`;
        }
      };
    }
  }

  private async renderSaveMapModal(initialName: string): Promise<void> {
    const c = this.controller;
    let currentName = initialName.trim() || 'Mapa sem nome';
    const existing = await listSavedMaps();
    if (this.activeModal !== 'save') return;

    const hasExistingTarget = c.saveTarget !== null;
    const currentTargetLabel = describeSaveTarget(c.saveTarget);
    const canPickSaveFile = supportsSaveFilePicker();

    const renderBody = (): void => {
      const slug = sanitizeMapId(currentName);
      this.modalHost.innerHTML = `
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${hasExistingTarget ? 'Salvar mapa como' : 'Salvar mapa'}">
          <div class="modal-header">
            <div>
              <h3>${hasExistingTarget ? 'Salvar mapa como' : 'Salvar mapa'}</h3>
              <p class="modal-sub">Salve na pasta local <code>maps/</code> ou em um arquivo <code>.vttmap.json</code>.</p>
            </div>
            <button class="btn small" id="sm-close" title="Fechar" aria-label="Fechar">✕</button>
          </div>

          <div class="modal-body">
            ${
              hasExistingTarget
                ? `<div class="hint-box">Destino atual: <strong>${escapeHtml(currentTargetLabel)}</strong> (use <strong>Ctrl+S</strong> para salvar no mesmo local)</div>`
                : ''
            }

            <div class="field">
              <div class="field-row">
                <span>Nome do mapa</span>
                <strong>${c.grid.width}×${c.grid.length} (${c.grid.width * 5}×${c.grid.length * 5} ft) · ${c.assets.placedAssets.length} objetos</strong>
              </div>
              <input type="text" id="sm-name" value="${escapeHtml(currentName)}" placeholder="Digite o nome do mapa…" />
            </div>

            <div class="hint-box">
              Destino local: <strong id="sm-slug">maps/${escapeHtml(slug)}.vttmap.json</strong>
            </div>

            ${
              existing.length > 0
                ? `
              <div class="field">
                <div class="field-row"><span>Sobrescrever mapa salvo</span><span>${existing.length}</span></div>
                <div class="saved-map-list compact">
                  ${existing
                    .map(
                      (m) => `
                    <button class="saved-map-pick" data-pick-name="${escapeHtml(m.name)}">
                      <span>${escapeHtml(m.name)}</span>
                      <span class="saved-meta">${m.width}×${m.length} · ${m.propCount} objetos</span>
                    </button>`
                    )
                    .join('')}
                </div>
              </div>`
                : ''
            }
          </div>

          <div class="modal-footer">
            <button class="btn" id="sm-download" title="${canPickSaveFile ? 'Escolha um arquivo .vttmap.json no disco (Ctrl+S salvará nele)' : 'Baixar arquivo .vttmap.json'}">${canPickSaveFile ? 'Salvar em arquivo…' : 'Baixar arquivo'}</button>
            <div class="modal-footer-right">
              <button class="btn" id="sm-cancel">Cancelar</button>
              <button class="btn primary" id="sm-save">Salvar na pasta</button>
            </div>
          </div>
        </div>
      `;

      const nameInput = this.modalHost.querySelector<HTMLInputElement>('#sm-name');
      const slugEl = this.modalHost.querySelector<HTMLElement>('#sm-slug');
      const closeBtn = this.modalHost.querySelector<HTMLButtonElement>('#sm-close');
      const cancelBtn = this.modalHost.querySelector<HTMLButtonElement>('#sm-cancel');
      const downloadBtn = this.modalHost.querySelector<HTMLButtonElement>('#sm-download');
      const saveBtn = this.modalHost.querySelector<HTMLButtonElement>('#sm-save');

      if (nameInput) {
        nameInput.focus();
        nameInput.select();
        nameInput.oninput = () => {
          currentName = nameInput.value;
          if (slugEl) slugEl.textContent = `maps/${sanitizeMapId(currentName)}.vttmap.json`;
        };
        nameInput.onkeydown = (e) => {
          if (e.key === 'Enter' && saveBtn && !saveBtn.disabled) {
            e.preventDefault();
            saveBtn.click();
          }
        };
      }

      this.modalHost.querySelectorAll<HTMLButtonElement>('[data-pick-name]').forEach((btn) => {
        btn.onclick = () => {
          currentName = btn.dataset.pickName ?? currentName;
          renderBody();
        };
      });

      if (closeBtn) closeBtn.onclick = () => { this.close(); };
      if (cancelBtn) cancelBtn.onclick = () => { this.close(); };

      if (downloadBtn) {
        downloadBtn.onclick = async () => {
          const cleanName = nameInput?.value.trim() || 'Mapa sem nome';
          const doc = c.buildMapDocument(cleanName);
          if (canPickSaveFile) {
            downloadBtn.disabled = true;
            try {
              const savedFile = await saveMapWithFilePicker(doc);
              if (!savedFile) {
                downloadBtn.disabled = false;
                return;
              }
              const nextTarget: MapSaveTarget = {
                kind: 'file_handle',
                handle: savedFile.handle,
                fileName: savedFile.fileName,
              };
              c.markSaved({
                id: doc.id,
                name: doc.name,
                createdAt: doc.createdAt,
                saveTarget: nextTarget,
                clearDirty: !this.isVttCampaignMode,
              });
              this.close();
              this.onRefreshUI();
              this.showToast(`Mapa "${doc.name}" salvo → ${savedFile.fileName}`);
            } catch (err) {
              this.showToast(`Falha ao salvar arquivo: ${(err instanceof Error ? err.message : String(err))}`, true);
              downloadBtn.disabled = false;
            }
          } else {
            exportMapToDownload(doc);
            c.markSaved({
              id: doc.id,
              name: doc.name,
              createdAt: doc.createdAt,
              clearDirty: !this.isVttCampaignMode,
            });
            this.close();
            this.onRefreshUI();
            this.showToast(`Arquivo ${doc.id}.vttmap.json baixado`);
          }
        };
      }

      if (saveBtn) {
        saveBtn.onclick = async () => {
          const cleanName = nameInput?.value.trim() || 'Mapa sem nome';
          saveBtn.disabled = true;
          saveBtn.textContent = 'Salvando…';
          try {
            const doc = c.buildMapDocument(cleanName);
            const saved = await saveMapToStorage(doc);
            const nextTarget: MapSaveTarget = {
              kind: 'storage',
              id: saved.id,
              storage: saved.storage,
            };
            c.markSaved({
              id: saved.id,
              name: saved.name,
              createdAt: doc.createdAt,
              saveTarget: nextTarget,
              clearDirty: !this.isVttCampaignMode,
            });
            this.close();
            this.onRefreshUI();
            this.showToast(
              `Mapa "${saved.name}" salvo (${saved.width}×${saved.length}) → ${saved.storage === 'disk' ? `maps/${saved.id}.vttmap.json` : 'armazenamento local'}`
            );
          } catch (err) {
            this.showToast(`Falha ao salvar mapa: ${(err instanceof Error ? err.message : String(err))}`, true);
            saveBtn.disabled = false;
            saveBtn.textContent = 'Salvar na pasta';
          }
        };
      }
    };

    renderBody();
  }

  private async renderLoadMapModal(): Promise<void> {
    this.modalHost.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Abrir mapa">
        <div class="modal-header">
          <div>
            <h3>Abrir mapa</h3>
            <p class="modal-sub">Abra um mapa salvo em <code>maps/</code> ou importe um arquivo <code>.vttmap.json</code>.</p>
          </div>
          <button class="btn small" id="lm-close" title="Fechar" aria-label="Fechar">✕</button>
        </div>
        <div class="modal-body">
          <div class="hint-box">Carregando mapas salvos…</div>
        </div>
      </div>
    `;

    const maps: SavedMapSummary[] = await listSavedMaps();
    if (this.activeModal !== 'load') return;

    this.modalHost.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Abrir mapa">
        <div class="modal-header">
          <div>
            <h3>Abrir mapa</h3>
            <p class="modal-sub">Abra um mapa salvo em <code>maps/</code> ou importe um arquivo <code>.vttmap.json</code>.</p>
          </div>
          <button class="btn small" id="lm-close" title="Fechar" aria-label="Fechar">✕</button>
        </div>

        <div class="modal-body">
          <div class="saved-map-list">
            ${
              maps.length === 0
                ? `<div class="hint-box">Nenhum mapa salvo encontrado em <strong>maps/</strong>. Clique em <strong>Salvar</strong> para gravar o mapa atual ou importe um arquivo <code>.vttmap.json</code> abaixo.</div>`
                : maps
                    .map(
                      (m) => `
                  <div class="saved-map-row">
                    <div class="saved-map-info">
                      <div class="saved-map-title">
                        <strong>${escapeHtml(m.name)}</strong>
                        <span class="cat-badge">${m.storage === 'disk' ? 'disco' : 'local'}</span>
                      </div>
                      <div class="saved-meta">
                        ${m.width}×${m.length} células (${m.width * 5}×${m.length * 5} ft) · ${m.propCount} objetos · ${formatTimestamp(m.updatedAt)}
                      </div>
                    </div>
                    <div class="saved-map-actions">
                      <button class="btn small primary" data-load-id="${escapeHtml(m.id)}">Abrir</button>
                      <button class="btn small danger" data-del-id="${escapeHtml(m.id)}" title="Excluir mapa salvo">Excluir</button>
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>
          <input type="file" id="lm-file-input" accept=".json,.vttmap.json,application/json" style="display:none" />
        </div>

        <div class="modal-footer">
          <button class="btn" id="lm-import">Abrir arquivo .vttmap.json…</button>
          <button class="btn" id="lm-cancel">Fechar</button>
        </div>
      </div>
    `;

    const closeBtn = this.modalHost.querySelector<HTMLButtonElement>('#lm-close');
    const cancelBtn = this.modalHost.querySelector<HTMLButtonElement>('#lm-cancel');
    const importBtn = this.modalHost.querySelector<HTMLButtonElement>('#lm-import');
    const fileInput = this.modalHost.querySelector<HTMLInputElement>('#lm-file-input');

    if (closeBtn) closeBtn.onclick = () => { this.close(); };
    if (cancelBtn) cancelBtn.onclick = () => { this.close(); };

    if (importBtn && fileInput) {
      importBtn.onclick = async () => {
        if (supportsOpenFilePicker()) {
          try {
            const opened = await openMapFromFilePicker();
            if (!opened) return;
            if (!(await this.confirmDiscardUnsaved('Importar mapa'))) return;
            const target: MapSaveTarget = {
              kind: 'file_handle',
              handle: opened.handle,
              fileName: opened.fileName,
            };
            const { loadedProps, missingProps } = await this.controller.loadMapDocument(
              opened.doc,
              target,
              { markDirty: this.isVttCampaignMode }
            );
            this.close();
            this.onRefreshUI();
            const missNote = missingProps.length > 0 ? ` (${missingProps.length} ${missingProps.length === 1 ? 'modelo indisponível ignorado' : 'modelos indisponíveis ignorados'})` : '';
            this.showToast(
              `Mapa "${opened.doc.name}" aberto (${opened.fileName} · ${loadedProps} ${loadedProps === 1 ? "objeto" : "objetos"})${missNote}`
            );
          } catch (err) {
            this.showToast(`Falha ao abrir o mapa: ${(err instanceof Error ? err.message : String(err))}`, true);
          }
          return;
        }
        fileInput.click();
      };
      fileInput.onchange = async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          const doc = await importMapFromFile(file);
          if (!(await this.confirmDiscardUnsaved('Importar mapa'))) {
            fileInput.value = '';
            return;
          }
          const { loadedProps, missingProps } = await this.controller.loadMapDocument(
            doc,
            null,
            { markDirty: this.isVttCampaignMode }
          );
          this.close();
          this.onRefreshUI();
          const missNote = missingProps.length > 0 ? ` (${missingProps.length} ${missingProps.length === 1 ? 'modelo indisponível ignorado' : 'modelos indisponíveis ignorados'})` : '';
          this.showToast(
            `Mapa "${doc.name}" importado (${doc.terrain.width}×${doc.terrain.length} · ${loadedProps} ${loadedProps === 1 ? "objeto" : "objetos"})${missNote}`
          );
        } catch (err) {
          this.showToast(`Falha ao importar o mapa: ${(err instanceof Error ? err.message : String(err))}`, true);
        }
      };
    }

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-load-id]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.loadId;
        if (!id) return;
        if (!(await this.confirmDiscardUnsaved('Carregar mapa'))) return;
        btn.disabled = true;
        btn.textContent = '...';
        try {
          const loaded = await loadMapFromStorageWithMeta(id);
          const target: MapSaveTarget = {
            kind: 'storage',
            id: loaded.id,
            storage: loaded.storage,
          };
          const { loadedProps, missingProps } = await this.controller.loadMapDocument(
            loaded.doc,
            target,
            { markDirty: this.isVttCampaignMode }
          );
          this.close();
          this.onRefreshUI();
          const missNote = missingProps.length > 0 ? ` (${missingProps.length} ${missingProps.length === 1 ? 'modelo indisponível ignorado' : 'modelos indisponíveis ignorados'})` : '';
          this.showToast(
            `Mapa "${loaded.doc.name}" carregado (${loaded.doc.terrain.width}×${loaded.doc.terrain.length} · ${loadedProps} ${loadedProps === 1 ? "objeto" : "objetos"})${missNote}`
          );
        } catch (err) {
          this.showToast(`Falha ao carregar o mapa: ${(err instanceof Error ? err.message : String(err))}`, true);
          btn.disabled = false;
          btn.textContent = 'Abrir';
        }
      };
    });

    this.modalHost.querySelectorAll<HTMLButtonElement>('[data-del-id]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.delId;
        if (!id) return;
        await deleteMapFromStorage(id);
        if (this.controller.saveTarget?.kind === 'storage' && this.controller.saveTarget.id === id) {
          this.controller.saveTarget = null;
          this.onRefreshUI();
        }
        this.showToast(`Mapa salvo "${id}" excluído`);
        void this.renderLoadMapModal();
      };
    });
  }
}
