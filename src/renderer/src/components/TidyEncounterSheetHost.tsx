import { useEffect, useState } from 'react';
import { TidyEncounterSheet, type TidyEncounterMember } from '../tidy';
import type { EncounterMemberActions } from '../tidy/quadrone/sheets/TidyEncounterSheet';
import type { MonsterBlockView, NpcDefenseView, TableView } from '../../../shared/ipc';
import { EncounterCreatureDropArea } from './EncounterCreatureDropArea';
import { EncounterCombatPanel } from './EncounterCombatPanel';
import { EncounterPlanPanel } from './EncounterPlanPanel';
import { EncounterTreasureTab, type TreasureDrawer } from './EncounterTreasureTab';
import { EncounterDescriptionTab, type EncounterDescriptionDraft } from './EncounterDescriptionTab';
import { buildEncounterData, encounterTokenIds, plannedEncounterMembers } from './tidy-encounter';
import { EncounterManagement, EncounterEditPanel, useEncounterAction } from './EncounterManagement';
import { useInventoryLabels } from './inventory-labels';
import { useParty } from './Encounters';
import { encounterBudget, encounterDifficulty } from 'rules-engine/encounters';
import { groupWealth } from './tidy-group-projection';
import { FormulaSchema } from '../../../shared/protocol';
import { confirmThen } from '../store/confirm';

export function TidyEncounterSheetHost({ view, mapId, onOpenMember, onOpenReference, onClose }: {
  view: TableView; mapId: string; onOpenMember: (tokenId: string) => void; onOpenReference: (monsterId: string, name: string) => void; onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [modelDirty,setDirty] = useState(false);
  const [planDirty,setPlanDirty] = useState(false);
  // Starting live combat elsewhere replaces the planning panel rather than hiding it.
  if(planDirty && view.state.combat) setPlanDirty(false);
  const [treasureDirty,setTreasureDirty] = useState(false);
  const [descriptionDraft,setDescriptionDraft] = useState<EncounterDescriptionDraft|null>(null);
  const [treasureDrawer,setTreasureDrawer] = useState<TreasureDrawer>(null);
  const [transferItem,setTransferItem] = useState<string>();
  const descriptionDirty = descriptionDraft !== null;
  const dirty = modelDirty || planDirty || treasureDirty || descriptionDirty;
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
  const catalogRevision = JSON.stringify([view.state.compendiumPackages?.map(pkg => pkg.revision), Object.values(view.state.content ?? {}).map(record => [record.id, record.revision, record.status])]);
  const [blocks, setBlocks] = useState<ReadonlyMap<string, MonsterBlockView>>(new Map());
  const [maxima, setMaxima] = useState<Record<string, number>>({});
  const [defenseViews, setDefenseViews] = useState<{key:string; catalog:string; armorClasses:Record<string,number>; npcs:Record<string,NpcDefenseView>}>();
  const defenseKey = JSON.stringify(ids.flatMap(id => {
    const token = view.state.tokens[id];
    if (!token) return [];
    return [{ id, character: token.characterId ? view.state.characters[token.characterId] : null, characterId: token.characterId,
      monster: token.monsterId, form: token.form, shift: token.shift, size:token.size, dead:token.dead, underwater:token.underwater, visionFeet:token.visionFeet, visionMode:token.visionMode, visionStatuses:token.visionStatuses, inventory: token.npcInventory, effects: token.spellEffects, conditions: token.conditions }];
  }));
  useEffect(() => {
    let active = true;
    const subjects = JSON.parse(defenseKey) as { id: string; characterId: string | null; monster: string | null }[];
    void Promise.allSettled(subjects.map(async (subject):Promise<{id:string;ac:number;npc?:NpcDefenseView}|null> => {
      if (subject.characterId) {
        const r = await window.vtt.characterSheet(subject.characterId);
        return r.ok && r.value.sheet ? {id:subject.id,ac:r.value.sheet.ac.total} : null;
      }
      if (!subject.monster) return null;
      const r = await window.vtt.npcDefenses(subject.id);
      return r.ok && r.value ? {id:subject.id,ac:r.value.ac,npc:r.value} : null;
    })).then(results => {
      if (active) {
        const rows=results.flatMap(result=>result.status==='fulfilled'&&result.value?[result.value]:[]);
        setDefenseViews({key:defenseKey,catalog:catalogRevision,armorClasses:Object.fromEntries(rows.map(row=>[row.id,row.ac])),npcs:Object.fromEntries(rows.flatMap(row=>row.npc?[[row.id,row.npc]]:[]))});
      }
    });
    return () => { active = false; };
  }, [defenseKey, catalogRevision]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const monsterIds = JSON.parse(monsterKey) as string[];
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
  }, [monsterKey, catalogRevision]);
  useEffect(() => {
    let alive = true;
    void window.vtt.characterHpMaxima().then((result) => {
      if (alive && result.ok) setMaxima(result.value);
    }, () => { if (alive) setMaxima({}); });
    return () => { alive = false; };
  }, [view.rev]);
  const effective=defenseViews?.key===defenseKey&&defenseViews.catalog===catalogRevision?defenseViews:undefined;
  const live = buildEncounterData(view, mapId, blocks, maxima, saved?.tokenIds, effective?.armorClasses, effective?.npcs);
  const combatMembers = buildEncounterData(view, mapId, blocks, maxima, undefined, effective?.armorClasses, effective?.npcs).members;
  const members = planned ? plannedEncounterMembers(selectedVariant, blocks) : live.members;
  const xp = members.reduce((n, m) => n + (m.xpKnown ? m.xp * m.quantity : 0), 0);
  const minimumXp = members.reduce((n, m) => n + (m.xpKnown ? m.xp * (m.minQuantity ?? m.quantity) : 0), 0);
  const complete = partyKnown && members.every(m => m.xpKnown);
  const difficultyLabels = { low: 'Baixa', moderate: 'Moderada', high: 'Alta', beyond: 'Acima de alta', none: '' } as const;
  const difficulty = complete ? difficultyLabels[encounterDifficulty(levels, xp)] : '';
  const budget = { ...encounterBudget(levels), xp, minimumXp, complete };
  const encounter = saved ? { ...live, id: saved.id, name: saved.name, description: saved.description, ...(saved.summary === undefined ? {} : {summary:saved.summary}),
    inventory: saved.inventory.items.map(i => ({ id: i.instanceId, name: label(i), quantity: i.quantity })),
    currency: saved.inventory.currency, supportsTreasure: true, wealth: groupWealth(saved.inventory.currency).value } : live;
  const select = (id: string) => {
    const change = () => { setSelectedId(id); setUnlocked(false); setVariantName(''); setPreviewModel(false); setDirty(false); setPlanDirty(false); setTreasureDirty(false); setDescriptionDraft(null); setTreasureDrawer(null); setTransferItem(undefined); setPortraitError(null); };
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
  const memberActions = (member: TidyEncounterMember): EncounterMemberActions => {
    const actions: EncounterMemberActions = {};
    const canChange = view.info.role === 'gm' && !dirty && !action.busy;
    if (member.planned && saved?.blueprint && selectedVariant && member.plannedRow !== undefined) {
      const row = member.plannedRow;
      const group = selectedVariant.enemies[row];
      const blueprint = saved.blueprint;
      if (!group || group.monsterId !== member.monsterId) return actions;
      actions.open = () => { onOpenReference(group.monsterId, member.name); };
      const reset = (mode: 'roll' | 'average') => {
        confirmThen({ title: mode === 'roll' ? 'Rolar PV individuais de ' + member.name + '?' : 'Aplicar PV médios de ' + member.name + '?',
          detail: mode === 'roll' ? 'O Host resolve as quantidades pendentes e rola os PV de cada criatura. Os resultados serão usados na colocação.' : 'Remove os PV preparados deste grupo. Os novos tokens usarão a média do bloco.',
          action: mode === 'roll' ? 'Rolar' : 'Aplicar média' }, () => {
          void action.run({ kind: 'encounter.blueprint.roll_hp', data: { encounterId: saved.id, expectedRevision: saved.revision, variant: selectedVariant.name, row, mode } });
        });
      };
      if (canChange && member.hpFormula && FormulaSchema.safeParse(member.hpFormula).success && member.quantity > 0) actions.rollHp = () => { reset('roll'); };
      if (canChange && selectedVariant.preparedHp?.some(h => h.row === row)) actions.averageHp = () => { reset('average'); };
      const remaining = selectedVariant.enemies.filter((_, i) => i !== row);
      if (canChange && remaining.some(enemy => enemy.min > 0)) actions.remove = () => {
        confirmThen({ title: 'Retirar ' + member.name + ' do modelo?', detail: 'A composição da variante muda; os PV, quantidades e iniciativas preparados serão recalculados. Os eventos permanecem.', action: 'Retirar grupo', danger: true }, () => {
          void action.run({ kind: 'encounter.blueprint.save', data: { encounterId: saved.id, expectedRevision: saved.revision,
            blueprint: { variants: blueprint.variants.map(v => v.name === selectedVariant.name ? { name: v.name, enemies: remaining, loot: v.loot } : v) } } });
        });
      };
      return actions;
    }
    const token = member.tokenId ? view.state.tokens[member.tokenId] : undefined;
    if (!token) return actions;
    actions.open = () => { onOpenMember(token.id); };
    const { hp, monsterId } = token;
    if (canChange && hp && monsterId && token.characterId === null && token.summon === null && !token.form && !token.shift && !(token.npcDeathSaves && token.dead)) {
      const reset = (mode: 'roll' | 'average') => {
        confirmThen({ title: mode === 'roll' ? 'Rolar PV máximos de ' + token.name + '?' : 'Aplicar PV médios de ' + token.name + '?',
          detail: mode === 'roll' ? 'Usa a fórmula publicada e conserva os PV atuais de uma criatura ferida até o novo máximo.' : 'Restaura os PV atuais à média publicada, preservando PV temporários.',
          action: mode === 'roll' ? 'Rolar' : 'Aplicar média' }, () => {
          void action.run({ kind: 'monster.hp_reset', data: { tokenId: token.id, monsterId, mode, expectedHp: { max: hp.max, damage: hp.damage, temp: hp.temp, ...(hp.tempMax === undefined ? {} : { tempMax: hp.tempMax }) } } });
        });
      };
      if (member.hpFormula && FormulaSchema.safeParse(member.hpFormula).success) actions.rollHp = () => { reset('roll'); };
      actions.averageHp = () => { reset('average'); };
    }
    if (canChange && saved?.tokenIds.includes(token.id)) actions.remove = () => {
      confirmThen({ title: 'Retirar ' + token.name + ' do encontro?', detail: 'O token e o combate no mapa não serão alterados.', action: 'Retirar', danger: true }, () => {
        void action.run({ kind: 'encounter.update', data: { encounterId: saved.id, expectedRevision: saved.revision, name: saved.name, description: saved.description,
          mapId: saved.mapId, tokenIds: saved.tokenIds.filter(id => id !== token.id) } });
      });
    };
    const combatant = view.state.combat?.combatants.find(c => c.tokenId === token.id);
    if (canChange && combatant?.pendingRoll && !combatant.follows) actions.rollInitiative = () => { void action.run({ kind: 'combat.roll', data: { tokenId: token.id } }); };
    return actions;
  };
  return <TidyEncounterSheet floating encounter={{ ...encounter, members, combatMembers, planned, quantitiesRolled: planned && selectedVariant.rolledQuantities !== undefined, budget, difficulty,
      ...(portrait ? { image: portrait } : {}),
      description: encounter.description }} dataWarning={error}
    isGm={view.info.role === 'gm'} unlocked={unlocked} {...(view.info.role === 'gm' ? { onToggleUnlocked: () => { setUnlocked(value => !value); } } : {})}
    onPlaceMembers={() => { setPlacementOpen(true); }}
    onRollQuantities={rollQuantities}
    onChoosePortrait={saved && unlocked && !dirty && !action.busy ? () => { void changePortrait(); } : undefined}
    onRemovePortrait={saved?.image && unlocked && !dirty && !action.busy ? () => { void action.run({ kind: 'encounter.portrait', data: { encounterId: saved.id, expectedRevision: saved.revision, image: null } }); } : undefined}
    portraitError={portraitError} {...(onStartCombat ? { onStartCombat } : {})}
    sidebarPanel={sidebar} navigationPanel={<EncounterManagement view={view} mapId={mapId} selected={saved} select={select} action={action} unlocked={unlocked} onEdit={() => { setUnlocked(true); }} placementOpen={placementOpen} setPlacementOpen={setPlacementOpen} preferredVariant={selectedVariant?.name} dirty={dirty} />} managementPanel={saved ? <EncounterEditPanel key={saved.id} view={view} selected={saved} action={action} onDirty={setDirty} onOpenReference={onOpenReference}
      allowCreatureDrop={unlocked && view.info.role==='gm' && view.state.activeMapId===mapId && !view.state.combat && !planDirty && !treasureDirty && !descriptionDirty} /> : undefined}
    memberDropArea={content=><EncounterCreatureDropArea encounter={saved} preferredVariant={selectedVariant?.name} enabled={view.info.role==='gm' && view.state.activeMapId===mapId && !view.state.combat && !dirty && !unlocked} action={action} onApplied={name=>{setVariantName(name);setPreviewModel(true);}}>{content}</EncounterCreatureDropArea>}
    combatPanel={place => saved && !view.state.combat ? <EncounterPlanPanel key={saved.id + ':' + (planned ? selectedVariant.name : 'placed')} view={view} encounter={saved} variant={planned ? selectedVariant : undefined} members={live.members} plannedMembers={selectedVariant ? plannedEncounterMembers(selectedVariant, blocks) : []} action={action} onDirty={setPlanDirty} onPlaceMembers={place} onOpenMember={onOpenMember} onVariant={changeVariant} blocked={modelDirty || treasureDirty || descriptionDirty} /> : <EncounterCombatPanel key={saved?.id ?? mapId} view={view} mapId={mapId} documentId={encounter.id} candidateTokenIds={saved?.tokenIds} members={[...live.members, ...combatMembers]} action={action} onOpenMember={onOpenMember} onPlaceMembers={place} placeholderSource={saved} placeholderVariant={selectedVariant?.name} plannedMembers={selectedVariant?plannedEncounterMembers(selectedVariant,blocks):[]} onVariant={changeVariant} blocked={dirty} />}
    lootPanel={saved ? <EncounterTreasureTab key={saved.id} encounter={saved} view={view} action={action} blocked={modelDirty || planDirty || descriptionDirty} onDirty={setTreasureDirty} drawer={treasureDrawer} setDrawer={setTreasureDrawer} transferItem={transferItem} setTransferItem={setTransferItem} /> : undefined}
    onOpenRewards={saved ? () => {setTransferItem(undefined);setTreasureDrawer('distribute');} : undefined}
    descriptionPanel={theme => <EncounterDescriptionTab encounter={saved} description={encounter.description ?? ''} summary={saved?.summary ?? ''} theme={theme} draft={descriptionDraft} setDraft={setDescriptionDraft} action={action} blocked={modelDirty || planDirty || treasureDirty} />}
    memberActions={memberActions} onOpenMember={onOpenMember} onClose={() => {if (action.busy) return; if(dirty) confirmThen({title:'Descartar alterações não salvas?',action:'Descartar',danger:true},onClose); else onClose();}} />;
}
