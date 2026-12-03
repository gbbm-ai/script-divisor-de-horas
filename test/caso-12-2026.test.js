// Caso de referência da v1.5.0: servidora da Saúde, divisor 150, planilha
// gerada em 12/2026, fichas de 2020 a 2025. Valores FICTÍCIOS (ver
// test/fixtures): mesma estrutura do caso conferido à mão, com outros números.
// Os esperados foram calculados pela regra e revistos. Desde a decisão de 02/12/2026 os meses
// prescritos (antes de 12/2021) ficam no cálculo, só sinalizados.
// As fórmulas da planilha são refeitas aqui em JS.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseFicha } from '../utils/parse-ficha.js';
import {
  annualYears,
  buildPeriod,
  competencia,
  filtrarPeloPeriodo,
  inicioDaPrescricao,
  mesesTrabalhados,
  ultimoDiaDoMes,
} from '../services/periodo.js';
import {
  TABS,
  YEAR_ROW_BUILDERS,
  buildPrescricaoMarks,
  buildTercoFill,
  diferencaFormula,
} from '../services/annotations.js';
import { LINHAS } from './fixtures/caso-saude-12-2026.js';

const header = (year) => `302 - GOVERNO DO ESTADO DE ALAGOAS   FICHA FINANCEIRA   Ano Comp:   ${year}   Folha:   001  Nome   Identificação   Data de Admissão   CPF   RG (Orgão-UF)   Lotação  FULANA DE TAL   123456-1   01/03/2010   000.000.000-00   `;

// As linhas ficam coladas como no PDF real ("...515,32  200.40 13. SALARIO ...").
const pages = Object.entries(LINHAS).map(([year, lines]) => header(year)
  + lines.map(([code, name, values]) => `${code} ${name}   ${values.split(' ').join('   ')}`).join('  '));

const ficha = parseFicha(pages);
const geradoEm = new Date(2026, 11, 2); // 02/12/2026
const period = buildPeriod({ anos: ficha.anos, geradoEm, divisor: 150, percentual: 0.5 });
const { firstYear, lastYear } = annualYears(period, ficha.anos);
const rowOfYear = (year) => year - firstYear + 2;

const r2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const byRow = (row) => period.months.find((m) => m.row === row);
const label = (m) => competencia(m);

test('regra 1: começa na ficha; prescritos (antes de 12/2021) ficam e são marcados', () => {
  assert.deepEqual(inicioDaPrescricao(geradoEm), { year: 2021, month: 11 });
  assert.deepEqual(period.prescricao, { year: 2021, month: 11 });
  assert.equal(label(period.months[0]), '01/2020');
  const prescritos = period.months.filter((m) => m.prescrito);
  assert.equal(prescritos.length, 23); // 01/2020 a 11/2021
  assert.equal(label(prescritos[prescritos.length - 1]), '11/2021');
  assert.equal(period.fichaComecaDepois, false);
});

test('regra 2: termina em 04/2024 (devido = pago); 29 linhas não prescritas', () => {
  assert.equal(period.months.length, 52);
  assert.equal(period.months.filter((m) => !m.prescrito).length, 29);
  assert.equal(period.corrigido, true);
  assert.equal(label(period.fim), '04/2024');
  // 03/2022 ficou zerado por falta de horas e não encerrou o período.
  const mar22 = period.months.find((m) => m.year === 2022 && m.month === 2);
  assert.equal(mar22.horas, 0);
  // 06/2024 tem diferença de novo (retroativo), mas não reabre.
  assert.ok(!period.months.some((m) => m.year === 2024 && m.month > 3));
});

test('aba 2: 04/2022 e 04/2024', () => {
  const abr22 = period.months.find((m) => m.year === 2022 && m.month === 3);
  assert.equal(r2(abr22.devido), 742.78);
  assert.equal(abr22.pago, 1068.91); // 140.00 + 140.30
  assert.equal(Math.max(0, r2(abr22.devido - abr22.pago)), 0);

  const last = period.months[period.months.length - 1];
  assert.equal(r2(last.devido), 894.11);
  assert.equal(last.pago, 894.11);
});

test('regra 3: fórmulas de diferença nunca negativas', () => {
  assert.equal(diferencaFormula(7), '=MAX(0;H7-I7)');
  assert.equal(YEAR_ROW_BUILDERS[TABS.gratificacao](2022, 3)[7], '=MAX(0;G3-B3)');
  assert.equal(YEAR_ROW_BUILDERS[TABS.terco](2022, 3)[10], '=MAX(0;J3-C3)');
});

test('regra 4: abas anuais de 2020 a 2023 (nada de 2024)', () => {
  assert.equal(firstYear, 2020);
  assert.equal(lastYear, 2023);
});

test('regra 5: 13º pago soma 200.xx e 79.xx (não a 200.60)', () => {
  assert.equal(ficha.anos[2021]['13_salario'], 5062.76);
  assert.equal(ficha.anos[2022]['13_salario'], 6542.3); // 200.40 5.386,51 + 79.40 1.155,79
  assert.deepEqual(ficha.somadas[2022]['13_salario'], ['79.40', '200.40']);
  assert.equal(ficha.anos[2023]['13_salario'], 6992.92);
  // 2024: 200.40 + 79.40 + 79.60; a 200.60 fica de fora.
  assert.equal(ficha.anos[2024]['13_salario'], r2(6342.3 + 1483.19 + 167.22));
  assert.ok(ficha.excluidos[2024].some(({ code }) => code === '200.60'));
});

// Aba 3, refeita a partir do que o script grava.
const gratificacao = (year) => {
  const row = rowOfYear(year);
  const cells = YEAR_ROW_BUILDERS[TABS.gratificacao](year, row, {
    decimo: ficha.anos[year]['13_salario'],
    meses: mesesTrabalhados(year, ficha.anos, ficha.composicao),
  });
  const pago = cells[1];
  const total = period.months.filter((m) => m.year === year).reduce((acc, m) => acc + m.devido, 0);
  const meses = cells[3];
  const reflexo = total / meses;
  const semReflexo = period.months.find((m) => m.year === year && m.month === 11).remuneracao;
  const devido = reflexo + semReflexo;
  return [pago, total, meses, reflexo, semReflexo, devido, Math.max(0, devido - pago)].map((v, i) => (i === 2 ? v : r2(v)));
};

test('aba 3 (13º): 2021 inteiro (prescrito em parte), 2022 e 2023', () => {
  // 2021 entra com os 12 meses de noturno (prescritos inclusive).
  assert.deepEqual(gratificacao(2021), [5062.76, 6658.32, 12, 554.86, 4608.61, 5163.47, 100.71]);
  assert.deepEqual(gratificacao(2022), [6542.3, 7493.8, 12, 624.48, 6015.59, 6640.07, 97.77]);
  assert.deepEqual(gratificacao(2023), [6992.92, 9449.93, 12, 787.49, 6363.89, 7151.38, 158.46]);
});

// Aba 4, refeita a partir das fórmulas que o script grava.
const terco = buildTercoFill({ anos: ficha.anos, months: period.months, rowOfYear, firstYear, lastYear });
const tercoDoAno = (year) => {
  const { cells } = terco.values.find(({ row }) => row === rowOfYear(year));
  const [, start, end] = cells.D.match(/H(\d+):H(\d+)/).map(Number);
  const fer = Number(cells.G.match(/F(\d+)/)[1]);
  const pago = period.months.filter((m) => m.year === year).reduce((acc, m) => acc + m.ferias, 0);
  let considerada = 0;
  for (let row = start; row <= end; row++) considerada += byRow(row).devido;
  const reflexo = considerada / cells.E;
  const utilizada = byRow(fer).remuneracao;
  const semReflexo = utilizada / 3;
  const devido = reflexo + semReflexo;
  return [pago, considerada, cells.E, reflexo, utilizada, semReflexo, devido, Math.max(0, devido - pago)]
    .map((v, i) => (i === 2 ? v : r2(v)));
};

test('aba 4 (férias): 2022 com 12 meses (06/2021 a 05/2022); 2023 desde as férias anteriores', () => {
  // Com os prescritos no cálculo, a janela de 2022 não para mais em 12/2021.
  assert.deepEqual(tercoDoAno(2022), [2063.07, 6892.99, 12, 574.42, 5570.83, 1856.94, 2431.36, 368.29]);
  assert.deepEqual(tercoDoAno(2023), [2272.33, 8393.8, 11, 763.07, 6015.59, 2005.2, 2768.27, 495.94]);
});

test('aba 4: férias de 2020 a 2023, nenhuma de 2024', () => {
  assert.deepEqual(terco.values.map(({ row }) => row), [2020, 2021, 2022, 2023].map(rowOfYear));
});

test('prescrição: cinza nos meses e anos prescritos, notas no marco', () => {
  const { notes, grayRanges } = buildPrescricaoMarks({
    months: period.months, prescricao: period.prescricao, geradoEm, firstYear, lastYear, rowOfYear, tercoRowOfYear: terco.finalRowOfYear,
  });
  assert.deepEqual(grayRanges, [
    { tab: TABS.diferenca, startRow: 2, endRow: 24, endCol: 10 }, // 01/2020 a 11/2021
    { tab: TABS.gratificacao, startRow: 2, endRow: 2, endCol: 8 }, // 2020
    { tab: TABS.terco, startRow: 2, endRow: 2, endCol: 11 },
  ]);
  const naoPrescrito = notes.find((n) => n.tab === TABS.diferenca && n.row === 25);
  assert.match(naoPrescrito.text, /não prescrito a partir de 12\/2021/);
  // 2021: parcialmente prescrito, nas duas abas anuais.
  assert.equal(notes.filter((n) => n.row === rowOfYear(2021) && /parcialmente prescrito \(01\/2021 a 11\/2021\)/.test(n.text)).length, 2);
});

test('alertas e somas fora do período não aparecem', () => {
  const alertas = [
    { ano: '', tipo: 'vinculos', mensagem: 'sempre fica' },
    { ano: '2019', tipo: 'conferencia', mensagem: 'antes da ficha' },
    { ano: '2022', tipo: 'conferencia', mensagem: 'no período' },
    { ano: '2024', tipo: 'conferencia', mensagem: 'jan a abr/2024 estão no período' },
    { ano: '2024', tipo: 'excluido', mensagem: '200.60 de 2024: 13º de 2024 não entra' },
    { ano: '2026', tipo: 'meses', mensagem: 'depois da correção' },
  ];
  const r = filtrarPeloPeriodo({ alertas, somadas: ficha.somadas, composicao: ficha.composicao }, { period, firstYear, lastYear });
  assert.deepEqual(r.alertas.map(({ mensagem }) => mensagem), ['sempre fica', 'no período', 'jan a abr/2024 estão no período']);
  assert.equal(r.removidos, 3);
  assert.deepEqual(r.somadas[2022].subsidio, ['126.00', '126.01']); // 126.01 em 10/2022
  assert.deepEqual(r.somadas[2022]['13_salario'], ['79.40', '200.40']);
  // 2024: 126.31 e 119.31 são de 06/2024 (depois da correção); 13º de 2024 não entra.
  assert.deepEqual(r.somadas[2024], { subsidio: ['126.00'], insalubridade: ['119.00'], adicional_noturno: ['140.00'] });
  assert.ok(!r.somadas[2025]);
});

test('regra 7: data final = último dia da competência da correção', () => {
  assert.equal(ultimoDiaDoMes(period.fim), '30/04/2024');
});

test('mês com horas mas sem remuneração nem pagamento (0 = 0) não encerra', () => {
  const zerado = { ...ficha.anos[2023] };
  zerado.subsidio = zerado.subsidio.map((v, i) => (i === 4 ? 0 : v));
  zerado.insalubridade = zerado.insalubridade.map((v, i) => (i === 4 ? 0 : v));
  zerado.adicional_noturno = zerado.adicional_noturno.map((v, i) => (i === 4 ? 0 : v));
  const p = buildPeriod({ anos: { 2023: zerado, 2024: ficha.anos[2024] }, geradoEm, divisor: 150, percentual: 0.5 });
  assert.equal(label(p.fim), '04/2024');
});

test('sem correção na ficha: vai até o último mês com dados e não encerra', () => {
  const p = buildPeriod({
    anos: { 2025: ficha.anos[2023], 2026: { ...ficha.anos[2023], subsidio: ficha.anos[2023].subsidio.map((v, i) => (i < 8 ? v : 0)), insalubridade: ficha.anos[2023].insalubridade.map((v, i) => (i < 8 ? v : 0)), adicional_noturno: ficha.anos[2023].adicional_noturno.map((v, i) => (i < 8 ? v : 0)), horas_adicional_noturno: ficha.anos[2023].horas_adicional_noturno.map((v, i) => (i < 8 ? v : 0)), adicional_de_ferias: new Array(12).fill(0) } },
    geradoEm,
    divisor: 150,
    percentual: 0.5,
  });
  assert.equal(p.corrigido, false);
  assert.equal(label(p.months[0]), '01/2025');
  assert.equal(p.fichaComecaDepois, true);
  assert.equal(label(p.months[p.months.length - 1]), '08/2026');
});
