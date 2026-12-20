import { z } from 'zod';
import { designSlots, EffectRuleSchema, MAX_EFFECT_RULES, needsValue, FaceArtSchema, type FaceArt, type EffectRule } from './face-art';
import { diceThemes, ThemeSchema, type DiceTheme } from './dice-themes';
import { fitsDie, ModelSchema, type DieModel } from './die-model';
import { FinishSchema, type DieFinish } from './media';
import { CustomDieDenominationSchema, DiceStyleSchema, type DiceStyle } from '../../../../shared/protocol';

export const NATIVE_DESIGN_KINDS = ['d2', 'd3', 'd4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'] as const;
const KindSchema = z.enum(NATIVE_DESIGN_KINDS);
export type NativeDesignKind = z.infer<typeof KindSchema>;
export const MAX_NATIVE_DESIGNS = 32;
const Id = z.uuid();
const DesignFields = z.strictObject({
  name: z.string().trim().min(1).max(40), dieType: KindSchema, style: DiceStyleSchema,
  faces: FaceArtSchema.optional(),
  model: ModelSchema.optional(),
  finish: FinishSchema.optional(),
  rules: z.array(EffectRuleSchema).max(MAX_EFFECT_RULES).optional(),
});
function validSlots(design: z.infer<typeof DesignFields>): boolean {
  return Object.keys(design.faces ?? {}).every(slot => Number(slot) < designSlots(design.dieType))
    && (design.rules ?? []).every(rule => needsValue(rule.when)
      ? rule.value !== undefined && rule.value <= Number(design.dieType.slice(1)) : rule.value === undefined)
    && fitsDie(design.dieType, design.model);
}
const DesignSchema = DesignFields.extend({ id: Id }).refine(validSlots);
export type NativeDieDesign = z.infer<typeof DesignSchema>;
export const MAX_DICE_PROFILES = 16;
export const MAX_PROFILE_BYTES = 2 * 1024 * 1024;
const ProfileSchema = z.strictObject({
  format: z.literal('projeto-rpg/dice-appearance/1'),
  name: z.string().trim().min(1).max(40),
  theme: ThemeSchema.optional(),
  designs: z.array(DesignFields.refine(validSlots)).max(NATIVE_DESIGN_KINDS.length)
    .refine(list => new Set(list.map(die => die.dieType)).size === list.length),
}).refine(profile => Boolean(profile.theme || profile.designs.length));
export type NativeDiceProfile = z.infer<typeof ProfileSchema>;
const ProfilesSchema = z.array(ProfileSchema).max(MAX_DICE_PROFILES);
const LibrarySchema = z.strictObject({
  theme: ThemeSchema.optional(),
  designs: z.array(DesignSchema).max(MAX_NATIVE_DESIGNS).refine(list => new Set(list.map(die => die.id)).size === list.length),
  equipped: z.partialRecord(KindSchema, Id),
});
const LinkSchema = z.record(CustomDieDenominationSchema, Id);
type Library = z.infer<typeof LibrarySchema>;
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;

export interface NativeDiceLibrary {
  theme(): DiceTheme | undefined;
  setTheme(theme?: DiceTheme): void;
  resetEquipment(): void;
  profiles(): readonly NativeDiceProfile[];
  snapshotProfile(name: string): void;
  importProfile(text: string): void;
  applyProfile(name: string): void;
  removeProfile(name: string): void;
  list(): readonly NativeDieDesign[];
  save(design: Omit<NativeDieDesign, 'id'> & { id?: string }): NativeDieDesign;
  remove(id: string): void;
  equipped(kind: NativeDesignKind): string | undefined;
  equip(kind: NativeDesignKind, id: string | null): void;
  getCampaignLink(denomination: string): string | undefined;
  linkCampaign(denomination: string, type: string, id: string | null): Promise<void>;
  styleFor(kind: NativeDesignKind, denomination: string | undefined, own: boolean): (DiceStyle & { faces?: FaceArt; model?: DieModel; finish?: DieFinish; rules?: EffectRule[] }) | undefined;
}

/** Only local visual data is portable. Campaign bindings stay on this device. */
export function createNativeDiceLibrary(campaignId: string, playerId: string, storage: StoragePort): NativeDiceLibrary {
  const libraryKey = 'projeto-rpg:native-dice:1:library:' + JSON.stringify([playerId]);
  const linksKey = 'projeto-rpg:native-dice:1:links:' + JSON.stringify([campaignId, playerId]);
  const profilesKey = 'projeto-rpg:native-dice:1:profiles:' + JSON.stringify([playerId]);
  function raw(key: string): unknown {
    try { return JSON.parse(storage.getItem(key) ?? 'null') as unknown; }
    catch { return null; }
  }
  let cached: { text: string; library: Library } | undefined;
  function read(): Library {
    try {
      const text = storage.getItem(libraryKey);
      if (text === null) return { designs: [], equipped: {}, theme: 'celestial' };
      if (text) {
        if (cached?.text === text) return cached.library;
        const library = LibrarySchema.parse(JSON.parse(text) as unknown);
        cached = { text, library };
        return library;
      }
    } catch { /* A missing or unreadable library uses the default appearance. */ }
    return { designs: [], equipped: {} };
  }
  function links(): Record<string, string> {
    const value = LinkSchema.safeParse(raw(linksKey));
    return value.success ? value.data : {};
  }
  function put(library: Library): void {
    const validated = LibrarySchema.parse(library);
    const text = JSON.stringify(validated);
    storage.setItem(libraryKey, text);
    cached = { text, library: validated };
  }
  function profiles(): NativeDiceProfile[] {
    const saved = ProfilesSchema.safeParse(raw(profilesKey));
    return saved.success ? saved.data : [];
  }
  function addProfile(profile: NativeDiceProfile) {
    const list = profiles();
    if (list.length >= MAX_DICE_PROFILES) throw new Error('Limite de perfis atingido.');
    if (list.some(item => item.name.toLowerCase() === profile.name.toLowerCase())) {
      throw new Error('Já existe um perfil com esse nome.');
    }
    storage.setItem(profilesKey, JSON.stringify([...list, profile]));
  }
  return {
    theme() { return read().theme; },
    setTheme(theme) { put({ ...read(), theme }); },
    resetEquipment() { put({ ...read(), theme: 'celestial', equipped: {} }); },
    profiles,
    snapshotProfile(name) {
      const library = read();
      const designs = library.designs.filter(die => library.equipped[die.dieType] === die.id)
        .map(({ name, dieType, style, faces, model, finish, rules }) => ({ name, dieType, style, faces, model, finish, rules }));
      if (!designs.length && !library.theme) throw new Error('Equipe um conjunto ou design antes de salvar o perfil.');
      addProfile(ProfileSchema.parse({ format: 'projeto-rpg/dice-appearance/1', name, designs, theme: library.theme }));
    },
    importProfile(text) {
      if (new TextEncoder().encode(text).length > MAX_PROFILE_BYTES) throw new Error('O perfil excede 2 MB.');
      let parsed: unknown;
      try { parsed = JSON.parse(text) as unknown; }
      catch { throw new Error('Arquivo JSON inválido.'); }
      const profile = ProfileSchema.safeParse(parsed);
      if (!profile.success) throw new Error('Perfil de dados incompatível.');
      addProfile(profile.data);
    },
    removeProfile(name) {
      storage.setItem(profilesKey, JSON.stringify(profiles().filter(profile => profile.name !== name)));
    },
    applyProfile(name) {
      const profile = profiles().find(item => item.name === name);
      if (!profile) throw new Error('Perfil não encontrado.');
      const library: Library = { designs: [...read().designs], equipped: {}, theme: profile.theme };
      for (const design of profile.designs) {
        const previous = library.designs.find(item => item.dieType === design.dieType &&
          item.name === design.name && JSON.stringify(item.style) === JSON.stringify(design.style) &&
          JSON.stringify(item.faces) === JSON.stringify(design.faces) && JSON.stringify(item.model) === JSON.stringify(design.model)
          && JSON.stringify(item.finish) === JSON.stringify(design.finish) && JSON.stringify(item.rules) === JSON.stringify(design.rules));
        const id = previous?.id ?? crypto.randomUUID();
        if (!previous) library.designs.push({ ...design, id });
        library.equipped[design.dieType] = id;
      }
      // A single write applies the entire outfit without mutating any campaign-linked design.
      if (library.designs.length > MAX_NATIVE_DESIGNS) throw new Error('Libere espaço na biblioteca para os designs deste perfil.');
      put(library);
    },
    list() { return read().designs; },
    save(draft) {
      const library = { ...read() };
      const design = DesignSchema.parse({ ...draft, id: draft.id ?? crypto.randomUUID() });
      const previous = library.designs.find(die => die.id === design.id);
      if (previous && previous.dieType !== design.dieType) throw new Error('O tipo de um design salvo não pode mudar.');
      if (!previous && library.designs.length >= MAX_NATIVE_DESIGNS) throw new Error('Limite de designs atingido.');
      library.designs = previous ? library.designs.map(die => die.id === design.id ? design : die) : [...library.designs, design];
      put(library);
      return design;
    },
    remove(id) {
      const library = { ...read() };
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
      const current = read();
      const library = { ...current, equipped: { ...current.equipped } };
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
      const design = library.designs.find(die => die.id === linked && die.dieType === kind)
        ?? (own ? library.designs.find(die => die.id === library.equipped[kind] && die.dieType === kind) : undefined);
      if (design) return { ...design.style, ...(design.faces && { faces: design.faces }), ...(design.model && { model: design.model }),
        ...(design.finish && { finish: design.finish }), ...(design.rules && { rules: design.rules }) };
      if (!own || !library.theme) return undefined;
      const theme = diceThemes[library.theme];
      return { ...theme.style, finish: theme.finish, rules: theme.rules };
    },
  };
}
