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
const pick = (cells, keys) => Object.fromEntries(keys.map((k) => [k, cells[k]]));

test('Terço: soma desde as férias anteriores, no máximo 12 meses', () => {
  // 2020: férias em março (linha 4). 2021: férias em maio (linha 18).
  // 333,33 ÷ subsídio 1.000 = 0,3333: terço cheio, divisor 3.
  const ferias2020 = zeros(); ferias2020[2] = 333.33;
  const ferias2021 = zeros(); ferias2021[4] = 333.33;
  const anos = { 2020: year({ adicional_de_ferias: ferias2020 }), 2021: year({ adicional_de_ferias: ferias2021 }) };

  const { values, pendencias } = buildTercoFill({ anos, rowOfYear, firstYear: 2016, lastYear: 2021 });

  // 2020: só há jan e fev antes (linhas 2 e 3).
  assert.equal(values[0].row, rowOfYear(2020));
  assert.deepEqual(pick(values[0].cells, ['D', 'E', 'G', 'H']), {
    D: "=SUM('Diferença do adicional noturno'!H2:H3)",
    E: 2,
    G: "='Diferença do adicional noturno'!F4",
    H: 3,
  });
  // 2021: maio = linha 18; 12 meses antes = linha 6, mas as férias
  // anteriores (linha 4) são mais antigas, então vale 6..17.
  assert.equal(values[1].row, rowOfYear(2021));
  assert.deepEqual(pick(values[1].cells, ['D', 'E', 'G', 'H']), {
    D: "=SUM('Diferença do adicional noturno'!H6:H17)",
    E: 12,
    G: "='Diferença do adicional noturno'!F18",
    H: 3,
  });
  assert.deepEqual(pendencias, []);
});

test('Terço: começa nas férias anteriores quando foram há menos de 12 meses', () => {
  const f2020 = zeros(); f2020[10] = 333.33; // nov/2020 = linha 12
  const f2021 = zeros(); f2021[3] = 333.33; // abr/2021 = linha 17
  const anos = { 2020: year({ adicional_de_ferias: f2020 }), 2021: year({ adicional_de_ferias: f2021 }) };
  const { values } = buildTercoFill({ anos, rowOfYear, firstYear: 2016, lastYear: 2021 });
  assert.equal(values[1].cells.D, "=SUM('Diferença do adicional noturno'!H12:H16)");
  assert.equal(values[1].cells.E, 5);
});

test('Terço: dois pagamentos no mesmo ano viram duas linhas, e os anos seguintes descem', () => {
  // 2020: férias em mar (linha 4) e out (linha 11). 2021: férias em jun (linha 19).
  const f2020 = zeros(); f2020[2] = 170; f2020[9] = 170; // 0,17: ainda divisor 3
  const f2021 = zeros(); f2021[5] = 333.33;
  const anos = { 2020: year({ adicional_de_ferias: f2020 }), 2021: year({ adicional_de_ferias: f2021 }) };
  const { inserts, values, finalRowOfYear } = buildTercoFill({ anos, rowOfYear, firstYear: 2016, lastYear: 2021 });

  assert.deepEqual(inserts, [{ afterRow: rowOfYear(2020), count: 1 }]);
  assert.equal(finalRowOfYear(2021), rowOfYear(2021) + 1);

  const [first, second, third] = values;
  assert.equal(first.row, rowOfYear(2020));
  assert.equal(first.cells.C, "='Diferença do adicional noturno'!E4");
  assert.equal(first.cells.D, "=SUM('Diferença do adicional noturno'!H2:H3)");
  assert.equal(first.cells.H, 3);
  assert.equal(second.row, rowOfYear(2020) + 1);
  assert.equal(second.cells.C, "='Diferença do adicional noturno'!E11");
  // segunda férias: desde as férias anteriores (linha 4, inclusive) até a 10.
  assert.equal(second.cells.D, "=SUM('Diferença do adicional noturno'!H4:H10)");
  assert.equal(second.cells.E, 7);
  assert.equal(second.cells.K, `=MAX(0;J${second.row}-C${second.row})`); // nunca negativo
  assert.equal(second.cells.H, 3);
  // 2021 desce uma linha; mesma regra (uma linha por pagamento, divisor 3).
  assert.equal(third.row, rowOfYear(2021) + 1);
  assert.equal(third.cells.D, "=SUM('Diferença do adicional noturno'!H11:H18)");
  assert.equal(third.cells.C, "='Diferença do adicional noturno'!E19");
  assert.equal(third.cells.H, 3);
});

test('Terço: 133 fora das faixas fica com divisor 3 e pendência', () => {
  // 2022: pagamento em mai (linha 6, terço cheio) e outro em out (linha 11, 0,05).
  const months = Array.from({ length: 12 }, (_, i) => ({ row: i + 2, year: 2022, month: i, ferias: 0, subsidio: 2616.75 }));
  months[4].ferias = 872.25;
  months[9].ferias = 130.21;
  const { inserts, values, notes, pendencias } = buildTercoFill({ anos: {}, months, rowOfYear: () => 2, firstYear: 2022, lastYear: 2022 });

  assert.deepEqual(inserts, [{ afterRow: 2, count: 1 }]);
  const [p1, p2] = values;
  assert.equal(p1.cells.C, "='Diferença do adicional noturno'!E6");
  assert.equal(p1.cells.H, 3);
  assert.equal(p2.cells.C, "='Diferença do adicional noturno'!E11");
  assert.equal(p2.cells.H, 3);
  assert.equal(p2.cells.D, "=SUM('Diferença do adicional noturno'!H6:H10)");
  assert.deepEqual(pendencias, [{ ano: 2022, mensagem: 'PENDÊNCIA: pagamento parcial do terço em 10/2022: razão 0,0498 (abaixo de 0,15); diferença proporcional (C ÷ I) × F, conferir manualmente.' }]);
  assert.match(notes[1].text, /PENDÊNCIA: pagamento parcial do terço em 10\/2022/);
  assert.equal(p1.cells.K, `=MAX(0;J${p1.row}-C${p1.row})`);
  assert.equal(p2.cells.K, `=(C${p2.row}/I${p2.row})*F${p2.row}`);
  assert.match(notes[0].text, /2 pagamentos de férias no ano \(05\/2022, 10\/2022\)/);
});

test('Terço: divisor sempre 3; pendência só com razão abaixo de 0,15', () => {
  const months = Array.from({ length: 12 }, (_, i) => ({ row: i + 2, year: 2023, month: i, ferias: 0, subsidio: 2000 }));
  months[4].ferias = 900; // 0,45
  months[7].ferias = 280; // 0,14: provável complemento
  const { values, notes, pendencias } = buildTercoFill({ anos: {}, months, rowOfYear: () => 2, firstYear: 2023, lastYear: 2023 });
  assert.deepEqual(values.map(({ cells }) => cells.H), [3, 3]);
  assert.match(notes[0].text, /Divisor 3 em H; 133 pago ÷ subsídio do mês = 0,4500\./);
  assert.equal(pendencias.length, 1);
  assert.match(pendencias[0].mensagem, /08\/2023: razão 0,1400 \(abaixo de 0,15\); diferença proporcional/);
  // pagamento normal: J − C; pagamento parcial: (C ÷ I) × F, como nas planilhas manuais.
  assert.equal(values[0].cells.K, `=MAX(0;J${values[0].row}-C${values[0].row})`);
  assert.equal(values[1].cells.K, `=(C${values[1].row}/I${values[1].row})*F${values[1].row}`);
  assert.match(notes[1].text, /Pagamento parcial: diferença \(K\) = \(C ÷ I\) × F\./);
});

test('Terço: pagamento parcial replica a planilha manual (41,04 ÷ 952,44 × 165,72 = 7,14)', () => {
  const C = 41.04, I = 952.44, F = 165.72;
  assert.equal(Math.round((C / I) * F * 100) / 100, 7.14);
});

test('Terço: dois códigos 133 na mesma competência são um pagamento só, com pendência', () => {
  const months = Array.from({ length: 12 }, (_, i) => ({ row: i + 2, year: 2025, month: i, ferias: 0, subsidio: 8364.5 }));
  months[4].ferias = 2788.17; // 133.00 + 133.34, já somados pelo parser
  const v00 = zeros(); v00[4] = 2500;
  const v34 = zeros(); v34[4] = 288.17;
  const composicao = { 2025: { adicional_de_ferias: [{ code: '133.00', values: v00 }, { code: '133.34', values: v34 }] } };
  const { values, pendencias } = buildTercoFill({ anos: {}, months, rowOfYear: () => 2, firstYear: 2025, lastYear: 2025, composicao });
  assert.equal(values.length, 1);
  assert.equal(values[0].cells.H, 3); // 2.788,17 ÷ 8.364,50 = 0,3333
  assert.deepEqual(pendencias.map(({ mensagem }) => mensagem), [
    'PENDÊNCIA: dois períodos pagos juntos em 05/2025 (133.00 + 133.34, somados): conferir manualmente.',
  ]);
});

test('Terço: subsídio zero no mês do pagamento deixa a linha sem cálculo, com pendência', () => {
  const months = Array.from({ length: 12 }, (_, i) => ({ row: i + 2, year: 2023, month: i, ferias: 0, subsidio: 1000 }));
  months[6].ferias = 333.33;
  months[6].subsidio = 0;
  const { values, pendencias } = buildTercoFill({ anos: {}, months, rowOfYear: () => 2, firstYear: 2023, lastYear: 2023 });
  assert.equal(values[0].cells.C, "='Diferença do adicional noturno'!E8");
  assert.equal(values[0].cells.H, '');
  assert.equal(values[0].cells.K, '');
  assert.match(pendencias[0].mensagem, /PENDÊNCIA: subsídio zero em 07\/2023/);
});

test('Terço: pagamento no primeiro mês do período não gera linha', () => {
  const months = Array.from({ length: 12 }, (_, i) => ({ row: i + 2, year: 2023, month: i, ferias: 0, subsidio: 1000 }));
  months[0].ferias = 333.33;
  const { values } = buildTercoFill({ anos: {}, months, rowOfYear: () => 2, firstYear: 2023, lastYear: 2023 });
  assert.deepEqual(values, []);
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
