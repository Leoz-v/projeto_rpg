import { Icon } from './Icon';

/** Usa o veredito do Host. Texto e símbolo também diferenciam os resultados sem cor. */
export function RollOutcome({ success, children }: { success: boolean; children?: string }) {
  return (
    <span className={success ? 'roll-outcome hit-tag' : 'roll-outcome miss-tag'}>
      <Icon name={success ? 'check' : 'xmark'} />
      {children ?? (success ? 'sucesso' : 'falha')}
    </span>
  );
}
