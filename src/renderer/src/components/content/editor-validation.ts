import type { z } from 'zod';
import { fieldLabel, valueLabel } from './labels';

const number = (value: number | bigint) => value.toLocaleString('pt-BR');
const expected: Readonly<Record<string, string>> = {
  string: 'um texto', number: 'um número', int: 'um número inteiro',
  boolean: 'Sim ou Não', array: 'uma lista', object: 'um conjunto de campos',
  tuple: 'uma lista de tamanho fixo', record: 'um conjunto de valores', null: 'nenhum valor',
};

/** Somente a validação do editor: não altera mensagens globais, schemas, dados ou protocolo. */
export const editorErrorMap: z.core.$ZodErrorMap = issue => {
  switch (issue.code) {
    case 'invalid_type':
      return issue.input === undefined ? 'Campo obrigatório.' : 'Informe ' + (expected[issue.expected] ?? 'um valor válido') + '.';
    case 'invalid_value':
      return 'Escolha ' + (issue.values.length === 1 ? 'a opção: ' : 'uma das opções: ') + issue.values.map(valueLabel).join(', ') + '.';
    case 'too_small':
    case 'too_big': {
      const min = issue.code === 'too_small';
      const limit = number(min ? issue.minimum : issue.maximum);
      if (issue.origin === 'string' || issue.origin === 'array') {
        const unit = issue.origin === 'string' ? 'caracteres' : 'itens';
        return 'Informe ' + (issue.exact ? 'exatamente ' : min ? 'pelo menos ' : 'no máximo ') + limit + ' ' + unit + '.';
      }
      return 'O valor deve ser ' + (issue.exact ? 'igual a ' : min ? 'maior ' : 'menor ') + (!issue.exact && issue.inclusive ? 'ou igual a ' : !issue.exact ? 'que ' : '') + limit + '.';
    }
    case 'invalid_format': {
      const field = issue.path?.at(-1);
      if (field === 'dice' || field === 'formula' || field === 'versatileDice' || field === 'regainDice' || field === 'damageDice') return 'Use uma fórmula de dados válida (por exemplo, 2d6).';
      if (issue.format === 'uuid') return 'Identificador UUID inválido.';
      return 'Formato inválido. Confira o valor informado.';
    }
    case 'not_multiple_of': return 'O número deve ser múltiplo de ' + number(issue.divisor) + '.';
    case 'unrecognized_keys': return 'Campos não reconhecidos: ' + issue.keys.map(fieldLabel).join(', ') + '.';
    case 'invalid_union':
      return 'Confira o tipo escolhido e os campos obrigatórios.';
    case 'invalid_key': return 'Chave inválida.';
    case 'invalid_element': return 'Item inválido.';
    default: return 'Valor inválido. Confira as regras deste campo.';
  }
};

const CUSTOM_MESSAGES: Readonly<Record<string, string>> = {
  'rollBonus só (e sempre) no gatilho roll': 'O bônus na rolagem é obrigatório no gatilho Rolagem e não se aplica aos demais gatilhos.',
  'no gatilho roll, só rollBonus': 'O gatilho Rolagem aceita apenas o bônus na rolagem.',
  'untilNextTurn só com acBonus': 'A duração até o próximo turno exige um bônus na CA.',
  'range só (e sempre) em ally_hit e roll': 'O alcance é obrigatório apenas nos gatilhos Aliado atingido e Rolagem.',
  'replaces só com count': 'Uma magia substituta exige uma quantidade de conjurações.',
  'effects e until juntos': 'Informe os efeitos e sua duração juntos.',
  'immunity exige exatamente um entre damageType e condition': 'A imunidade exige um tipo de dano ou uma condição, mas não ambos.',
  'properties só vale para as categorias simple e martial': 'As propriedades só se aplicam às categorias de armas simples e marciais.',
  'magicalDarkness só vale para darkvision': 'Escuridão mágica só se aplica à visão no escuro.',
  'base_override exige pelo menos um campo': 'A alteração de arma exige pelo menos um campo.',
  'level ou perUse': 'Escolha o nível ou a quantidade por uso, mas não ambos.',
  'pact ou levels': 'Escolha espaços de pacto ou círculos de magia, mas não ambos.',
  'dice só no uso que soma um dado, e nele é obrigatório': 'Informe dados apenas quando o uso soma um dado; nesse caso são obrigatórios.',
  'hit só em jogadas de ataque': 'Acerto só se aplica a jogadas de ataque.',
  'succeed só em salvaguardas': 'Sucesso só se aplica a salvaguardas.',
  'resource ou charges (exatamente um)': 'Escolha um recurso ou cargas, mas não ambos.',
  'reduce ou strikeBack': 'Informe redução de dano ou contra-ataque.',
  'dice em todo uso, menos no que rola de novo': 'Informe dados em todos os usos, exceto ao rolar novamente.',
  'advantage só no uso que rola de novo': 'Vantagem só é permitida quando se rola novamente.',
  'dice e damageType juntos': 'Informe os dados e o tipo de dano juntos.',
  'sem dano, o note é obrigatório': 'Sem dano, a observação é obrigatória.',
  'effects só (e sempre) na aura passiva': 'Os efeitos são obrigatórios apenas na aura passiva.',
  'feet ou perLevel': 'Informe a distância ou o valor por nível.',
  'reflectOn cabe no dado': 'O valor necessário para refletir deve caber no dado.',
  'condition_ward: from ou magical': 'A proteção contra condições exige uma origem ou a opção de efeito mágico.',
  'bonus ou bonusFrom': 'Escolha um bônus fixo ou sua origem, mas não ambos.',
  'versatileDice exige (e é exigido por) versatile': 'A propriedade Versátil e os dados de dano com duas mãos devem ser informados juntos.',
  'range exige (e é exigido por) range ou thrown': 'Informe o alcance apenas se a arma tiver a propriedade Alcance ou Arremesso; nesses casos ele é obrigatório.',
  'ammunition exige (e é exigido por) a propriedade ammunition': 'A munição e a propriedade Munição devem ser informadas juntas.',
  'maxCharges menor que charges': 'O máximo de cargas deve ser maior que o custo em cargas.',
  'activation attuned exige (e é exigida por) attunement': 'A ativação Sintonizado exige sintonização e vice-versa.',
  'minLevel maior que maxLevel': 'O nível mínimo é maior que o máximo.',
  'repeat: at ou onDamage': 'Para repetir, informe o momento ou a opção Ao sofrer dano.',
  'hp só (e sempre) no revive': 'Informe os pontos de vida somente ao reviver; nesse caso são obrigatórios.',
  'Counterspell requer conjuração de reação instantânea de 3º círculo, sem partes adicionais': 'Contramágica requer conjuração de reação instantânea de 3º círculo, sem partes adicionais.',
};

/** Mensagens específicas vêm do motor e têm prioridade sobre o mapa do Zod. */
export function localizedIssues(issues: readonly z.core.$ZodIssue[]): z.core.$ZodIssue[] {
  return issues.map(issue => ({
    ...issue,
    message: Object.hasOwn(CUSTOM_MESSAGES, issue.message) ? CUSTOM_MESSAGES[issue.message] ?? issue.message : issue.message,
  }));
}
