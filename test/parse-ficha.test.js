// Testes de regressão da leitura da ficha. Rode com: npm test
// A ficha abaixo é FICTÍCIA (nenhum dado de cliente), mas reproduz o layout
// do Portal do Servidor e os casos que já causaram erro.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseFicha, parseFichaVinculos, parseRubricLines } from '../utils/parse-ficha.js';

// Monta uma linha no formato da ficha: código, nome, 12 meses, 13ª coluna, total.
function line(code, name, months, col13 = '0,00', total) {
  const values = [...months, col13];
  const sum = total ?? values
    .map((v) => parseFloat(v.replace(/\./g, '').replace(',', '.')))
    .reduce((a, b) => a + b, 0)
    .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${code} ${name}   ${[...values, sum].join('   ')}  `;
}

const twelve = (value) => new Array(12).fill(value);
const onlyMonth = (idx, value, zero = '0,00') => twelve(zero).map((v, i) => (i === idx ? value : v));

const header = (year, ident = '123456-1') => `302 - GOVERNO DO ESTADO   FICHA FINANCEIRA   Ano Comp:   ${year}   Folha:   001  Nome   Identificação   Data de Admissão   CPF   RG (Orgão-UF)   Lotação  FULANO DE TAL   ${ident}   01/03/2010   000.000.000-00   `;

const page2020 = header(2020) + [
  line('119.00', 'ADICIONAL DE INSALUBRIDADE', twelve('100,00'), '0,00', '1.300,00'), // Total errado
  line('126.00', 'SUBSIDIO', twelve('1.000,00')),
  line('126.31', 'SUBSIDIO', onlyMonth(5, '50,00')),
  line('140.00', 'ADICIONAL NOTURNO', twelve('100,00')),
  line('140.34', 'ADICIONAL NOTURNO', onlyMonth(4, '10,50')),
  line('150.00', 'GRATIFICACAO NOTURNA', onlyMonth(0, '20,00')), // não mapeada
  line('200.40', '13. SALARIO', twelve('0,00'), '1.000,00'),
  line('200.67', '13. SALARIO', onlyMonth(11, '197,91')), // logo após a 200.40
  line('200.60', '13. SALARIO', twelve('0,00'), '900,00'), // excluída
].join('') + 'TOTAL DE VANTAGENS   1,00   ' + [
  line('633.40', 'ANTECIPACAO DO 13 SALARIO', twelve('0,00'), '500,00'), // desconto
].join('') + 'TOTAL DE DESCONTOS   1,00   ' + [
  line('140.00', 'ADICIONAL NOTURNO', twelve('40'), '0', '480'),
  line('140.34', 'ADICIONAL NOTURNO', onlyMonth(4, '10', '0'), '0', '10'), // "horas" espelho do valor
].join('');

const page2021 = header(2021) + [
  line('126.00', 'SUBSIDIO', [...new Array(6).fill('1.100,00'), ...new Array(6).fill('0,00')]),
].join('');

const result = parseFicha([page2020, page2021]);

test('lê nome e CPF', () => {
  assert.equal(result.nome, 'FULANO DE TAL');
  assert.equal(result.cpf, '000.000.000-00');
});

test('linha seguida de outra igual não é engolida', () => {
  const codes = parseRubricLines(page2020).map(({ code }) => code);
  assert.ok(codes.includes('200.40'));
  assert.ok(codes.includes('200.67'));
});

test('13º soma 200.40 + 200.67 (pago em dezembro) e exclui 200.60', () => {
  assert.equal(result.anos['2020']['13_salario'], 1197.91);
  assert.deepEqual(result.somadas['2020']['13_salario'], ['200.40', '200.67']);
});

test('subsídio soma as variações do mesmo código-base', () => {
  assert.equal(result.anos['2020'].subsidio[5], 1050);
  assert.equal(result.anos['2020'].subsidio[0], 1000);
});

test('adicional noturno soma 140.00 + 140.34', () => {
  assert.equal(result.anos['2020'].adicional_noturno[4], 110.5);
});

test('horas espelho (140.34) não entram nas horas', () => {
  assert.deepEqual(result.anos['2020'].horas_adicional_noturno, twelve(40));
});

test('descontos com "13" no nome não geram alerta nem entram na soma', () => {
  assert.ok(!result.alertas.some(({ mensagem }) => mensagem.includes('633.40')));
});

test('alertas: conferência, exclusão, não mapeada e ano parcial', () => {
  const tipos = (ano) => result.alertas.filter((a) => a.ano === ano).map((a) => a.tipo).sort();
  assert.deepEqual(tipos('2020'), ['conferencia', 'excluido', 'nao_mapeado']);
  assert.deepEqual(tipos('2021'), ['meses']);
});

test('mesmo ano em duas emissões: usa a mais recente', () => {
  const footer = (date) => `Documento emitido via Portal do Servidor em ${date} por FULANO`;
  const antiga = header(2024) + line('126.00', 'SUBSIDIO', [...new Array(7).fill('1.000,00'), ...new Array(5).fill('0,00')]) + footer('10/08/2024');
  const nova = header(2024) + line('126.00', 'SUBSIDIO', twelve('1.000,00')) + footer('05/02/2026');
  const r = parseFicha([antiga, nova]);
  assert.deepEqual(r.anos['2024'].subsidio, twelve(1000));
  assert.ok(r.alertas.some((a) => a.tipo === 'emissoes' && a.mensagem.includes('05/02/2026')));
  // e a ordem dos arquivos não importa
  assert.deepEqual(parseFicha([nova, antiga]).anos['2024'].subsidio, twelve(1000));
});

test('mesmo código duas vezes com valores diferentes: não soma e avisa', () => {
  const page = header(2023) + line('140.00', 'ADICIONAL NOTURNO', twelve('100,00')) + line('140.00', 'ADICIONAL NOTURNO', twelve('50,00'));
  const r = parseFicha([page]);
  assert.equal(r.anos['2023'].adicional_noturno[0], 100);
  assert.ok(r.alertas.some((a) => a.tipo === 'duplicado'));
});

test('dois vínculos na mesma ficha viram dois cálculos separados', () => {
  const v1 = header(2017, '111111-1') + line('119.00', 'ADICIONAL DE INSALUBRIDADE', twelve('367,97')) + line('140.00', 'ADICIONAL NOTURNO', twelve('371,72'));
  const v1cont = 'Ano Comp:   2017   Folha: 002 ' + line('140.00', 'ADICIONAL NOTURNO', twelve('32'), '0', '384');
  const v2 = header(2017, '222222-2') + line('119.00', 'ADICIONAL DE INSALUBRIDADE', twelve('572,39')) + line('140.00', 'ADICIONAL NOTURNO', twelve('487,36'));
  const r = parseFichaVinculos([v1, v1cont, v2]);

  assert.equal(r.length, 2);
  assert.equal(r[0].identificacao, '111111-1');
  assert.equal(r[0].anos['2017'].insalubridade[0], 367.97);
  assert.equal(r[0].anos['2017'].horas_adicional_noturno[0], 32); // página de continuação
  assert.equal(r[1].identificacao, '222222-2');
  assert.equal(r[1].anos['2017'].insalubridade[0], 572.39);
  assert.ok(r[0].alertas.some((a) => a.tipo === 'vinculos'));
  assert.ok(!r[0].alertas.some((a) => a.tipo === 'duplicado'));
});

test('ficha cadastral é recusada com mensagem clara', () => {
  const cadastral = header(2020).replace('FICHA FINANCEIRA', 'FICHA CADASTRAL') + ' Endereço Telefone Cargo';
  assert.throws(() => parseFichaVinculos([cadastral]), /FICHA CADASTRAL/);
});

test('ficha com um vínculo só não gera alerta de vínculos', () => {
  const r = parseFichaVinculos([page2020, page2021]);
  assert.equal(r.length, 1);
  assert.ok(!r[0].alertas.some((a) => a.tipo === 'vinculos'));
});

test('capa do PDF (sem "Ano Comp") é ignorada e não vira vínculo', () => {
  const r = parseFichaVinculos(['DOC. 06 – FICHAS FINANCEIRAS', page2020, page2021]);
  assert.equal(r.length, 1);
  assert.equal(r[0].identificacao, '123456-1');
  assert.ok(!r[0].alertas.some((a) => a.tipo === 'vinculos'));
});

test('PDF sem nenhuma página de ficha continua dando erro (não some em silêncio)', () => {
  const r = parseFichaVinculos(['DOC. 06 – FICHAS FINANCEIRAS']);
  assert.equal(r.length, 1);
  assert.deepEqual(Object.keys(r[0].anos), []);
});

test('ano sem 13º pago fica com 13º zero', () => {
  assert.equal(result.anos['2021']['13_salario'], 0);
});
