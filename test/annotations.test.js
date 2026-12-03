import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  TABS,
  buildNegativeNotes,
  buildSumNotes,
  buildTercoFill,
  mergeNotes,
} from '../services/annotations.js';
import { detectReu, REUS } from '../utils/parse-ficha.js';

const zeros = () => new Array(12).fill(0);
const year = (overrides = {}) => ({
  subsidio: new Array(12).fill(1000),
  insalubridade: zeros(),
  complemento_constitucional: zeros(),
  adicional_de_ferias: zeros(),
  adicional_noturno: zeros(),
  horas_adicional_noturno: zeros(),
  '13_salario': 1000,
  ...overrides,
});

const rowOfYear = (y) => y - 2016 + 2;

test('Terço: soma desde as férias anteriores, no máximo 12 meses', () => {
  // 2020: férias em março (linha 4). 2021: férias em maio (linha 18).
  const ferias2020 = zeros(); ferias2020[2] = 500;
  const ferias2021 = zeros(); ferias2021[4] = 500;
  const anos = { 2020: year({ adicional_de_ferias: ferias2020 }), 2021: year({ adicional_de_ferias: ferias2021 }) };

  const { values } = buildTercoFill({ anos, rowOfYear, firstYear: 2016, lastYear: 2021 });

  // 2020: só há jan e fev antes (linhas 2 e 3).
  assert.deepEqual(values[0], {
    row: rowOfYear(2020),
    cells: {
      D: "=SUM('Diferença do adicional noturno'!H2:H3)",
      E: 2,
      G: "='Diferença do adicional noturno'!F4",
    },
  });
  // 2021: maio = linha 18; 12 meses antes = linha 6, mas as férias
  // anteriores (linha 4) são mais antigas, então vale 6..17.
  assert.deepEqual(values[1], {
    row: rowOfYear(2021),
    cells: {
      D: "=SUM('Diferença do adicional noturno'!H6:H17)",
      E: 12,
      G: "='Diferença do adicional noturno'!F18",
    },
  });
});

test('Terço: começa nas férias anteriores quando foram há menos de 12 meses', () => {
  const f2020 = zeros(); f2020[10] = 500; // nov/2020 = linha 12
  const f2021 = zeros(); f2021[3] = 500; // abr/2021 = linha 17
  const anos = { 2020: year({ adicional_de_ferias: f2020 }), 2021: year({ adicional_de_ferias: f2021 }) };
  const { values } = buildTercoFill({ anos, rowOfYear, firstYear: 2016, lastYear: 2021 });
  assert.equal(values[1].cells.D, "=SUM('Diferença do adicional noturno'!H12:H16)");
  assert.equal(values[1].cells.E, 5);
});

test('Terço: dois pagamentos de férias no mesmo ano viram duas linhas (fator 6), e os anos seguintes descem', () => {
  // 2020: férias em mar (linha 4) e out (linha 11). 2021: férias em jun (linha 19).
  const f2020 = zeros(); f2020[2] = 500; f2020[9] = 120;
  const f2021 = zeros(); f2021[5] = 600;
  const anos = { 2020: year({ adicional_de_ferias: f2020 }), 2021: year({ adicional_de_ferias: f2021 }) };
  const { inserts, values, finalRowOfYear } = buildTercoFill({ anos, rowOfYear, firstYear: 2016, lastYear: 2021 });

  assert.deepEqual(inserts, [{ afterRow: rowOfYear(2020), count: 1 }]);
  assert.equal(finalRowOfYear(2021), rowOfYear(2021) + 1);

  const [first, second, third] = values;
  assert.equal(first.row, rowOfYear(2020));
  assert.equal(first.cells.C, "='Diferença do adicional noturno'!E4");
  assert.equal(first.cells.D, "=SUM('Diferença do adicional noturno'!H2:H3)");
  assert.equal(second.row, rowOfYear(2020) + 1);
  assert.equal(second.cells.C, "='Diferença do adicional noturno'!E11");
  // segunda férias: desde as férias anteriores (linha 4, inclusive) até a 10.
  assert.equal(second.cells.D, "=SUM('Diferença do adicional noturno'!H4:H10)");
  assert.equal(second.cells.E, 7);
  assert.equal(second.cells.K, `=MAX(0;J${second.row}-C${second.row})`); // nunca negativo
  assert.equal(second.cells.H, 6); // férias fracionadas: 3 × 2
  // 2021 desce uma linha e usa só D, E e G (uma férias).
  assert.equal(third.row, rowOfYear(2021) + 1);
  assert.equal(third.cells.D, "=SUM('Diferença do adicional noturno'!H11:H18)");
  assert.equal(third.cells.C, undefined);
});

test('Terço: férias fracionadas (dois pagamentos no ano) viram duas linhas com o terço repartido', () => {
  // 2022: pedaço em mai (linha 6, 133.00) e outro em out (linha 11, 133.30).
  const months = Array.from({ length: 12 }, (_, i) => ({ row: i + 2, year: 2022, month: i, ferias: 0 }));
  months[4].ferias = 872.25;
  months[9].ferias = 130.21;
  const { inserts, values, notes } = buildTercoFill({ anos: {}, months, rowOfYear: () => 2, firstYear: 2022, lastYear: 2022 });

  assert.deepEqual(inserts, [{ afterRow: 2, count: 1 }]);
  const [p1, p2] = values;
  assert.equal(p1.cells.C, "='Diferença do adicional noturno'!E6");
  assert.equal(p1.cells.H, 6); // 3 × 2 pedaços
  assert.equal(p2.cells.C, "='Diferença do adicional noturno'!E11");
  assert.equal(p2.cells.H, 6);
  // segundo pedaço: noturno desde o primeiro (linha 6) até o mês anterior (linha 10).
  assert.equal(p2.cells.D, "=SUM('Diferença do adicional noturno'!H6:H10)");
  assert.match(notes[0].text, /Férias fracionadas: 2 pagamentos no ano \(05\/2022, 10\/2022\)/);
});

test('Terço: pagamentos no mesmo mês (133.00 + 133.34) são um pedaço só', () => {
  const months = Array.from({ length: 12 }, (_, i) => ({ row: i + 2, year: 2025, month: i, ferias: 0 }));
  months[4].ferias = 2788.17; // já somados pelo parser
  const { values } = buildTercoFill({ anos: {}, months, rowOfYear: () => 2, firstYear: 2025, lastYear: 2025 });
  assert.equal(values.length, 1);
  assert.equal(values[0].cells.H, undefined); // fica o 3 do modelo
});
test('Terço: férias em meses seguidos recebem aviso na nota', () => {
  const f = zeros(); f[5] = 3000; f[6] = 150; // jun e jul
  const { notes } = buildTercoFill({ anos: { 2020: year({ adicional_de_ferias: f }) }, rowOfYear, firstYear: 2016, lastYear: 2020 });
  assert.equal(notes.length, 2);
  assert.ok(notes.every((n) => /ATENÇÃO: também houve adicional de férias/.test(n.text)));
});

test('notas de soma: mês com duas rubricas e 13º com exclusão', () => {
  const anos = { 2022: year() };
  const subs1 = new Array(12).fill(1000);
  const subs2 = zeros(); subs2[9] = 250;
  const notes = buildSumNotes({
    anos,
    composicao: {
      2022: {
        subsidio: [{ code: '126.00', values: subs1 }, { code: '126.01', values: subs2 }],
        '13_salario': [{ code: '200.40', total: 900 }, { code: '200.67', total: 100 }],
      },
    },
    excluidos: { 2022: [{ code: '200.60', total: 800 }] },
    rowOfYear,
    lastYear: 2022,
  });

  const sub = notes.find((n) => n.tab === TABS.diferenca);
  assert.equal(sub.row, 2 + 9);
  assert.equal(sub.col, 1);
  assert.match(sub.text, /126\.00 \(R\$ 1\.000,00\) \+ 126\.01 \(R\$ 250,00\)/);
  assert.equal(notes.filter((n) => n.tab === TABS.diferenca).length, 1);

  const decimo = notes.find((n) => n.tab === TABS.gratificacao && n.col === 1);
  assert.match(decimo.text, /200\.40 .* \+ 200\.67/);
  assert.match(decimo.text, /Não somado: 200\.60/);
});

test('nota em "Meses trabalhados" quando o ano é parcial', () => {
  const subs = zeros().map((_, i) => (i < 7 ? 1000 : 0));
  const notes = buildSumNotes({ anos: { 2023: year({ subsidio: subs }) }, rowOfYear, lastYear: 2023 });
  const meses = notes.find((n) => n.col === 3);
  assert.match(meses.text, /7 de 12 meses/);
});

test('negativos recebem "Conferir"; cabeçalho e zeros não', () => {
  const notes = buildNegativeNotes({ X: [['cab', -1], [1, -0.001, -5.2], ['a', 0]] });
  assert.deepEqual(notes.map(({ row, col }) => [row, col]), [[2, 2]]);
});

test('notas da mesma célula são juntadas', () => {
  const merged = mergeNotes([
    { tab: 'A', row: 2, col: 1, text: 'um' },
    { tab: 'A', row: 2, col: 1, text: 'dois' },
    { tab: 'A', row: 3, col: 1, text: 'três' },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].text, 'um\ndois');
});

test('réu pelo cabeçalho da ficha', () => {
  assert.equal(detectReu(['302 - GOVERNO DO ESTADO DE ALAGOAS PODER EXECUTIVO FICHA FINANCEIRA 02000 - SECRETARIA DE ESTADO DA SAUDE']), REUS.estado);
  assert.equal(detectReu(['302 - GOVERNO DO ESTADO DE ALAGOAS FICHA FINANCEIRA 12000 - UNCISAL']), REUS.uncisal);
  assert.equal(detectReu(['texto qualquer']), null);
});
