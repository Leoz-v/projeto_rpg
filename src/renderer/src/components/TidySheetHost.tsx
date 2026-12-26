import { removableSpellGrant } from './character-spell-grants';
import { featureActivityAvailable, spellRowAvailable, wildShapeAvailable } from './sheet-availability';
import { useMemo, useState } from 'react';
import { NpcAdvancedFields, NpcGearField, NpcEffectField } from './content/NpcAdvancedFields';
import type { NpcDefinitionEdit } from '../tidy/quadrone/components/NpcDefinitionFields';
import type { Creature } from 'rules-engine/schemas';
import type { DerivedSheet, InventoryLine } from 'rules-engine';
import '../tidy/css/foundry-bridge.css';
import {
  createWindowVttBridge,
  tidy5eProjetoRpgApi,
  TidyCharacterSheet,
  TidyNpcSheet,
  type RollState as TidyRollState,
  type TidyHostSlots,
  type TidyCharacterContext,
  type InventoryLine as TidyInventoryLine,
} from '../tidy';
import type { CharacterSheetView, TableView } from '../../../shared/ipc';
import { publishedContent, MAX_ADJUSTMENTS, type Intent, type SessionCharacter, type Token, type SheetRollTarget, type NpcRollTarget } from '../../../shared/protocol';
import { AbilityScoresEditor } from './AbilityScoresEditor';
import { AdjustmentEditor, Adjustments, NewAdjustment } from './Adjustments';
import type { CharacterSettingsMode } from './tidy-settings-choices';
import { BuildPanel, type ProgressionRequest } from './BuildPanel';
import { NpcSpellTargetOptions, CastSpellForm } from './Casting';
import { SpellCatalogPanel } from './SpellCatalogPanel';
import { ConcentrationControl } from './Concentration';
import { ConditionsControl } from './Conditions';
import { ActorEffectsPanel } from './ActorEffectsPanel';
import { actorEffectFavoriteEntries, effectPreferenceKey, resolveEffectSource } from './actor-effect-presentation';
import { NpcDraftEffectsTable } from './content/NpcDraftEffectsTable';
import { npcDeclaredEffects } from './npc-declared-effects';
import { buildActiveEffects, buildCharacterActiveEffects } from './active-effects-model';
import { combatantOptions } from '../canvas/conditions';
import { DeathSavesPanel } from './DeathSaves';
import { FeatureUses } from './FeatureUses';
import { HeldInspiration } from './Inspiration';
import { Inventory } from './Inventory';
import { ContainerManager } from './ContainerManager';
import { EncumbranceRuleControl } from './EncumbranceRuleControl';
import { TidyInventoryItemSheet } from './TidyInventoryItemSheet';
import { ItemChargesControl } from './ItemCharges';
import { ItemUseForm } from './ItemUse';
import { ResourcesControl } from './Resources';
import { HitDiceControl } from './Rest';
import { SaveEffectForm } from './SaveEffect';
import { RollToolbar, choiceRiders, useRoller } from './SheetRolls';
import { useManualSheetThrow } from './ManualSheetThrow';
import { SpellSlotsControl } from './SpellSlots';
import { WizardPreparationControl } from './WizardPreparationControl';
import { toTidyIntentResult } from './tidy-intent';
import { getTableViewerRole, sendIntent } from '../store/table';
import { toTidyNpcToken } from './tidy-token';
import { NpcInventoryPanel } from './NpcInventoryPanel';
import { CharacterActorTransfers } from './ActorTransferPanel';
import { MonsterActionControls } from './MonsterActions';
import { MultiattackForm, multiattackRows } from './Multiattack';
import { FormControl, TokenForm, TokenShiftControls, tokenShiftOptions, useTokenShiftBlock } from './Forms';
import { useNpcDefenseView } from './use-npc-defense-view';
import { createNpcPortraitActions } from './npc-portrait';

// A versão atual do Tidy entende os três resultados do protocolo. Preservamos
// o estado pendente e consultamos o papel atual da mesa, não o da última ficha aberta.
// O processo main continua validando toda Intent com Zod.
tidy5eProjetoRpgApi.setHostBridge({
  ...createWindowVttBridge(),
  getViewerRole: getTableViewerRole,
  sendIntent: async (intent) => toTidyIntentResult(await window.vtt.sendIntent(intent as Intent)),
});

/**
 * Conecta `TidyCharacterSheet` (do pacote `tidy5e-sheet`) aos painéis nativos
 * e ao `useRoller` do `projeto_rpg`, sem duplicar código do Tidy neste repositório.
 */
export function TidyCharacterSheetHost({
  view,
  characterId,
  floating = false,
  onClose,
}: {
  view: TableView;
  characterId: string;
  floating?: boolean;
  onClose: () => void;
}) {
  const catalogRevision = useMemo(() => JSON.stringify([publishedContent(view.state.content).map(record=>[record.id,record.revision]), view.state.compendiumPackages?.map(pkg=>pkg.revision)]), [view.state.content, view.state.compendiumPackages]);
  const manual = useManualSheetThrow();
  const rolls = useRoller(characterId, manual.prepare);

  const rollState = useMemo<TidyRollState>(
    () => ({
      roller: {
        roll: (target) => {
          rolls.roller.roll(target);
        },
        // One-shot declaration preserves the host's selected visibility and uses its existing roller.
        ...{ rollWithMode: (target: SheetRollTarget, mode: 'normal' | 'advantage' | 'disadvantage') => { rolls.roller.roll(target, mode); } },
        attack: (attack) => {
          rolls.roller.attack(attack as unknown as DerivedSheet['attacks'][number]);
        },
        attackManual: (attack) => { rolls.roller.attackManual?.(attack as unknown as DerivedSheet['attacks'][number]); },
        rollManual: (target) => {
          manual.prepare({
            characterId, target, visibility: rolls.secret ? 'gm' : 'public',
            ...(rolls.declared === 'advantage' ? { advantage: true } : {}),
            ...(rolls.declared === 'disadvantage' ? { disadvantage: true } : {}),
          }, { onRolled: () => { rolls.setDeclared('normal'); } });
        },
        damageManual: (instanceId, critical, name) => { rolls.roller.damageManual?.(instanceId, critical, name); },
        damage: (instanceId, critical) => {
          rolls.roller.damage(instanceId, critical);
        },
      },
      error: rolls.error,
    }),
    [characterId, manual, rolls],
  );

  const slots = useMemo<TidyHostSlots>(() => {
    const record = view.state.characters[characterId];
    return {
      abilityScoresEditor: ({ isGm, onDone }) =>
        record ? (
          <AbilityScoresEditor
            key={record.baseScores?.method ?? 'none'}
            character={record}
            isGm={isGm}
            onDone={onDone}
          />
        ) : null,

      rollToolbar: ({ ctx, targets }) => {
        const sheet = ctx.sheet as unknown as DerivedSheet;
        return (
          <RollToolbar
            state={rolls}
            hasVersatile={sheet.attacks.some((a) => a.versatileDice !== undefined)}
            targets={[...targets]}
            riders={choiceRiders(sheet)}
            damageTypes={[...new Set(sheet.attacks.flatMap((a) => a.damageTypes ?? []))]}
            masterySwap={sheet.masterySwap}
          />
        );
      },

      deathSavesPanel: ({ ctx, currentHp, inCombat }) => {
        const character = ctx.character as unknown as SessionCharacter;
        return (
          <DeathSavesPanel
            characterId={character.id}
            state={character.deathSaves}
            currentHp={currentHp}
            canRoll={ctx.roller !== undefined}
            inCombat={inCombat}
            isGm={ctx.isGm}
            onRoll={() => {
              rolls.roller.roll({ kind: 'death_save' });
            }}
          />
        );
      },

      hitDiceControl: ({ ctx }) => {
        const character = ctx.character as unknown as SessionCharacter;
        const sheet = ctx.sheet as unknown as DerivedSheet;
        return (
          <HitDiceControl
            character={character}
            hitDice={sheet.hitDice}
            state={view.state}
            canEdit={ctx.canEdit}
            prepareManual={manual.prepare}
            fixedMaximum={sheet.hitDieHealing.maximum}
          />
        );
      },

      resourcesControl: ({ ctx }) => {
        const character = ctx.character as unknown as SessionCharacter;
        const sheet = ctx.sheet as unknown as DerivedSheet;
        return (
          <ResourcesControl
            character={character}
            resources={sheet.resources}
            canEdit={ctx.canEdit}
          />
        );
      },

      heldInspiration: ({ ctx }) => {
        const character = ctx.character as unknown as SessionCharacter;
        return <HeldInspiration character={character} canEdit={ctx.canEdit} />;
      },

      featureUses: ({ ctx }) => {
        const character = ctx.character as unknown as SessionCharacter;
        const sheet = ctx.sheet as unknown as DerivedSheet;
        return <FeatureUses character={character} sheet={sheet} state={view.state} />;
      },

      featureActivityAvailable: (ctx, id) => featureActivityAvailable(ctx.sheet as unknown as DerivedSheet,
        ctx.character as unknown as SessionCharacter, view.state, id, (ctx.sheetView as unknown as CharacterSheetView).inventoryDetails),
      wildShapeAvailable: ctx => wildShapeAvailable(ctx.sheet as unknown as DerivedSheet, ctx.character as unknown as SessionCharacter),
      spellRowAvailable: (ctx, row) => spellRowAvailable(
        ctx.sheet as unknown as DerivedSheet,
        ctx.character as unknown as SessionCharacter,
        row,
        (ctx.sheetView as unknown as CharacterSheetView).spellDetails,
      ),

      featureActivityOptions: ({ ctx, activityIds, wildShape }) => {
        if (!ctx.canEdit) return null;
        const character = ctx.character as unknown as SessionCharacter;
        const sheet = ctx.sheet as unknown as DerivedSheet;
        return wildShape
          ? <FormControl character={character} sheet={sheet} state={view.state} />
          : <FeatureUses key={JSON.stringify(activityIds)} character={character} sheet={sheet} state={view.state} onlyIds={activityIds} />;
      },
      canOpenWildShape: (ctx) => {
        const sheet = ctx.sheet as unknown as DerivedSheet;
        const character = ctx.character as unknown as SessionCharacter;
        return sheet.knownForms.length > 0 || character.form?.sourceName === 'Wild Shape';
      },

      saveEffectForm: ({ ctx, targets }) => {
        const sheet = ctx.sheet as unknown as DerivedSheet;
        return (
          <SaveEffectForm
            title="Magia ou efeito com salvaguarda"
            defaultDc={sheet.spellcasting.classes[0]?.saveDc.total}
            targets={[...targets]}
          />
        );
      },

      inventoryDrawer: ({ ctx }) => {
        const character = ctx.character as unknown as SessionCharacter;
        const sheet = ctx.sheet as unknown as DerivedSheet;
        return (
          <Inventory
            character={character}
            sheet={sheet}
            state={view.state}
            canEdit={ctx.canEdit}
            isGm={ctx.isGm}
            scope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}
            artwork={Object.fromEntries(Object.entries((ctx.sheetView as unknown as CharacterSheetView).inventoryDetails ?? {}).flatMap(([id, detail]) => detail.image ? [[id, detail.image]] : []))}
            inheritCharacterTheme
            renderItemSheet={(line, onClose) => <TidyInventoryItemSheet ctx={ctx} line={line} onClose={onClose} />}
          />
        );
      },

      inventoryContainers: ({ ctx }: { ctx: TidyCharacterContext }) => (<>
        {ctx.isGm && <EncumbranceRuleControl character={ctx.character as unknown as SessionCharacter} />}
        {ctx.isGm && ctx.canEdit && <CharacterActorTransfers key={ctx.character.id} characterId={ctx.character.id} view={view} />}
        <ContainerManager inheritCharacterTheme character={ctx.character as unknown as SessionCharacter}
          sheet={ctx.sheet as unknown as DerivedSheet} state={view.state} canEdit={ctx.canEdit} isGm={ctx.isGm}
          scope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }} />
      </>),

      inventoryItemSheet: ({ ctx, line, onClose }: { ctx: TidyCharacterContext; line: TidyInventoryLine; onClose: () => void }) =>
        <TidyInventoryItemSheet ctx={ctx} line={line} onClose={onClose} />,

      itemChargesControl: ({ ctx, line }) => {
        const character = ctx.character as unknown as SessionCharacter;
        const typedLine = line as unknown as InventoryLine;
        return typedLine.charges || typedLine.spells ? (
          <ItemChargesControl
            character={character}
            line={typedLine}
            charges={typedLine.charges}
          />
        ) : null;
      },

      itemUseForm: ({ ctx, line, onDone }) => {
        const character = ctx.character as unknown as SessionCharacter;
        const typedLine = line as unknown as InventoryLine;
        return typedLine.use ? (
          <ItemUseForm
            character={character}
            line={typedLine}
            use={typedLine.use}
            state={view.state}
            onDone={onDone}
          />
        ) : null;
      },

      concentrationControl: ({ ctx }) => {
        const character = ctx.character as unknown as SessionCharacter;
        const sheet = ctx.sheet as unknown as DerivedSheet;
        const { names } = ctx.sheetView;
        return (
          <ConcentrationControl
            characterId={character.id}
            current={character.concentration}
            spells={sheet.spellcasting.concentration.map((id) => ({
              id,
              name: names[id] ?? id,
            }))}
            canEdit={ctx.canEdit}
          />
        );
      },

      spellSlotsControl: ({ ctx }) => {
        const character = ctx.character as unknown as SessionCharacter;
        const sheet = ctx.sheet as unknown as DerivedSheet;
        const wizard = sheet.spellcasting.classes.find(c => c.classId === 'wizard');
        return (
          <>
          <SpellSlotsControl
            character={character}
            spellcasting={sheet.spellcasting}
            canEdit={ctx.canEdit}
            conversion={sheet.slotConversion}
            resources={sheet.resources}
          />
          {ctx.canEdit && wizard && <WizardPreparationControl character={character} wizard={wizard} names={ctx.sheetView.names} isGm={ctx.isGm} inCombat={view.state.combat !== null} />}
          </>
        );
      },

      removableSpellGrant: (ctx, row) => ctx.isGm && ctx.canEdit && ctx.unlocked
        ? removableSpellGrant(ctx.character as unknown as SessionCharacter, (ctx.sheet as unknown as DerivedSheet).spellcasting, row)
        : undefined,
      canGrantSpell: (ctx) => ctx.isGm && ctx.canEdit && ctx.unlocked && ctx.character.adjustments.length < MAX_ADJUSTMENTS,
      spellbookCatalog: ({ ctx, level, mode, onDone }) =>
        <SpellCatalogPanel key={`${ctx.character.id}:${level}:${mode}`} characterId={ctx.character.id} level={level}
          allowGrant={mode === 'grant' && ctx.isGm && ctx.canEdit && ctx.unlocked && ctx.character.adjustments.length < MAX_ADJUSTMENTS} onDone={onDone} />,
      castSpellForm: ({ ctx, spellId, sourceKey, onDone, onCancel, onPendingChange }) => {
        const character = ctx.character as unknown as SessionCharacter;
        const sheet = ctx.sheet as unknown as DerivedSheet;
        return <CastSpellForm key={spellId ?? 'all'} character={character} sheet={sheet} names={ctx.sheetView.names} initialSourceKey={sourceKey} initialPreferPact={sourceKey?.startsWith('spell:class:') && ctx.sheetView.pactClassIds?.includes(sourceKey.split(':')[2] ?? '')} spellDetails={(ctx.sheetView as unknown as CharacterSheetView).spellDetails} onDone={onDone} onCancel={onCancel} onPendingChange={onPendingChange} {...(spellId === undefined ? {} : { initialSpellId: spellId })} />;
      },

      buildPanel: (props) => {
        // Optional renderer-only extension: compatible with older installed Tidy versions.
        const { ctx, progressionRequest, onProgressionRequestHandled, panelActive } = props as typeof props & {
          progressionRequest?: ProgressionRequest;
          onProgressionRequestHandled?: (request: ProgressionRequest) => void;
          panelActive?: boolean;
        };
        const character = ctx.character as unknown as SessionCharacter;
        const sheetView = ctx.sheetView as unknown as CharacterSheetView;
        const sheet = ctx.sheet as unknown as DerivedSheet;
        return (
          <BuildPanel
            record={character}
            view={sheetView}
            sheet={sheet}
            progressionScope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}
            isGm={view.info.role === 'gm'} inCombat={view.state.combat !== null}
            progressionRequest={progressionRequest}
            onProgressionRequestHandled={onProgressionRequestHandled}
            panelActive={panelActive}
            onDetail={(title, text) => {
              ctx.setDetail({ title, text });
            }}
          />
        );
      },

      // Optional slot is structurally compatible with older locked Tidy packages.
      ...{ characterSettings: ({ctx,kind}: {ctx:TidyCharacterContext;kind:CharacterSettingsMode}) => {
        if (!ctx.canEdit || ctx.character.id !== characterId) return null;
        const character = view.state.characters[characterId];
        if (!character || (view.info.role !== 'gm' && character.ownerId !== view.info.playerId)) return null;
        return <>
          <BuildPanel key={kind} record={character} view={ctx.sheetView as unknown as CharacterSheetView} sheet={ctx.sheet as unknown as DerivedSheet}
            progressionScope={{campaignId:view.state.campaign.id,playerId:view.info.playerId}} settingsMode={kind}
            onDetail={(title, text) => { ctx.setDetail({ title, text }); }} />
          {kind === 'traits' && view.info.role === 'gm' && <Adjustments character={character} isGm canEdit />}
        </>;
      }},

      conditionsControl: ({ ctx, combatants }) => {
        const character = ctx.character as unknown as SessionCharacter;
        return (
          <ConditionsControl
            target={{ characterId: character.id }}
            state={character.conditions}
            canEdit={ctx.canEdit}
            combatants={[...combatants]}
          />
        );
      },

      ...{ actorEffectFavorites: ({ ctx }: { ctx: TidyCharacterContext }) => actorEffectFavoriteEntries(buildCharacterActiveEffects(view, ctx.character.id, ctx.sheet as unknown as DerivedSheet)) },
      adjustments: ({ ctx }) => {
        const character = ctx.character as unknown as SessionCharacter;
        return <>
          <ActorEffectsPanel key={effectPreferenceKey(view.state.campaign.id, view.info.playerId, 'character', character.id)} preferenceKey={effectPreferenceKey(view.state.campaign.id, view.info.playerId, 'character', character.id)} groups={buildCharacterActiveEffects(view, character.id, ctx.sheet as unknown as DerivedSheet)} characterLayout canEdit={ctx.canEdit} unlocked={ctx.unlocked} favorites={ctx.favorites} toggleFavorite={ctx.toggleFavorite}
            {...(ctx.isGm && character.adjustments.length < MAX_ADJUSTMENTS ? { renderCreate: (onClose: () => void) => <NewAdjustment characterId={character.id} onDone={onClose} /> } : {})}
            {...(ctx.isGm ? { renderEdit: (adjustmentId: string, onClose: () => void) => {
              const record = view.state.characters[character.id]?.adjustments.find(adjustment => adjustment.id === adjustmentId);
              return record ? <AdjustmentEditor key={record.id} characterId={character.id} initial={record} onDone={onClose} /> : null;
            } } : {})}
            canOpenSource={row => !!resolveEffectSource(row, ctx.sheet.inventory)}
            renderSource={(row, onClose) => {
              const line = resolveEffectSource(row, ctx.sheet.inventory);
              return line ? <TidyInventoryItemSheet key={line.instanceId} ctx={ctx} line={line} onClose={onClose} /> : null;
            }} />
          {((character.conditions.ongoing ?? []).length > 0 || (character.conditions.afflictions ?? []).length > 0 ||
            (character.conditions.repeats ?? []).length > 0 || character.conditions.exhaustionFrom?.dehydration || character.conditions.exhaustionFrom?.malnutrition) &&
            (!ctx.canEdit || view.state.combat === null) && <ConditionsControl target={{ characterId: character.id }} state={character.conditions} canEdit={ctx.canEdit} />}
        </>;
      },
    };
  }, [characterId, manual, rolls, view]);

  return (
    <>
    <TidyCharacterSheet
      view={view}
      catalogRevision={catalogRevision}
      characterId={characterId}
      floating={floating}
      onClose={onClose}
      slots={slots}
      rollState={rollState}
    />
    {manual.panel}
    </>
  );
}

/**
 * Conecta `TidyNpcSheet` (do pacote `tidy5e-sheet`) aos tokens de monstros do `projeto_rpg`.
 */
async function loadNpcSpellCatalog(level: number) {
  const result = await window.vtt.spellCatalog(level);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

async function loadNpcToolCatalog(query: string) {
  const result = await window.vtt.searchItems('tool:' + query);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.flatMap(entry => entry.tool ? [entry.tool] : []);
}

export function TidyNpcSheetHost({
  token,
  view,
  floating = false,
  onClose,
}: {
  token: Token;
  view: TableView;
  floating?: boolean;
  onClose: () => void;
}) {
  const control = view.info.role === 'gm' || token.ownerIds.includes(view.info.playerId);
  // An inventory revision invalidates the resolved mechanical block. Keep only
  // the selected instance/tab outside that transient loading subtree, never stale mechanics.
  const [inspection, setInspection] = useState<{ tokenId: string; instanceId: string; tab: string } | null>(null);
  if (inspection && (!control || inspection.tokenId !== token.id || token.form || token.shift || token.summon !== null ||
    !token.npcInventory?.inventory.items.some(item => item.instanceId === inspection.instanceId))) setInspection(null);
  const { resolved, ...defenses } = useNpcDefenseView(token, control && token.characterId === null, view.state);
  const isGm = view.info.role === 'gm';
  // The owner's explicit edit mode is UI state, not part of the mechanical block.
  // Adding/removing inventory invalidates that block; keep the mode for the same
  // controlled NPC while the Host refreshes it, but clear it on permission loss.
  const ownerEditKey = JSON.stringify([view.state.campaign.id, view.info.playerId, token.id, token.monsterId]);
  const ownerEditAllowed = !isGm && control && token.characterId === null && token.monsterId !== null &&
    !token.form && !token.shift && token.summon === null && view.state.combat === null;
  const [ownerEdit, setOwnerEdit] = useState<string | null>(null);
  if (ownerEdit !== null && (!ownerEditAllowed || ownerEdit !== ownerEditKey)) setOwnerEdit(null);
  const portraitEdit = createNpcPortraitActions(token, view.info.role, () => window.vtt.importAsset(), sendIntent);
  const formEnabled = control && token.characterId === null && token.monsterId !== null;
  const shiftBlock = useTokenShiftBlock(token, formEnabled);
  const { found, swaps } = tokenShiftOptions(token, shiftBlock, isGm);
  const formControls = formEnabled && (token.form || found || swaps.length > 0) ? {
    render: ({ pending, execute }: { pending: boolean; execute: (action: () => Promise<string | null>) => void }) => <>
      <TokenForm token={token} isGm={isGm} pending={pending} execute={execute} onError={() => { /* Shared sheet guard reports errors. */ }} />
      <TokenShiftControls token={token} block={shiftBlock} isGm={isGm} pending={pending} execute={execute} onError={() => { /* Shared sheet guard reports errors. */ }} />
    </>,
  } : undefined;
  const onNpcRoll = control && token.characterId === null && resolved ? (
    request: { target: NpcRollTarget; mode: 'normal' | 'advantage' | 'disadvantage'; visibility: 'public' | 'gm' },
  ) => sendIntent({ kind: 'roll.npc_d20', data: {
    tokenId: token.id, target: request.target, visibility: request.visibility,
    ...(request.mode === 'advantage' ? { advantage: true } : request.mode === 'disadvantage' ? { disadvantage: true } : {}),
  } }) : undefined;
  const combatEnabled = control && token.characterId === null && !!resolved && token.mapId === view.state.activeMapId;
  const targets = Object.values(view.state.tokens).filter(target => target.mapId === token.mapId && target.id !== token.id);
  const block = resolved?.block;
  const sourceRevision = Object.values(view.state.content ?? {}).find(record => record.kind === 'creature' && record.status === 'published' && record.definition.id === token.monsterId)?.revision ?? null;
  const definitionEdit: NpcDefinitionEdit | undefined = isGm && block && token.characterId === null && token.monsterId !== null && !token.form && !token.shift && !token.summon ? {
    definition: block.creature,
    sourceKey: JSON.stringify([token.monsterId, sourceRevision]),
    available: view.state.combat === null && Object.keys(view.state.pendingAttacks).length === 0 && Object.keys(view.state.pendingSaves).length === 0 && defenses.effectiveDefensesStatus === undefined,
    save: async (definition: Creature) => {
      const result = await window.vtt.sendIntent({ kind: 'monster.edit_variant', data: { tokenId: token.id, expectedMonsterId: token.monsterId ?? '', expectedRevision: sourceRevision, definition } });
      if (!result.ok) return result.error.message;
      if (result.value.status === 'rejected') return result.value.message;
      return result.value.status === 'applied' ? null : 'Aguardando confirmação do Host.';
    },
    renderGear: (draft, index, change, disabled) => <NpcGearField view={view} tokenId={token.id} draft={draft} index={index} change={change} disabled={disabled} />,
    renderAdvanced: (draft: Creature, change: (next: Creature) => void, disabled, theme, controls, initialFeature) => <NpcAdvancedFields view={view} tokenId={token.id} draft={draft} change={change} disabled={disabled} theme={theme} controls={controls} initialFeature={initialFeature} />,
  } : undefined;
  const actions = resolved?.actions ?? [];
  const compound = block ? multiattackRows(block.creature.actions) : [];
  const combatActions = combatEnabled ? {
    actionIds: [...new Set([...actions.map(action => action.id), ...compound.map(action => action.id)])],
    render: ({ actionId, pending, legendaryExhausted, execute }: {
      actionId: string; pending: boolean; legendaryExhausted: boolean;
      execute: (action: () => Promise<string | null>) => void;
    }) => {
      const multiattack = compound.find(action => action.id === actionId);
      if (block && multiattack) {
        return <MultiattackForm key={actionId} token={token} block={block} action={multiattack}
          data={multiattack.multiattack} description={multiattack.description} targets={targets}
          pending={pending || legendaryExhausted} execute={execute} requireExplicitTarget
          onError={() => { /* Shared Tidy execute reports errors. */ }} />;
      }
      return <MonsterActionControls key={actionId} tokenId={token.id} uses={token.uses}
        targets={targets} actions={actions.filter(action => action.id === actionId)}
        pending={pending} legendaryExhausted={legendaryExhausted} execute={execute}
        requireExplicitTarget onError={() => { /* Shared Tidy execute reports errors. SummonForm owns its errors. */ }} />;
    },
  } : undefined;
  return (
    <TidyNpcSheet
      inCombat={view.state.combat !== null} tokenInCombat={view.state.combat?.combatants.some(c => c.tokenId === token.id) === true}
      key={token.id}
      {...defenses}
      {...{ combatActions, formControls, onNpcRoll, resolvedBlockKey: resolved?.key, formLabel: resolved?.formLabel,
        blockStatus: defenses.effectiveDefensesStatus }}
      {...(resolved ? { block: resolved.block } : (control && token.characterId === null && token.monsterId !== null) || token.form || token.shift ? { block: null } : {})}
      definitionEdit={definitionEdit}
      portraitEdit={portraitEdit}
      loadSpellCatalog={loadNpcSpellCatalog}
      loadToolCatalog={loadNpcToolCatalog}
      renderSpellTargets={combatEnabled ? request => <NpcSpellTargetOptions tokenId={token.id} {...request} /> : undefined}
      createSpellScroll={control && token.characterId === null && token.monsterId !== null && !token.summon && !token.form && !token.shift ? entry => {
        const level = entry.presentation?.level;
        if (level === undefined || level < 0 || level > 9) return Promise.resolve('Círculo do compêndio indisponível.');
        return sendIntent({ kind: 'npc.inventory', data: { tokenId: token.id, expectedRevision: token.npcInventory?.revision ?? 0,
          action: { kind: 'add', itemId: 'spell_scroll', variantId: level === 0 ? 'cantrip' : 'level_' + String(level), spellId: entry.spellId, quantity: 1 } } });
      } : undefined}
      token={toTidyNpcToken(token)}
      conditionTokens={view.state.tokens}
      {...{ npcBiography: control && token.characterId === null && token.monsterId !== null ? token.npcBiography ?? {} : undefined }}
      {...{ canControlToken: view.info.role === 'gm' || token.ownerIds.includes(view.info.playerId), inventoryPanel: token.characterId === null && token.monsterId !== null && token.summon === null && (view.info.role === 'gm' || token.ownerIds.includes(view.info.playerId)) ? options => <NpcInventoryPanel key={token.id} token={token} view={view} creature={block?.creature}
        inspection={inspection?.tokenId === token.id ? inspection : null}
        ownerEditing={ownerEditAllowed && ownerEdit === ownerEditKey}
        onOwnerEditingChange={editing => { setOwnerEdit(editing && ownerEditAllowed ? ownerEditKey : null); }}
        onInspect={id => { setInspection(id === null ? null : { tokenId: token.id, instanceId: id, tab: 'description' }); }}
        onInspectTab={tab => { setInspection(current => current?.tokenId === token.id ? { ...current, tab } : current); }} {...options} /> : null }}
      {...{ actorEffectsPanel: token.characterId === null ? ({ draft, change, disabled, unlocked, active, theme }) => {
        const groups = buildActiveEffects(view, token);
        const declared = !draft && block ? npcDeclaredEffects(block.creature).map(entry => entry.row) : [];
        return <>
        {draft && <NpcDraftEffectsTable draft={draft} change={change} disabled={disabled} sheetId={token.id} theme={theme}
          renderEditor={index => <NpcEffectField view={view} tokenId={token.id} draft={draft} index={index} change={change} disabled={disabled} />} />}
        {unlocked && <p className="hint">Efeitos atuais da instância; encerramento e remoção são operações imediatas do Host.</p>}
        <ActorEffectsPanel key={effectPreferenceKey(view.state.campaign.id, view.info.playerId, 'token', token.id)} preferenceKey={effectPreferenceKey(view.state.campaign.id, view.info.playerId, 'token', token.id)} groups={{ ...groups, passive: [...declared, ...groups.passive] }} canEdit={control && active} unlocked={unlocked && !disabled} characterLayout />
        {(view.state.combat !== null || (token.conditions.ongoing ?? []).length > 0 || (token.conditions.afflictions ?? []).length > 0 ||
          (token.conditions.repeats ?? []).length > 0 || token.conditions.exhaustionFrom?.dehydration || token.conditions.exhaustionFrom?.malnutrition) &&
          <div className="tidy5e-embedded-panel"><ConditionsControl target={{ tokenId: token.id }} state={token.conditions} canEdit={control && active} combatants={combatantOptions(view.state)} /></div>}
      </>;
      } : null }}
      isGm={view.info.role === 'gm'}
      persistenceScope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}
      floating={floating}
      onClose={onClose}
    />
  );
}
