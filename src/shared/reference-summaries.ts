import type { CreatureType, WeaponMastery } from 'rules-engine/schemas';

// Resumos próprios em pt-BR do SRD 5.2.1 (CC BY 4.0) para leitura rápida na ficha.
// São apenas referência textual, não regras executáveis. Ver a atribuição de SRD do app.
export const MASTERY_SUMMARIES: Record<WeaponMastery, string> = {
  cleave: 'Ao acertar com ataque corpo a corpo, você pode fazer um segundo ataque contra outra criatura a até 5 ft do alvo e ao seu alcance; sem adicionar seu modificador de atributo ao dano se for positivo (1 vez por turno).',
  graze: 'Se o ataque errar, você ainda causa dano do mesmo tipo da arma igual ao modificador do atributo usado no ataque (se positivo).',
  nick: 'O ataque extra da propriedade Leve pode ser feito como parte da ação Atacar, em vez de gastar sua Ação Bônus (1 vez por turno).',
  push: 'Ao acertar uma criatura Grande ou menor, você pode empurrá-la até 10 ft em linha reta para longe de você.',
  sap: 'Ao acertar, o alvo tem Desvantagem na próxima jogada de ataque que fizer antes do início do seu próximo turno.',
  slow: 'Ao acertar e causar dano, reduz o Deslocamento do alvo em 10 ft até o início do seu próximo turno (não acumula com outro Slow).',
  topple: 'Ao acertar, você pode forçar o alvo a fazer uma salvaguarda de Constituição (CD 8 + modificador de ataque + proficiência); se falhar, fica Caído.',
  vex: 'Ao acertar e causar dano, você tem Vantagem na próxima jogada de ataque contra esse alvo antes do fim do seu próximo turno.',
};

export const CREATURE_TYPE_SUMMARIES: Record<CreatureType, string> = {
  aberration: 'Seres estranhos à ordem natural, frequentemente ligados ao Reino Distante ou a poderes psíquicos.',
  beast: 'Animais não humanoides e criaturas naturais da ecologia comum do mundo.',
  celestial: 'Seres nativos dos Planos Superiores, tipicamente ligados ao bem, à luz ou à ordem divina.',
  construct: 'Criaturas artificiais criadas por magia ou engenharia, como golens e autômatos.',
  dragon: 'Répteis antigos e poderosos de grande porte, geralmente ligados à magia inata e sopros elementais.',
  elemental: 'Seres compostos de matéria ou energia pura dos Planos Elementais (ar, terra, fogo ou água).',
  fey: 'Criaturas mágicas ligadas à Faéria e às forças caprichosas da natureza.',
  fiend: 'Entidades malignas nativas dos Planos Inferiores, como demônios e diabos.',
  giant: 'Criaturas colossais de forma humanoide, ancestrais e de grande força física.',
  humanoid: 'Povos bípedes dotados de cultura e civilização, incluindo a maioria das espécies jogáveis.',
  monstrosity: 'Criaturas antinaturais que não pertencem a outros tipos, muitas vezes nascidas de maldições ou experimentos.',
  ooze: 'Criaturas amorfas e gelatinosas, geralmente encontradas em masmorras e ambientes subterrâneos.',
  plant: 'Criaturas vegetais animadas ou fungos conscientes, distintas da flora comum.',
  undead: 'Criaturas que já estiveram vivas e foram animadas por energia necromântica ou maldições.',
};
