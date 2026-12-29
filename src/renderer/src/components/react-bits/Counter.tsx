import { useState } from 'react';
import './Counter.css';

// React Bits Counter adaptado aos PV inteiros. Cada casa decimal precisa
// apenas do algarismo anterior e do atual, sem percorrer valores intermediários.
export function Counter({ value }: { value: number }) {
  const [roll, setRoll] = useState({ from: value, to: value });
  if (value !== roll.to) {
    setRoll({ from: roll.to, to: value });
  }

  const previous = String(roll.from);
  const digits = String(value);
  return (
    <span className="hp-counter" data-direction={value > roll.from ? 'up' : 'down'}>
      {Array.from(digits, (digit, index) => {
        const place = digits.length - index - 1;
        const before = previous.at(-1 - place);
        return (
          <span className="hp-counter-digit" key={place}>
            <span className="hp-counter-strip" key={digit}>
              {before !== digit && before !== undefined && <span aria-hidden="true" data-previous={before} />}
              {digit}
            </span>
          </span>
        );
      })}
    </span>
  );
}
