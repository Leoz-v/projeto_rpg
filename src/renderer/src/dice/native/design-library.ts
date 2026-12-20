import { z } from 'zod';
import { CustomDieDenominationSchema, DiceStyleSchema, type DiceStyle } from '../../../../shared/protocol';

export const NATIVE_DESIGN_KINDS = ['d2', 'd3', 'd4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'] as const;
const KindSchema = z.enum(NATIVE_DESIGN_KINDS);
export type NativeDesignKind = z.infer<typeof KindSchema>;
export const MAX_NATIVE_DESIGNS = 32;
const Id = z.uuid();
const DesignSchema = z.strictObject({
  id: Id, name: z.string().trim().min(1).max(40), dieType: KindSchema, style: DiceStyleSchema,
});
export type NativeDieDesign = z.infer<typeof DesignSchema>;
const LibrarySchema = z.strictObject({
  designs: z.array(DesignSchema).max(MAX_NATIVE_DESIGNS).refine(list => new Set(list.map(die => die.id)).size === list.length),
  equipped: z.partialRecord(KindSchema, Id),
});
const LinkSchema = z.record(CustomDieDenominationSchema, Id);
type Library = z.infer<typeof LibrarySchema>;
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;

export interface NativeDiceLibrary {
  list(): readonly NativeDieDesign[];
  save(design: Omit<NativeDieDesign, 'id'> & { id?: string }): NativeDieDesign;
  remove(id: string): void;
  equipped(kind: NativeDesignKind): string | undefined;
  equip(kind: NativeDesignKind, id: string | null): void;
  getCampaignLink(denomination: string): string | undefined;
  linkCampaign(denomination: string, type: string, id: string | null): Promise<void>;
  styleFor(kind: NativeDesignKind, denomination: string | undefined, own: boolean): DiceStyle | undefined;
}

/** Personal appearance only. No mechanical faces, assets, network or Host state. */
export function createNativeDiceLibrary(campaignId: string, playerId: string, storage: StoragePort): NativeDiceLibrary {
  const libraryKey = 'projeto-rpg:native-dice:1:library:' + JSON.stringify([playerId]);
  const linksKey = 'projeto-rpg:native-dice:1:links:' + JSON.stringify([campaignId, playerId]);
  function raw(key: string): unknown {
    try { return JSON.parse(storage.getItem(key) ?? 'null') as unknown; }
    catch { return null; }
  }
  function read(): Library {
    const value = LibrarySchema.safeParse(raw(libraryKey));
    return value.success ? value.data : { designs: [], equipped: {} };
  }
  function links(): Record<string, string> {
    const value = LinkSchema.safeParse(raw(linksKey));
    return value.success ? value.data : {};
  }
  function put(library: Library): void {
    storage.setItem(libraryKey, JSON.stringify(LibrarySchema.parse(library)));
  }
  return {
    list() { return read().designs; },
    save(draft) {
      const library = read();
      const design = DesignSchema.parse({ ...draft, id: draft.id ?? crypto.randomUUID() });
      const previous = library.designs.find(die => die.id === design.id);
      if (previous && previous.dieType !== design.dieType) throw new Error('O tipo de um design salvo não pode mudar.');
      if (!previous && library.designs.length >= MAX_NATIVE_DESIGNS) throw new Error('Limite de designs atingido.');
      library.designs = previous ? library.designs.map(die => die.id === design.id ? design : die) : [...library.designs, design];
      put(library);
      return design;
    },
    remove(id) {
      const library = read();
      library.designs = library.designs.filter(die => die.id !== id);
      library.equipped = Object.fromEntries(Object.entries(library.equipped).filter(([, equippedId]) => equippedId !== id));
      put(library);
      // Historical links in other campaigns safely resolve to no design.
    },
    equipped(kind) {
      const library = read();
      const id = library.equipped[kind];
      return library.designs.some(die => die.id === id && die.dieType === kind) ? id : undefined;
    },
    equip(kind, id) {
      const library = read();
      if (id === null) library.equipped = Object.fromEntries(Object.entries(library.equipped).filter(([type]) => type !== kind));
      else {
        if (!library.designs.some(die => die.id === id && die.dieType === kind)) throw new Error('Design incompatível.');
        library.equipped[kind] = id;
      }
      put(library);
    },
    getCampaignLink(denomination) { return links()[denomination]; },
    linkCampaign(denomination, type, id) {
      return Promise.resolve().then(() => {
        CustomDieDenominationSchema.parse(denomination);
        let current = links();
        if (id === null) current = Object.fromEntries(Object.entries(current).filter(([key]) => key !== denomination));
        else {
          if (!read().designs.some(die => die.id === id && die.dieType === type)) throw new Error('Design incompatível.');
          current[denomination] = id;
        }
        storage.setItem(linksKey, JSON.stringify(LinkSchema.parse(current)));
      });
    },
    styleFor(kind, denomination, own) {
      const library = read();
      const linked = denomination === undefined ? undefined : links()[denomination];
      const design = library.designs.find(die => die.id === linked && die.dieType === kind);
      if (design) return design.style;
      return own ? library.designs.find(die => die.id === library.equipped[kind] && die.dieType === kind)?.style : undefined;
    },
  };
}
