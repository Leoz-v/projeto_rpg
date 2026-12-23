import { type ComponentProps, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StudioLibraryDetail } from '../../../../shared/compendium-studio';
import type { TableView } from '../../../../shared/ipc';
import { Icon } from '../Icon';
import { SettingsWindow } from '../SettingsWindow';
import { CompendiumEntrySheet } from './CompendiumEntrySheet';
import { HomebrewJsonExport, HomebrewJsonImport } from './HomebrewTransfer';
import { InstalledStudioLibrary } from './InstalledStudioLibrary';
import { StudioPackagePreview } from './StudioPackagePreview';

type IconName = ComponentProps<typeof Icon>['name'];
type ImportSection = 'studio' | 'packages' | 'json-import' | 'json-export';

const SECTIONS: Record<ImportSection, string> = {
  studio: 'Importar pacote',
  packages: 'Pacotes e livros ativos',
  'json-import': 'Importar JSON',
  'json-export': 'Exportar JSON',
};

const SECTION_ICONS: Record<ImportSection, IconName> = {
  studio: 'download',
  packages: 'book-open',
  'json-import': 'download',
  'json-export': 'upload',
};

const NAV_GROUPS: readonly { name: string; items: readonly ImportSection[] }[] = [
  { name: 'Compendium Studio', items: ['studio', 'packages'] },
  { name: 'Arquivo Homebrew (.json)', items: ['json-import', 'json-export'] },
];

export function ImportWindow({
  view,
  open,
  onClose,
  onOpenHomebrew,
}: {
  view: TableView;
  open: boolean;
  onClose: () => void;
  onOpenHomebrew: () => void;
}) {
  const [section, setSection] = useState<ImportSection>('studio');
  const [studioRefresh, setStudioRefresh] = useState(0);
  const [focusRevision, setFocusRevision] = useState<string | null>(null);
  const [installedCount, setInstalledCount] = useState(0);
  const [sheetDetail, setSheetDetail] = useState<StudioLibraryDetail | null>(null);

  const activePackages = view.state.compendiumPackages ?? [];

  useEffect(() => {
    if (!open) return;
    let live = true;
    void window.vtt.listStudioPackages().then(response => {
      if (live && response.ok) setInstalledCount(response.value.length);
    }).catch(() => { /* Ignora erro silencioso de contagem inicial. */ });
    return () => { live = false; };
  }, [open, studioRefresh]);

  const handleInstalled = useCallback((revision?: string) => {
    if (revision) setFocusRevision(revision);
    setStudioRefresh(value => value + 1);
  }, []);

  const handleOpenLibrary = useCallback((revision?: string) => {
    if (revision) setFocusRevision(revision);
    setSection('packages');
  }, []);

  if (view.info.role !== 'gm') return null;

  const scopeLabel = `${activePackages.length} ${activePackages.length === 1 ? 'livro ativo' : 'livros ativos'} · ${installedCount} ${installedCount === 1 ? 'instalado' : 'instalados'}`;

  return (
    <>
      {createPortal(
        <SettingsWindow
          title="Importar e pacotes"
          icon="download"
          navigationLabel="Seções de importação"
          className="compendium-window"
          open={open && sheetDetail === null}
          onClose={onClose}
          section={section}
          onSection={setSection}
          sections={SECTIONS}
          icons={SECTION_ICONS}
          groups={NAV_GROUPS}
          scope={scopeLabel}
          headerActions={
            <button type="button" className="secondary" onClick={onOpenHomebrew}>
              <Icon name="feather-pointed" /> Homebrew…
            </button>
          }
        >
          {section === 'studio' && (
            <StudioPackagePreview
              key={'studio-preview:' + view.state.campaign.id}
              onInstalled={handleInstalled}
              onOpenLibrary={handleOpenLibrary}
            />
          )}

          {section === 'packages' && (
            <InstalledStudioLibrary
              view={view}
              key={'studio-library:' + view.state.campaign.id}
              refresh={studioRefresh}
              focusRevision={focusRevision}
              activePackages={activePackages}
              onPackagesCount={setInstalledCount}
              onGoToImportStudio={() => { setSection('studio'); }}
              onOpenSheet={setSheetDetail}
            />
          )}

          {section === 'json-import' && (
            <HomebrewJsonImport view={view} onOpenHomebrew={onOpenHomebrew} />
          )}

          {section === 'json-export' && (
            <HomebrewJsonExport records={Object.values(view.state.content ?? {})} />
          )}
        </SettingsWindow>,
        document.body,
      )}

      {sheetDetail && (
        <CompendiumEntrySheet
          key={`studio-sheet:${sheetDetail.id}`}
          view={view}
          target={{ origin: 'studio', detail: sheetDetail }}
          onClose={() => { setSheetDetail(null); }}
        />
      )}
    </>
  );
}
