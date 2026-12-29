// Adaptação de Particles (React Bits). A capa usa a distribuição com semente
// e anima a subida em CSS para dispensar um contexto WebGL no lobby.
const seeded = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const random = seeded(20);
const embers = Array.from({ length: 76 }, () => ({
  left: `${random() * 100}%`,
  top: `${18 + random() * 73}%`,
  width: 1 + 3 * random() ** 3,
  opacity: 0.35 + random() * 0.65,
  animationDuration: `${4 + random() * 4}s`,
  animationDelay: `-${random() * 8}s`,
}));

export function Embers() {
  return (
    <div className="cover-embers" aria-hidden="true">
      {embers.map((style, index) => <span key={index} style={style} />)}
    </div>
  );
}
