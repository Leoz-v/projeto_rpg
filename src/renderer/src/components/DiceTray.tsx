import { Icon } from './Icon';
import { useState } from 'react';

// Silhueta e arestas de cada dado. O valor continua como texto legível pelo Chromium.
const dice = [
  [4, 'M20 3 38 35H2Z M2 35 20 30 38 35'],
  [6, 'M5 8 11 3H36V29L31 36H5Z M5 8H31V36M31 8 36 3'],
  [8, 'M20 2 37 18 20 38 3 18Z M3 18 20 10 37 18M3 18 20 30 37 18'],
  [10, 'M20 2 38 21 20 38 2 21Z M2 21 8 25 20 32 32 25 38 21M8 25 20 2 32 25'],
  [12, 'M20 2 36 12 33 31 20 38 7 31 4 12Z M20 9 31 17 27 29H13L9 17Z M20 2V9M4 12 9 17M36 12 31 17M13 29 7 31M33 31 27 29'],
  [20, 'M20 2 37 11V29L20 38 3 29V11Z M3 11H37L20 38Z M20 2 3 29H37Z'],
  [100, 'M20 2 38 21 20 38 2 21Z M2 21 9 11 31 11 38 21M2 21 11 29H29L38 21'],
] as const;

export function DiceTray({ busy, onRoll }: { busy: boolean; onRoll: (command: string) => void }) {
  const [secret, setSecret] = useState(false);
  const [count, setCount] = useState(1);
  const [custom, setCustom] = useState('');
  const sides = /^\d{1,3}$/u.test(custom) && Number(custom) >= 1 && Number(custom) <= 100 ? Number(custom) : null;
  const roll = (die: number) => { onRoll(`${secret ? '/gr' : '/r'} ${count}d${die}`); };
  const customLabel = sides === null ? 'Digite de 1 a 100 lados' : `Rolar ${count > 1 ? count : ''}d${sides} ${secret ? 'em segredo' : 'em público'}`;
  const visibility = secret ? 'em segredo' : 'em público';
  return (
    <div className="dice-tray" role="group" aria-label="Rolagem rápida">
      <div className="roll-settings">
        <button type="button" disabled={busy || count === 1} aria-label="Remover dado" onClick={() => { setCount(count - 1); }}>−</button>
        <output aria-label="Quantidade de dados">{count}×</output>
        <button type="button" disabled={busy || count === 100} aria-label="Adicionar dado" onClick={() => { setCount(count + 1); }}>+</button>
        <form className="custom-die" onSubmit={(event) => {
          event.preventDefault();
          if (sides !== null && !busy) roll(sides);
        }}>
          <span aria-hidden>d</span>
          <input type="text" inputMode="numeric" maxLength={3} value={custom} placeholder="1–100" title="Dado de qualquer tamanho, de 1 a 100 lados"
            aria-label="Lados do dado, de 1 a 100" aria-invalid={custom !== '' && sides === null} onChange={(event) => { setCustom(event.target.value.trim()); }} />
          <button type="submit" disabled={busy || sides === null} aria-label={customLabel} title={customLabel}><Icon name="dice-d20" /></button>
        </form>
        <button type="button" aria-pressed={secret} disabled={busy} onClick={() => { setSecret(!secret); }}
          title={secret ? 'Só você e o mestre veem a rolagem rápida' : 'Todos veem a rolagem rápida'}>
          <Icon name={secret ? 'lock' : 'users'} /> {secret ? 'Secreta' : 'Pública'}
        </button>
      </div>
      {dice.map(([die, shape]) => {
        const label = `Rolar ${count > 1 ? count : ''}d${die} ${visibility}`;
        return (
          <button className="polyhedron" key={die} type="button" disabled={busy} aria-label={label} title={label}
            onClick={() => { roll(die); }}>
            <svg aria-hidden viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round">
              <path d={shape} />
              <text x="20" y={die === 4 ? 28 : 25} textAnchor="middle" stroke="var(--panel)" strokeWidth="3" paintOrder="stroke" fill="var(--text)">{die}</text>
            </svg>
          </button>
        );
      })}
    </div>
  );
}
