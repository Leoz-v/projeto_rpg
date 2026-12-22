import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Role, SessionState } from '../../../shared/protocol';
import { defaultPlayback, type NativeDicePreferences } from '../dice/native/table-preferences';
import { defaultMedia } from '../dice/native/media';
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
import { SettingsWindow } from './SettingsWindow';
import './integrated-dice.css';

const sections = {
  appearance: 'Aparência', playback: 'Movimento e som', personal: 'Dados personalizados', profiles: 'Perfis',
  shared: 'Dados na mesa', actors: 'Dados por personagem', terms: 'Dados da campanha',
  worldLibrary: 'Biblioteca da mesa', roleStyles: 'Estilos da mesa', rollFinishes: 'Cores por rolagem',
  playerFinish: 'Meu acabamento', campaignEffects: 'Efeitos da mesa',
} as const;
type Section = keyof typeof sections;
const groups = [
  { name: 'Minha experiência', items: ['appearance', 'playback', 'personal', 'profiles'] },
  { name: 'Na mesa', items: ['shared', 'playerFinish', 'actors'] },
  { name: 'Campanha', items: ['terms', 'worldLibrary', 'roleStyles', 'rollFinishes', 'campaignEffects'] },
] as const;
const icons = {
  appearance: 'lightbulb', playback: 'gear', personal: 'cubes', profiles: 'list',
  shared: 'map', playerFinish: 'crown', actors: 'users', terms: 'plus',
  worldLibrary: 'grid', roleStyles: 'area', rollFinishes: 'crosshairs', campaignEffects: 'cloud',
} as const;

export function IntegratedDice({ state, playerId, role, open, onClose, preferences }: {
  preferences: NativeDicePreferences;
  state: SessionState; playerId: string; role: Role; open: boolean; onClose: () => void;
}) {
  const content = useRef<HTMLDivElement>(null);
  const [section, setSection] = useState<Section>('appearance');
  const [reset, setReset] = useState<'idle' | 'confirm' | 'busy' | 'done' | 'failed'>('idle');
  const [version, setVersion] = useState(0);
  const media = useSyncExternalStore(preferences.subscribePlayback, preferences.getMedia);
  const library = useMemo(() => createNativeDiceLibrary(state.campaign.id, playerId, localStorage), [state.campaign.id, playerId]);
  const isGm = role === 'gm';
  const access = state.sharedDiceAccess ?? 'everyone';
  const canUseTray = isGm || access === 'everyone';
  const dice = (state.sharedDice ?? []).map(die => ({ ...die, editable: canUseTray && (isGm || die.ownerId === playerId) }));
  const pending = state.pendingTrayRolls?.find(roll => roll.authorId === playerId);

  async function restore() {
    setReset('busy');
    try {
      library.resetEquipment();
      preferences.setPlayback(defaultPlayback);
      preferences.setMedia(defaultMedia);
      await preferences.setInteractive('table');
      setVersion(value => value + 1);
      setReset('done');
    } catch { setReset('failed'); }
  }

  const close = () => { setReset('idle'); onClose(); };

  return <SettingsWindow title="Dados 3D" icon="cubes" navigationLabel="Configurações dos dados" className="vtt-dsn-dialog"
    open={open} onClose={close} section={section} onSection={setSection} sections={sections} icons={icons} groups={groups}
    scope={groups[0].items.some(id => id === section) ? 'Só para mim' : 'Compartilhado'} contentRef={content} contentVersion={version}
    headerActions={<button className="secondary" type="button" disabled={reset === 'busy'} onClick={() => {
      content.current?.scrollTo(0, 0); setReset('confirm');
    }}>Restaurar padrões</button>}
    notice={reset !== 'idle' && <div className="vtt-settings-notice" role="status">
      {reset === 'confirm' ? <>
        <p>Restaurar som, movimento, bandeja e preferências pessoais? O conjunto Céu astral será equipado para este jogador em todas as campanhas. Seus designs, perfis, vínculos e configurações da mesa serão mantidos.</p>
        <button type="button" onClick={() => { void restore(); }}>Confirmar restauração</button>{' '}
        <button type="button" className="secondary" onClick={() => { setReset('idle'); }}>Cancelar</button>
      </> : reset === 'busy' ? 'Restaurando…' : <>
        {reset === 'done' ? 'Padrões restaurados.' : 'Não foi possível restaurar todas as preferências.'}{' '}
        <button type="button" className="secondary" onClick={() => { setReset('idle'); }}>OK</button>
      </>}
    </div>}>
    {open && section === 'appearance' && <NativeDiceAppearancePanel terms={state.customDiceTerms ?? []} library={library} media={media} preferences={preferences} />}
    {open && section === 'playback' && <NativeDicePlaybackPanel preferences={preferences} library={library} />}
    {open && section === 'personal' && <NativeDiceDesignPanel library={library} media={media} />}
    {open && section === 'profiles' && <NativeDiceProfiles library={library} media={media} />}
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
  </SettingsWindow>;
}
