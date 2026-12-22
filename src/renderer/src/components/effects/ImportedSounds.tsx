import { MAX_SOUND_SECONDS, type MapEffects } from '../../../../shared/map-effect';
import { mixSound } from '../../canvas/effect-presets';
import { decodeImported, fxAudio } from '../../canvas/fx-sound';
import { confirmAction } from '../../store/confirm';
import { sendIntent } from '../../store/table';
import { Icon } from '../Icon';

/** The audio files of the campaign (note 0290). They travel to the players by their hash, like the images. */
export function ImportedSounds({ sounds, busy, onSend, onError }: {
  sounds: MapEffects['sounds']; busy: boolean; onSend: (work: () => Promise<string | null>) => Promise<boolean>; onError: (message: string | null) => void;
}) {
  const add = async () => {
    const picked = await window.vtt.importSound();
    if (!picked.ok) { onError(picked.error.message); return; }
    const file = picked.value;
    if (!file) return;
    await onSend(async () => {
      // Only the browser knows whether it can play the file, and for how long.
      const seconds = await decodeImported(file.sha256).then((buffer) => buffer.duration, () => 0);
      if (seconds === 0) return 'Não foi possível ler este áudio. Tente exportá-lo de novo em MP3, OGG ou WAV.';
      if (seconds > MAX_SOUND_SECONDS) return `O som tem ${Math.ceil(seconds)} segundos; o máximo é ${MAX_SOUND_SECONDS}.`;
      return sendIntent({ kind: 'effect_sound.add', data: { sha256: file.sha256, name: file.name } });
    });
  };
  const remove = async (sha256: string, name: string) => {
    if (await confirmAction({ title: `Tirar o som ${name} da campanha?`, action: 'Tirar', danger: true })) await onSend(() => sendIntent({ kind: 'effect_sound.remove', data: { sha256 } }));
  };
  return <fieldset>
    <legend>Sons importados</legend>
    <button type="button" className="secondary" disabled={busy} onClick={() => { void add(); }}><Icon name="plus" /> Importar som</button>
    <p className="hint">MP3, OGG, WAV ou FLAC, com até {MAX_SOUND_SECONDS} segundos e 8 MiB. Depois de importado, ele aparece nas listas de som acima.</p>
    {Object.keys(sounds).length > 0 && <ul className="effect-list">
      {Object.entries(sounds).map(([sha, { name }]) => <li key={sha}>
        <span>{name}</span>
        <button type="button" className="secondary" aria-label={`Ouvir ${name}`} onClick={() => { fxAudio.play({ moment: 'hit', element: 'steel', sound: { ...mixSound(''), source: `asset:${sha}` } }); }}><Icon name="play" /></button>
        <button type="button" className="secondary" aria-label={`Tirar ${name}`} disabled={busy} onClick={() => { void remove(sha, name); }}><Icon name="xmark" /></button>
      </li>)}
    </ul>}
  </fieldset>;
}
