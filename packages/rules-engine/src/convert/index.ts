/**
 * Conversores de texto (nota 0148): colar o texto de um bloco (monstro,
 * magia, item...) e ter os dados para revisar no editor. Os mesmos padrões
 * dos importadores do SRD em `srd-source/tools/`, conferidos contra o
 * compêndio pelos testes.
 */
export { type ConvertLookups, convertMonster, type ConvertMonsterOptions, type MonsterConversion } from './monster';
export { parseArea } from './areas';
export { convertSpell, type SpellConversion } from './spell';
export { cleanLines, normalizeText } from './text';
export { type RandomTableConversion, type RandomTableLookups, type TableNames, convertRandomTable } from './random-table';
