import { useEffect, useMemo, useState } from 'react';
import { TidyEncounterSheet } from '../tidy';
import type { MonsterBlockView, TableView } from '../../../shared/ipc';
import { EncounterCombatPanel } from './EncounterCombatPanel';
import { EncounterPlanPanel } from './EncounterPlanPanel';
import { buildEncounterData, encounterTokenIds, plannedEncounterMembers } from './tidy-encounter';
import { EncounterManagement, EncounterEditPanel, EncounterLoot, useEncounterAction } from './EncounterManagement';
import { useInventoryLabels } from './inventory-labels';
import { useParty } from './Encounters';
import { encounterBudget, encounterDifficulty } from 'rules-engine/encounters';
import { groupWealth } from './tidy-group-projection';
import { confirmThen } from '../store/confirm';

export function TidyEncounterSheetHost({ view, mapId, onOpenMember, onClose }: {
  view: TableView; mapId: string; onOpenMember: (tokenId: string) => void; onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [modelDirty,setDirty] = useState(false);
  const [planDirty,setPlanDirty] = useState(false);
  const dirty = modelDirty || planDirty;
  const [placementOpen, setPlacementOpen] = useState(false);
  const [variantName, setVariantName] = useState('');
  const [previewModel, setPreviewModel] = useState(false);
  const [partyId, setPartyId] = useState('');
  const party = useParty(view.state);
  const groups = Object.values(view.state.groups ?? {});
  const group = groups.find(g => g.id === partyId);
  const partyMembers = group ? group.memberIds : party.characters.map(c => c.id).filter(id => !party.left.includes(id));
  const levels = partyMembers.map(id => party.levels[id]).filter((level): level is number => typeof level === 'number' && level > 0);
  const partyKnown = partyMembers.length > 0 && levels.length === partyMembers.length;
  const selected = view.state.encounters?.[selectedId];
  const saved = selected?.mapId === mapId ? selected : undefined;
  const action = useEncounterAction();
  const label = useInventoryLabels(saved?.inventory.items ?? []);
  const selectedVariant = saved?.blueprint?.variants.find(v => v.name === variantName) ?? saved?.blueprint?.variants[0];
  const planned = !!selectedVariant && (saved?.tokenIds.length === 0 || previewModel);
  const ids = [...new Set([...(saved?.tokenIds ?? []), ...encounterTokenIds(view, mapId)])];
  const monsterKey = JSON.stringify([...new Set([...ids.flatMap((id) => {
    const token = view.state.tokens[id];
    const monster = token?.form?.monsterId ?? token?.monsterId;
    return monster == null ? [] : [monster];
  }), ...(selectedVariant?.enemies.map(row => row.monsterId) ?? [])])].sort());
  const monsterIds = useMemo(() => JSON.parse(monsterKey) as string[], [monsterKey]);
  const [blocks, setBlocks] = useState<ReadonlyMap<string, MonsterBlockView>>(new Map());
  const [maxima, setMaxima] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void Promise.allSettled(monsterIds.map(async (id) => {
      const result = await window.vtt.monsterBlock(id);
      if (!result.ok) throw new Error(result.error.message);
      return [id, result.value] as const;
    })).then((results) => {
      if (!alive) return;
      const pairs = results.flatMap((result) => result.status === 'fulfilled' && result.value[1] !== null ? [result.value as readonly [string, MonsterBlockView]] : []);
      setBlocks(new Map(pairs));
      setError(results.some((result) => result.status === 'rejected' || result.value[1] === null)
        ? 'Alguns blocos do compêndio estão indisponíveis.' : null);
    });
    return () => { alive = false; };
  }, [monsterIds]);
  useEffect(() => {
    let alive = true;
    void window.vtt.characterHpMaxima().then((result) => {
      if (alive && result.ok) setMaxima(result.value);
    }, () => { if (alive) setMaxima({}); });
    return () => { alive = false; };
  }, [view.rev]);
  const live = buildEncounterData(view, mapId, blocks, maxima, saved?.tokenIds);
  const combatMembers = buildEncounterData(view, mapId, blocks, maxima).members;
  const members = planned ? plannedEncounterMembers(selectedVariant, blocks) : live.members;
  const xp = members.reduce((n, m) => n + (m.xpKnown ? m.xp * m.quantity : 0), 0);
  const minimumXp = members.reduce((n, m) => n + (m.xpKnown ? m.xp * (m.minQuantity ?? m.quantity) : 0), 0);
  const complete = partyKnown && members.every(m => m.xpKnown);
  const difficultyLabels = { low: 'Baixa', moderate: 'Moderada', high: 'Alta', beyond: 'Acima de alta', none: '' } as const;
  const difficulty = complete ? difficultyLabels[encounterDifficulty(levels, xp)] : '';
  const budget = { ...encounterBudget(levels), xp, minimumXp, complete };
  const encounter = saved ? { ...live, id: saved.id, name: saved.name, description: saved.description,
    inventory: saved.inventory.items.map(i => ({ id: i.instanceId, name: label(i), quantity: i.quantity })),
    currency: saved.inventory.currency, supportsTreasure: true, wealth: groupWealth(saved.inventory.currency).value } : live;
  const select = (id: string) => {
    const change = () => { setSelectedId(id); setUnlocked(false); setVariantName(''); setPreviewModel(false); setDirty(false); setPlanDirty(false); setPortraitError(null); };
    if (dirty) confirmThen({ title: 'Descartar alterações não salvas?', action: 'Descartar', danger: true }, change);
    else change();
  };
  const changeVariant = (name: string) => {
    const change = () => { setVariantName(name); setPlanDirty(false); };
    if (planDirty) confirmThen({ title: 'Descartar o plano não salvo?', action: 'Descartar', danger: true }, change);
    else change();
  };
  const onStartCombat = !dirty && saved && saved.tokenIds.some(id => { const token = view.state.tokens[id]; return token?.mapId === mapId && !token.dead; }) && !view.state.combat
    ? () => { confirmThen({ title: 'Iniciar o encontro salvo?', detail: 'O Host rola a iniciativa dos tokens vivos.', action: 'Rolar iniciativa' }, () => { void action.run({ kind: 'encounter.start', data: { encounterId: saved.id, expectedRevision: saved.revision } }); }); } : undefined;
  const sidebar = <>
    <section className="encounter-budget-target stack">
      <label>Grupo de referência<select value={group?.id ?? ''} onChange={e => { setPartyId(e.target.value); }}><option value="">Todos os personagens</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      <p className="hint">{partyKnown ? String(levels.length) + ' personagens com nível conhecido' : 'Níveis do grupo incompletos'}</p>
      {selectedVariant && saved?.tokenIds.length !== 0 && <label>Composição<select value={previewModel ? 'model' : 'tokens'} onChange={e => { const next = e.target.value === 'model'; const change = () => { setPreviewModel(next); setPlanDirty(false); }; if (planDirty) confirmThen({ title: 'Descartar o plano não salvo?', action: 'Descartar', danger: true }, change); else change(); }}><option value="tokens">Tokens colocados</option><option value="model">Modelo planejado</option></select></label>}
      {selectedVariant && planned && <label>Variante em prévia<select value={selectedVariant.name} onChange={e => { changeVariant(e.target.value); }}>{saved?.blueprint?.variants.map(v => <option key={v.name}>{v.name}</option>)}</select></label>}
      {planned && selectedVariant.rolledQuantities && <p className="hint" role="status">Quantidades pré-roladas pelo Host. A colocação usará esses valores.</p>}
    </section>

  </>;
  const portrait = saved ? (saved.image ? 'vtt-asset://' + saved.image : undefined) : members.find(member => member.image)?.image;
  const [portraitError, setPortraitError] = useState<string | null>(null);
  const changePortrait = async () => {
    if (!saved || dirty || action.busy) return;
    setPortraitError(null);
    try {
      const picked = await window.vtt.importAsset();
      if (!picked.ok) { setPortraitError(picked.error.message); return; }
      if (!picked.value) return;
      if (!picked.value.mime.startsWith('image/')) { setPortraitError('Selecione uma imagem PNG, JPEG, WebP ou SVG.'); return; }
      await action.run({ kind: 'encounter.portrait', data: { encounterId: saved.id, expectedRevision: saved.revision, image: picked.value.sha256 } });
    } catch (failure) { setPortraitError(String(failure)); }
  };
  const rollQuantities = saved && selectedVariant && !dirty && !action.busy
    ? () => { setPreviewModel(true); void action.run({ kind: 'encounter.blueprint.roll_quantities', data: { encounterId: saved.id, expectedRevision: saved.revision, variant: selectedVariant.name } }); }
    : undefined;
  return <TidyEncounterSheet floating encounter={{ ...encounter, members, combatMembers, planned, quantitiesRolled: planned && selectedVariant.rolledQuantities !== undefined, budget, difficulty,
      ...(portrait ? { image: portrait } : {}),
      description: [encounter.description, error].filter(Boolean).join('\n\n') }}
    isGm={view.info.role === 'gm'} unlocked={unlocked && !!saved} {...(saved ? { onToggleUnlocked: () => { setUnlocked(value => !value); } } : {})}
    onPlaceMembers={() => { setPlacementOpen(true); }}
    onRollQuantities={rollQuantities}
    onChoosePortrait={saved && unlocked && !dirty && !action.busy ? () => { void changePortrait(); } : undefined}
    onRemovePortrait={saved?.image && unlocked && !dirty && !action.busy ? () => { void action.run({ kind: 'encounter.portrait', data: { encounterId: saved.id, expectedRevision: saved.revision, image: null } }); } : undefined}
    portraitError={portraitError} {...(onStartCombat ? { onStartCombat } : {})}
    sidebarPanel={sidebar} navigationPanel={<EncounterManagement view={view} mapId={mapId} selected={saved} select={select} action={action} unlocked={unlocked} onEdit={() => { setUnlocked(true); }} placementOpen={placementOpen} setPlacementOpen={setPlacementOpen} preferredVariant={selectedVariant?.name} dirty={dirty} />} managementPanel={saved ? <EncounterEditPanel key={saved.id} view={view} selected={saved} action={action} onDirty={setDirty} /> : undefined}
    combatPanel={place => saved && !view.state.combat ? <EncounterPlanPanel key={saved.id + ':' + (planned ? selectedVariant.name : 'placed')} view={view} encounter={saved} variant={planned ? selectedVariant : undefined} members={live.members} plannedMembers={selectedVariant ? plannedEncounterMembers(selectedVariant, blocks) : []} action={action} onDirty={setPlanDirty} onPlaceMembers={place} onOpenMember={onOpenMember} onVariant={changeVariant} blocked={modelDirty} /> : <EncounterCombatPanel key={saved?.id ?? mapId} view={view} mapId={mapId} candidateTokenIds={saved?.tokenIds} members={[...live.members, ...combatMembers]} action={action} onOpenMember={onOpenMember} onPlaceMembers={place} />}
    lootPanel={saved ? <EncounterLoot key={saved.id} encounter={saved} view={view} action={action} /> : undefined}
    onOpenMember={onOpenMember} onClose={onClose} />;
}
