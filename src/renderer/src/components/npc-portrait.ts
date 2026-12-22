import type { VttApi } from '../../../shared/ipc';
import type { Intent, Role, Token } from '../../../shared/protocol';

type PortraitToken = Pick<Token, 'id' | 'image' | 'characterId' | 'monsterId' | 'form' | 'shift' | 'summon'>;

/** The picker is native; keep the captured prior image through the asynchronous dialog. */
export function createNpcPortraitActions(token: PortraitToken, role: Role, importAsset: VttApi['importAsset'], dispatch: (intent: Intent) => Promise<string | null>) {
  if (role !== 'gm' || token.characterId !== null || token.monsterId === null || token.form || token.shift || token.summon) return undefined;
  const update = (image: string | null) => dispatch({ kind: 'token.update', data: {
    tokenId: token.id, image, expectedImage: token.image,
  } });
  return {
    choose: async () => {
      const picked = await importAsset();
      if (!picked.ok) return picked.error.message;
      if (!picked.value) return null;
      if (!picked.value.mime.startsWith('image/')) return 'Selecione uma imagem PNG, JPEG ou WebP.';
      return update(picked.value.sha256);
    },
    remove: () => update(null),
  };
}
