import type { ContentPayload } from '../../shared/protocol/content';
import type { StudioDependencyLock } from '../../shared/protocol/studio-packages';
import type { StudioLibraryStatus, StudioPreview } from '../../shared/compendium-studio';

export interface StudioLibraryRecord {
  id: string;
  name: string;
  collection: string;
  sourcePack: string;
  sourceId: string;
  status: StudioLibraryStatus;
  metadata: unknown;
  reference?: unknown;
  automation?: unknown;
  payload?: ContentPayload;
  dependencies: string[];
  requiresExternalPackage?: boolean;
}

export interface StudioLibraryAsset { path: string; status: 'ready' | 'unsupported'; sha256?: string }
export interface StudioLibraryPackage {
  revision: string;
  namespace: string;
  preview: StudioPreview;
  records: StudioLibraryRecord[];
  assetPaths: string[];
  externalDependencies?: StudioDependencyLock[];
}
