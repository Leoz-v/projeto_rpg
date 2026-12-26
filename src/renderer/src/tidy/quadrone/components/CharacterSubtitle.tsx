import { TooltipButton } from '../tooltips/TooltipButton';
import { Fragment, type ReactNode } from 'react';
import type { Stat } from '../host-api';
import type { TidyClassSubtitleEntry, TidySpeedSenseEntry } from '../types';

interface CharacterSubtitleProps {
  speeds: readonly TidySpeedSenseEntry[];
  senses: readonly TidySpeedSenseEntry[];
  size: string | null;
  species: string | null;
  alignment: string;
  classes: readonly TidyClassSubtitleEntry[];
  basicTheme: boolean;
  inspectSpeed?: (label: string, stat: Stat) => void;
}

function measureLabel(entry: TidySpeedSenseEntry) {
  return <>
    <span className="color-text-gold font-label-medium">{entry.label}</span>{' '}
    <span className="color-text-default font-data-medium">{entry.value}</span>{' '}
    <span className="color-text-lighter font-label-medium">{entry.units}</span>
  </>;
}

/** React counterpart to CharacterSubtitle.svelte. Keep secondary movement in
 * the traits/sidebar projection rather than crowding the header with it. */
export function CharacterSubtitle({
  speeds, senses, size, species, alignment, classes, basicTheme, inspectSpeed,
}: CharacterSubtitleProps) {
  const walking = speeds.find(entry => entry.key === 'walk');
  const orderedSpeeds = speeds.filter(entry => entry.value > 0).toSorted((left, right) =>
    Number(right.key === 'walk') - Number(left.key === 'walk') || right.value - left.value);
  const primary = orderedSpeeds.length ? orderedSpeeds.slice(0, 2) : walking ? [walking] : [];
  const sortedSenses = senses.filter(entry => entry.value > 0).toSorted((left, right) =>
    Number(right.key === 'darkvision') - Number(left.key === 'darkvision') || right.value - left.value);
  const segments: { key: string; className: string; breakpoint?: string; content: ReactNode }[] = [];

  for (const speed of primary) {
    const { stat } = speed;
    segments.push({ key: 'speed:' + speed.key, className: 'speed main-speed',
      content: inspectSpeed && stat ? (
        <TooltipButton type="button" className="unbutton" title="Ver origem do deslocamento"
          onClick={() => inspectSpeed(speed.label, stat)}>{measureLabel(speed)}</TooltipButton>
      ) : measureLabel(speed) });
  }

  for (const sense of sortedSenses) {
    segments.push({ key: 'sense:' + sense.key, className: sense.key === 'darkvision' ? 'sense main-sense' : 'sense secondary-sense',
      breakpoint: 'hide-under-600', content: measureLabel(sense) });
  }

  const addLabel = (key: string, value: string, breakpoint?: string) => {
    segments.push({ key, className: key, ...(breakpoint ? { breakpoint } : {}),
      content: <span className="font-label-medium color-text-gold">{value}</span> });
  };
  if (size && !basicTheme) addLabel('size', size);
  if (species) addLabel('species', species, 'hide-under-600');
  if (alignment && !basicTheme) addLabel('alignment', alignment, orderedSpeeds.length > 2 ? 'hide-under-600' : 'hide-under-700');

  for (const entry of classes) {
    segments.push({ key: 'class:' + entry.classId, className: 'class', content: <>
      <span className="color-text-gold font-label-medium">{entry.name}</span>{' '}
      <span className="color-text-default font-data-medium">{entry.levels}</span>
      {entry.spellcasting && <>
        {' '}<span className="color-text-lighter font-label-medium dc">{entry.spellcasting.ability} CD</span>{' '}
        <span className="color-text-default font-data-medium">{entry.spellcasting.dc}</span>
      </>}
    </> });
  }

  return (
    <div className="actor-details-subtitle-row" data-tidy-sheet-part="actor-details-row">
      <div className="actor-subtitle flexrow" data-tidy-sheet-part="subtitle-row">
        {segments.map(({ key, className, breakpoint, content }, index) => (
          <Fragment key={key}>
            <span className={breakpoint ? className + ' ' + breakpoint : className}>{content}</span>
            {index < segments.length - 1 && <div className={breakpoint ? 'divider-dot ' + breakpoint : 'divider-dot'} aria-hidden="true" />}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
