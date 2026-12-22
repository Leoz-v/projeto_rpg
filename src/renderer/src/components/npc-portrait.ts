import type { VttApi } from '../../../shared/ipc';
import type { Intent, Role, Token } from '../../../shared/protocol';

type PortraitToken = Pick<Token, 'id' | 'image' | 'npcPortrait' | 'characterId' | 'monsterId' | 'form' | 'shift' | 'summon'>;

/** The picker is native; keep the captured prior image through the asynchronous dialog. */
export function createNpcPortraitActions(token: PortraitToken, role: Role, importAsset: VttApi['importAsset'], dispatch: (intent: Intent) => Promise<string | null>) {
  if (role !== 'gm' || token.characterId !== null || token.monsterId === null || token.form || token.shift || token.summon) return undefined;
  const priorPortrait = token.npcPortrait === undefined ? token.image : token.npcPortrait;
  const update = (image: string | null, mapArtwork = false) => dispatch({ kind: 'token.update', data: {
    tokenId: token.id, ...(mapArtwork ? { image, expectedImage: token.image } : { npcPortrait: image, expectedNpcPortrait: priorPortrait }),
  } });
  return {
    choose: async (mapArtwork = false) => {
      const picked = await importAsset();
      if (!picked.ok) return picked.error.message;
      if (!picked.value) return null;
      if (!picked.value.mime.startsWith('image/')) return 'Selecione uma imagem PNG, JPEG, WebP ou SVG.';
      return update(picked.value.sha256, mapArtwork);
    },
    remove: (mapArtwork = false) => update(null, mapArtwork),
  };
}
