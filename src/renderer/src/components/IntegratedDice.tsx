import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Role, SessionState } from '../../../shared/protocol';
import type { NativeDicePreferences } from '../dice/native/table-preferences';
import { NativeDicePlaybackPanel } from './NativeDicePlaybackPanel';
import { NativeDiceAppearancePanel } from './NativeDiceAppearancePanel';
import { NativeDiceDesignPanel } from './NativeDiceDesignPanel';
import { NativeDiceProfiles } from './NativeDiceProfiles';
import { createNativeDiceLibrary } from '../dice/native/design-library';
import { ActorDicePanel } from './ActorDicePanel';
import { CustomDiceTermsPanel } from './CustomDiceTermsPanel';
import { DiceRoleStylesPanel } from './DiceRoleStylesPanel';
import { DiceRollEffectsPanel } from './DiceRollEffectsPanel';
import { DiceRollFinishesPanel } from './DiceRollFinishesPanel';
import { PlayerDiceFinishPanel } from './PlayerDiceFinishPanel';
import { SharedDicePanel } from './SharedDicePanel';
import { WorldDiceDesignPanel } from './WorldDiceDesignPanel';
import './integrated-dice.css';

const sections = {
  appearance: 'Aparência', playback: 'Movimento e som', personal: 'Dados personalizados', profiles: 'Perfis',
  shared: 'Dados na mesa', actors: 'Dados por personagem', terms: 'Dados da campanha',
  worldLibrary: 'Biblioteca da mesa', roleStyles: 'Estilos da mesa', rollFinishes: 'Cores por rolagem',
  playerFinish: 'Meu acabamento', campaignEffects: 'Efeitos da mesa',
} as const;
type Section = keyof typeof sections;
const sectionIds = Object.keys(sections) as Section[];

export function IntegratedDice({ state, playerId, role, open, onClose, preferences }: {
  preferences: NativeDicePreferences;
  state: SessionState; playerId: string; role: Role; open: boolean; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [section, setSection] = useState<Section>('shared');
  const media = useSyncExternalStore(preferences.subscribePlayback, preferences.getMedia);
  const library = useMemo(() => createNativeDiceLibrary(state.campaign.id, playerId, localStorage), [state.campaign.id, playerId]);
  const isGm = role === 'gm';
  const access = state.sharedDiceAccess ?? 'everyone';
  const canUseTray = isGm || access === 'everyone';
  const dice = (state.sharedDice ?? []).map(die => ({ ...die, editable: canUseTray && (isGm || die.ownerId === playerId) }));
  const pending = state.pendingTrayRolls?.find(roll => roll.authorId === playerId);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);

  return <dialog ref={dialog} className="vtt-dsn-dialog" aria-label="Dados 3D" onClose={onClose}>
    <header><h2>Dados 3D</h2><button type="button" onClick={onClose}>Fechar</button></header>
    <p className="hint">O Host resolve os resultados. A bandeja anima as faces registradas.</p>
    <div className="vtt-dsn-nav" role="group" aria-label="Configurações dos dados">
      {sectionIds.map(id => <button key={id} type="button" aria-pressed={id === section} onClick={() => { setSection(id); }}>{sections[id]}</button>)}
    </div>
    {open && section === 'appearance' && <NativeDiceAppearancePanel terms={state.customDiceTerms ?? []} library={library} media={media} preferences={preferences} />}
    {open && section === 'playback' && <NativeDicePlaybackPanel preferences={preferences} />}
    {open && section === 'personal' && <NativeDiceDesignPanel library={library} media={media} />}
    {open && section === 'profiles' && <NativeDiceProfiles library={library} />}
    {section === 'shared' && <SharedDicePanel key={String(canUseTray)} dice={dice} pending={pending} profile={preferences} access={access}
      policy={state.interactiveDicePolicy ?? 'opt_in'} defaultFinish={state.sharedDiceDefaultFinish ?? 'midnight'}
      defaultEffect={state.sharedDiceDefaultEffect ?? 'none'} isGm={isGm} ownerName={id => state.players[id]?.displayName ?? 'Jogador'} />}
    {section === 'actors' && <ActorDicePanel state={state} playerId={playerId} isGm={isGm} />}
    {section === 'worldLibrary' && <WorldDiceDesignPanel designs={state.worldDiceDesigns ?? []} isGm={isGm} />}
    {section === 'terms' && <CustomDiceTermsPanel terms={state.customDiceTerms ?? []} isGm={isGm} library={library} />}
    {section === 'roleStyles' && <DiceRoleStylesPanel styles={state.diceRoleStyles ?? {}} isGm={isGm} />}
    {section === 'rollFinishes' && <DiceRollFinishesPanel finishes={state.diceRollFinishes ?? {}} isGm={isGm} />}
    {section === 'playerFinish' && <PlayerDiceFinishPanel finish={state.players[playerId]?.sharedRollFinish} />}
    {section === 'campaignEffects' && <DiceRollEffectsPanel effects={state.diceRollEffects ?? {}} isGm={isGm} />}
  </dialog>;
}
