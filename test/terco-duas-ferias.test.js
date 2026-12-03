// Terço de férias com uma ou duas férias por ano (decisão de 03/12/2026):
// uma linha por pagamento, janela do pagamento anterior até o mês anterior
// (máximo 12 meses) e divisor H sempre 3.
// Valores fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildTercoFill } from '../services/annotations.js';
import { buildPeriod } from '../services/periodo.js';

const SUBSIDIO = 3000;
const TERCO_CHEIO = 1000; // razão 1/3
const TERCO_METADE = 500; // razão 1/6
const DIFERENCA = 200; // noturno da coluna H da aba de diferenças, fixo

/** Meses do período a partir de {year, month}, com pagamentos de 133 em 'MM/AAAA'. */
function periodo(inicio, total, pagamentos, valor) {
  return Array.from({ length: total }, (_, idx) => {
    const year = inicio.year + Math.floor((inicio.month + idx) / 12);
    const month = (inicio.month + idx) % 12;
    const comp = `${String(month + 1).padStart(2, '0')}/${year}`;
    return { row: idx + 2, year, month, subsidio: SUBSIDIO, ferias: pagamentos.includes(comp) ? valor : 0 };
  });
}

const tabRow = (y) => y - 2016 + 2; // linha do ano na aba (modelo)

/** Valor da fórmula =SUM(...!Hx:Hy) com a coluna H fixa em DIFERENCA. */
const somaJanela = (formula) => {
  const [, ini, fim] = formula.match(/H(\d+):H(\d+)/).map(Number);
  return (fim - ini + 1) * DIFERENCA;
};

const competencia = (months, row) => {
  const m = months.find((item) => item.row === row);
  return `${String(m.month + 1).padStart(2, '0')}/${m.year}`;
};

/** Janelas [início, fim] (competências) de cada linha. */
const janelas = (months, values) => values.map(({ cells }) => {
  const [, ini, fim] = cells.D.match(/H(\d+):H(\d+)/).map(Number);
  return [competencia(months, ini), competencia(months, fim)];
});

const caso = (valor) => {
  // período 07/2022 a 01/2024 (19 meses); pagamentos 01/2023, 07/2023, 01/2024.
  const months = periodo({ year: 2022, month: 6 }, 19, ['01/2023', '07/2023', '01/2024'], valor);
  return { months, ...buildTercoFill({ anos: {}, months, rowOfYear: tabRow, firstYear: 2022, lastYear: 2024 }) };
};

test('T1. duas férias por ano, razão 1/3: três linhas de 6 meses, divisor 3', () => {
  const { months, values, pendencias } = caso(TERCO_CHEIO);
  assert.equal(values.length, 3);
  assert.deepEqual(janelas(months, values), [
    ['07/2022', '12/2022'],
    ['01/2023', '06/2023'],
    ['07/2023', '12/2023'],
  ]);
  for (const { cells } of values) {
    assert.equal(cells.E, 6);
    assert.equal(somaJanela(cells.D) / cells.E, 200); // média (F)
    assert.equal(cells.H, 3);
    assert.equal(Math.round((somaJanela(cells.D) / cells.E / cells.H) * 100) / 100, 66.67); // média ÷ divisor
  }
  assert.deepEqual(pendencias, []);
});

test('T2. mesma entrada com razão 1/6: divisor continua 3, sem pendência', () => {
  const { values, pendencias } = caso(TERCO_METADE);
  assert.equal(values.length, 3);
  for (const { cells } of values) {
    assert.equal(cells.E, 6);
    assert.equal(cells.H, 3);
  }
  assert.deepEqual(pendencias, []);
});

test('T3. uma férias por ano: meses 6 e 12, como antes', () => {
  // período 12/2021 a 06/2023; pagamentos 06/2022 e 06/2023.
  const months = periodo({ year: 2021, month: 11 }, 19, ['06/2022', '06/2023'], TERCO_CHEIO);
  const { values } = buildTercoFill({ anos: {}, months, rowOfYear: tabRow, firstYear: 2021, lastYear: 2023 });
  assert.deepEqual(values.map(({ cells }) => cells.E), [6, 12]);
  assert.deepEqual(janelas(months, values), [['12/2021', '05/2022'], ['06/2022', '05/2023']]);
  assert.deepEqual(values.map(({ cells }) => cells.H), [3, 3]);
  // cada ano na sua linha do modelo, sem linhas extras.
  assert.deepEqual(values.map(({ row }) => row), [tabRow(2022), tabRow(2023)]);
});

test('T4. invariante: janelas sem sobreposição e sem buraco', () => {
  for (const valor of [TERCO_CHEIO, TERCO_METADE]) {
    const { months, values } = caso(valor);
    const vistos = new Set();
    for (const { cells } of values) {
      const [, ini, fim] = cells.D.match(/H(\d+):H(\d+)/).map(Number);
      for (let r = ini; r <= fim; r++) {
        assert.ok(!vistos.has(r), `competência ${competencia(months, r)} em duas janelas`);
        vistos.add(r);
      }
    }
    // de 07/2022 até 12/2023 (mês anterior ao último pagamento) = 18 meses.
    const total = values.reduce((acc, { cells }) => acc + cells.E, 0);
    assert.equal(total, 18);
    assert.equal(vistos.size, 18);
  }
});

test('T5. pagamento depois do fim do período não gera linha', () => {
  // Correção implantada em 03/2023 (devido = pago); férias em 01/2023 e 06/2023.
  const fill = (v) => new Array(12).fill(v);
  const horas = fill(10);
  const noturno = (subsidio) => Math.round(10 * 0.5 * (subsidio / 150) * 100) / 100; // 100,00
  const anos = {
    2022: { subsidio: fill(SUBSIDIO), horas_adicional_noturno: horas, adicional_noturno: fill(50), adicional_de_ferias: fill(0) },
    2023: {
      subsidio: fill(SUBSIDIO),
      horas_adicional_noturno: horas,
      adicional_noturno: [50, 50, noturno(SUBSIDIO), ...new Array(9).fill(noturno(SUBSIDIO))],
      adicional_de_ferias: [TERCO_CHEIO, 0, 0, 0, 0, TERCO_CHEIO, 0, 0, 0, 0, 0, 0],
    },
  };
  const period = buildPeriod({ anos, geradoEm: new Date(2026, 11, 3), divisor: 150, percentual: 0.5 });
  assert.equal(`${period.fim.month + 1}/${period.fim.year}`, '3/2023');

  const { values } = buildTercoFill({ anos, months: period.months, rowOfYear: tabRow, firstYear: 2022, lastYear: 2023 });
  assert.equal(values.length, 1); // só 01/2023
  assert.equal(values[0].cells.C, "='Diferença do adicional noturno'!E14");
});
