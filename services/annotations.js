// Monta as notas ("comentários" de célula) e o preenchimento automático do
// Terço de férias. Funções puras: não falam com o Google, para poderem ser
// testadas com `npm test`.

export const TABS = {
  dados: 'Dados principais',
  diferenca: 'Diferença do adicional noturno',
  gratificacao: 'Gratificação natalina',
  terco: 'Terço de férias',
};

export const NOTE_CONFERIR_NEGATIVO = 'Conferir: valor negativo.';

const AN = `'${TABS.diferenca}'`;

// Linha de cada ano nas abas anuais. A coluna D da Gratificação natalina
// ("Meses trabalhados") recebe os meses com subsídio; as diferenças nunca
// ficam negativas (regra 3).
export const YEAR_ROW_BUILDERS = {
  [TABS.gratificacao]: (year, row, { decimo = 0, meses = 12 } = {}) => [
    `01/01/${year}`,
    decimo,
    `=SUMIFS(${AN}!H2:H; ${AN}!A2:A; ">=01/01/${year}"; ${AN}!A2:A; "<=01/12/${year}")`,
    meses,
    `=C${row}/D${row}`,
    `=SUMIF(${AN}!A2:A; "=01/12/${year}"; ${AN}!F2:F)`,
    `=E${row}+F${row}`,
    `=MAX(0;G${row}-B${row})`,
  ],
  [TABS.terco]: (year, row) => [
    `01/01/${year}`,
    `=COUNTIFS(${AN}!E1:E; "<>0"; ${AN}!A1:A; ">=01/01/${year}"; ${AN}!A1:A; "<=01/12/${year}")`,
    `=SUMIFS(${AN}!E2:E; ${AN}!A2:A; ">=01/01/${year}"; ${AN}!A2:A; "<=01/12/${year}")`,
    '',
    12,
    `=D${row}/E${row}`,
    '',
    3,
    `=G${row}/H${row}`,
    `=F${row}+I${row}`,
    `=MAX(0;J${row}-C${row})`,
  ],
};

/** Diferença mensal (coluna J da aba de diferenças), nunca negativa (regra 3). */
export const diferencaFormula = (row) => `=MAX(0;H${row}-I${row})`;

const MONTH_LABELS =['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

// Colunas (índice 0 = A) da aba de diferenças que recebem nota de soma.
const DIFERENCA_COLUMNS = {
  subsidio: 1, // B
  insalubridade: 2, // C
  complemento_constitucional: 3, // D
  adicional_de_ferias: 4, // E
  adicional_noturno: 8, // I
};

const brl = (value) => `R$ ${value.toLocaleString('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

/**
 * Meses de anos completos, a partir da linha 2 (sem recorte de período).
 * É o padrão quando não se informa `months` (ver services/periodo.js).
 */
export function monthsFromAnos(anos) {
  return Object.keys(anos).flatMap((year, yearIdx) => MONTH_LABELS.map((_, month) => ({
    year: Number(year),
    month,
    row: 2 + yearIdx * 12 + month,
    ferias: anos[year].adicional_de_ferias?.[month] || 0,
    subsidio: anos[year].subsidio?.[month] || 0,
  })));
}

/** { ano: [linha de cada mês na aba de diferenças, ou undefined fora do período] } */
export function diferencaRows(months) {
  const rows = {};
  for (const { year, month, row } of months) {
    (rows[year] ??= new Array(12).fill(undefined))[month] = row;
  }
  return rows;
}

const monthLabel = (months, row) => {
  const m = months.find((item) => item.row === row);
  return m ? `${MONTH_LABELS[m.month]}/${m.year}` : `linha ${row}`;
};

/**
 * Notas de soma de rubricas e de códigos excluídos.
 * @param {object} p
 * @param {object[]} [p.months] meses do período, com a linha de cada um
 * @param {Record<string, number>} [p.meses] "Meses trabalhados" gravado por ano
 * @returns {{ tab: string, row: number, col: number, text: string }[]}
 */
export function buildSumNotes({
  anos, composicao = {}, excluidos = {}, rowOfYear, lastYear,
  months = monthsFromAnos(anos), firstYear = -Infinity, meses,
}) {
  const notes = [];
  const rows = diferencaRows(months);
  const inYearTabs = (year) => Number(year) >= firstYear && Number(year) <= lastYear
    && rowOfYear(Number(year)) >= 2;

  // Aba de diferenças: mês a mês, quando mais de um código tem valor no mês.
  for (const [year, keys] of Object.entries(composicao)) {
    for (const [key, col] of Object.entries(DIFERENCA_COLUMNS)) {
      const parts = keys[key] || [];
      for (let month = 0; month < 12; month++) {
        if (!rows[year]?.[month]) {
          continue; // fora do período
        }
        const nonZero = parts.filter(({ values }) => values?.[month]);
        if (nonZero.length > 1) {
          notes.push({
            tab: TABS.diferenca,
            row: rows[year][month],
            col,
            text: `Soma de rubricas: ${nonZero.map(({ code, values }) => `${code} (${brl(values[month])})`).join(' + ')}.`,
          });
        }
      }
    }
  }

  // 13º pago (aba Gratificação natalina, coluna B).
  for (const year of Object.keys(anos)) {
    if (!inYearTabs(year)) {
      continue;
    }
    const parts = (composicao[year]?.['13_salario'] || []).filter(({ total }) => total);
    const skipped = excluidos[year] || [];
    const lines = [];

    if (parts.length > 1) {
      lines.push(`13º somado: ${parts.map(({ code, total }) => `${code} (${brl(total)})`).join(' + ')}.`);
    }
    for (const { code, total } of skipped) {
      lines.push(`Não somado: ${code} (${brl(total)}), 13º do ano anterior pago neste ano. Conferir (ver RUBRICAS.md).`);
    }
    if (lines.length) {
      notes.push({ tab: TABS.gratificacao, row: rowOfYear(Number(year)), col: 1, text: lines.join('\n') });
    }
  }

  // "Meses trabalhados" (coluna D da Gratificação natalina) quando o ano foi parcial.
  for (const [year, fields] of Object.entries(anos)) {
    if (!inYearTabs(year)) {
      continue;
    }
    const count = meses?.[year] ?? fields.subsidio.filter((value) => value > 0).length;
    if (count < 12) {
      notes.push({
        tab: TABS.gratificacao,
        row: rowOfYear(Number(year)),
        col: 3,
        text: `Subsídio (126.00) pago em ${count} de 12 meses: "Meses trabalhados" preenchido com ${count}. Conferir se houve afastamento.`,
      });
    }
  }

  return notes;
}

/**
 * Regra do Terço de férias (um único algoritmo para 1 ou mais férias no ano;
 * decisão de 03/12/2026):
 *
 * 1. Pagamentos: cada mês do período com adicional de férias (133.xx, já
 *    somados os códigos da mesma competência). O pagamento no primeiro mês do
 *    período não gera linha (não há meses anteriores); depois do fim do
 *    período, também não (essas linhas nem existem na aba de diferenças).
 * 2. Janela de cada pagamento: do pagamento anterior (inclusive; para o 1º,
 *    o início do período) até o mês anterior a ele, no máximo 12 meses. Soma
 *    o noturno devido (coluna H da aba de diferenças).
 * 3. Divisor do terço (coluna H da aba): sempre 3; a razão 133 pago ÷
 *    subsídio do mês só gera alerta (ver fatorTerco).
 *
 * Trabalha sobre as linhas da aba de diferenças, para servir tanto à planilha
 * gerada quanto à conferência de planilhas antigas (com linhas apagadas).
 *
 * @param {{ row: number, year: number, ferias: number }[]} months linhas em ordem
 * @returns {{ year: number, fer: number, amount: number, adjacent: number[], start: number, end: number }[]}
 */
export function tercoPeriods(months) {
  const firstDataRow = months[0]?.row ?? 2;
  const feriasRows = months.filter(({ ferias, row }) => ferias > 0 && row > firstDataRow);

  return feriasRows.map(({ row: fer, year, ferias }, idx) => {
    const previous = idx > 0 ? feriasRows[idx - 1].row : firstDataRow;
    // Férias pagas em meses seguidos costumam ser complemento ou diferença
    // da mesma férias (nas planilhas manuais, às vezes viram uma linha só).
    const adjacent = feriasRows
      .filter(({ row }) => Math.abs(row - fer) === 1)
      .map(({ row }) => row);
    return {
      year,
      fer,
      amount: ferias,
      adjacent,
      start: Math.max(previous, fer - 12, firstDataRow),
      end: fer - 1,
    };
  });
}

/** Divisor do terço (coluna H): sempre 3, como nas 1.413 linhas manuais. */
export const DIVISOR_TERCO = 3;
/** Abaixo desta razão o 133 é provavelmente complemento de outra férias. */
export const RAZAO_MINIMA = 0.15;

const fmtRazao = (value) => value.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });

/**
 * Divisor do terço e pendências do pagamento. Divisor sempre 3 (decisão de
 * 03/12/2026: nas 245 planilhas manuais o escritório usou 3 em todas as
 * linhas, e nenhum pagamento teve razão de "meio terço"). A razão 133 pago ÷
 * subsídio (126.xx) do mês só serve de alerta: abaixo de 0,15 é provável
 * complemento. Subsídio zero -> pendência, linha sem cálculo.
 *
 * @returns {{ divisor: number|null, razao: number|null, pendencia: string|null }}
 */
export function fatorTerco({ pago, subsidio, competencia }) {
  if (!(subsidio > 0)) {
    return {
      divisor: null,
      razao: null,
      pendencia: `PENDÊNCIA: subsídio zero em ${competencia}, mês do pagamento do 133: linha não calculada, conferir manualmente.`,
    };
  }
  const razao = pago / subsidio;
  return {
    divisor: DIVISOR_TERCO,
    razao,
    pendencia: razao < RAZAO_MINIMA
      ? `PENDÊNCIA: pagamento parcial do terço em ${competencia}: razão ${fmtRazao(razao)} (abaixo de 0,15); diferença proporcional (C ÷ I) × F, conferir manualmente.`
      : null,
  };
}

/**
 * Preenche o Terço de férias: uma linha por pagamento (linhas extras abaixo
 * da linha do ano quando há mais de um no ano), todas com as mesmas colunas:
 * C = adicional pago no mês, D/E = noturno devido na janela e nº de meses,
 * G = remuneração do mês, H = divisor pela razão (ver fatorTerco).
 *
 * @param {object} p
 * @param {object} [p.composicao] códigos somados por ano, para a pendência
 *   de dois 133 na mesma competência
 * @returns {{
 *   inserts: { afterRow: number, count: number }[],
 *   values: { row: number, cells: Record<string, string|number> }[],
 *   notes: object[],
 *   pendencias: { ano: number, mensagem: string }[],
 *   finalRowOfYear: (year: number) => number,
 * }}
 */
export function buildTercoFill({
  anos, months = monthsFromAnos(anos), rowOfYear, firstYear, lastYear, composicao = {},
}) {
  // Só férias dentro do período (as linhas da aba de diferenças).
  const periods = tercoPeriods(months.map(({ row, year, ferias }) => ({ row, year, ferias })));
  const monthOfRow = new Map(months.map((m) => [m.row, m]));

  // Linhas extras: o modelo tem uma linha por ano.
  const extraByYear = {};
  for (let year = firstYear; year <= lastYear; year++) {
    const count = periods.filter((p) => p.year === year).length;
    if (count > 1) {
      extraByYear[year] = count - 1;
    }
  }
  const finalRowOfYear = (year) => rowOfYear(year) + Object.entries(extraByYear)
    .filter(([y]) => Number(y) < year)
    .reduce((acc, [, extra]) => acc + extra, 0);

  // Inserções de baixo para cima, para não deslocar as seguintes.
  const inserts = Object.entries(extraByYear)
    .sort(([a], [b]) => Number(b) - Number(a))
    .map(([year, count]) => ({ afterRow: rowOfYear(Number(year)), count }));

  const values = [];
  const notes = [];
  const pendencias = [];

  for (let year = firstYear; year <= lastYear; year++) {
    const yearPeriods = periods.filter((p) => p.year === year);
    const baseRow = finalRowOfYear(year);

    yearPeriods.forEach(({ fer, amount, start, end, adjacent }, idx) => {
      const row = baseRow + idx;
      const m = monthOfRow.get(fer);
      const competencia = monthLabel(months, fer);
      const subsidio = m?.subsidio ?? anos?.[m?.year]?.subsidio?.[m?.month] ?? 0;
      const { divisor, razao, pendencia } = fatorTerco({ pago: amount, subsidio, competencia });

      const avisos = [];
      if (pendencia) {
        avisos.push(pendencia);
      }
      // Dois códigos 133.xx no mesmo mês: somados num pagamento só.
      const codigos = (composicao[m?.year]?.adicional_de_ferias || [])
        .filter(({ values: v }) => v?.[m?.month] > 0)
        .map(({ code }) => code);
      if (codigos.length > 1) {
        avisos.push(`PENDÊNCIA: dois períodos pagos juntos em ${competencia} (${codigos.join(' + ')}, somados): conferir manualmente.`);
      }
      avisos.forEach((mensagem) => pendencias.push({ ano: year, mensagem }));

      const count = end - start + 1;
      const cells = {
        A: `01/01/${year}`,
        B: 1,
        C: `=${AN}!E${fer}`,
        D: `=SUM(${AN}!H${start}:H${end})`,
        E: count,
        F: `=D${row}/E${row}`,
        G: `=${AN}!F${fer}`,
        H: divisor,
        I: `=G${row}/H${row}`,
        J: `=F${row}+I${row}`,
        // Pagamento parcial (razão abaixo de 0,15): como nas planilhas manuais,
        // o reflexo é proporcional à parte do terço paga, (C ÷ I) × F.
        K: razao !== null && razao < RAZAO_MINIMA
          ? `=(C${row}/I${row})*F${row}`
          : `=MAX(0;J${row}-C${row})`,
      };
      if (divisor === null) {
        // Subsídio zero: só a identificação do pagamento; o resto à mão.
        for (const col of ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']) {
          cells[col] = '';
        }
      }
      values.push({ row, cells });

      const period = count === 1
        ? `de ${monthLabel(months, start)} (1 mês`
        : `de ${monthLabel(months, start)} a ${monthLabel(months, end)} (${count} meses`;
      const multi = yearPeriods.length > 1
        ? ` ${yearPeriods.length} pagamentos de férias no ano (${yearPeriods.map((p) => monthLabel(months, p.fer)).join(', ')}): uma linha por pagamento.`
        : '';
      const fator = divisor === null
        ? ''
        : ` Divisor ${divisor} em H; 133 pago ÷ subsídio do mês = ${fmtRazao(razao)}.`
          + (razao < RAZAO_MINIMA ? ' Pagamento parcial: diferença (K) = (C ÷ I) × F.' : '');
      const neighbor = adjacent.length
        ? ` ATENÇÃO: também houve adicional de férias em ${adjacent.map((r) => monthLabel(months, r)).join(' e ')}. `
          + 'Pode ser complemento ou diferença da mesma férias: conferir se deve ser uma linha só.'
        : '';
      notes.push({
        tab: TABS.terco,
        row,
        col: 3,
        text: `Preenchido automaticamente: noturno devido ${period}, desde as férias anteriores e no máximo 12). `
          + `Férias em ${competencia}.${multi}${fator}${neighbor}${avisos.length ? ` ${avisos.join(' ')}` : ''} Conferir.`,
      });
    });
  }

  return { inserts, values, notes, pendencias, finalRowOfYear };
}

/**
 * Sinaliza a prescrição quinquenal sem tirar nada do cálculo: linhas
 * prescritas em cinza e notas no início de cada aba e no marco. Decisão de
 * 02/12/2026: os meses prescritos continuam somando, para a planilha servir
 * também a cumprimentos de sentença (o título pode fixar outro marco).
 *
 * @param {object} p
 * @param {object[]} p.months meses da aba de diferenças, com `row` e `prescrito`
 * @param {{ year: number, month: number }} p.prescricao primeiro mês não prescrito
 * @param {Date} p.geradoEm
 * @param {number|null} p.lastYear último ano das abas anuais (null = nenhum)
 * @param {(year: number) => number} p.tercoRowOfYear linha do ano no Terço, já com as linhas extras
 * @returns {{ notes: object[], grayRanges: { tab, startRow, endRow, endCol }[] }}
 */
export function buildPrescricaoMarks({
  months, prescricao, geradoEm, firstYear, lastYear, rowOfYear, tercoRowOfYear,
}) {
  const notes = [];
  const grayRanges = [];
  const prescritos = months.filter(({ prescrito }) => prescrito);
  if (!prescritos.length) {
    return { notes, grayRanges };
  }

  const label = ({ year, month }) => `${MONTH_LABELS[month]}/${year}`;
  const marco = label(prescricao);
  const geracao = geradoEm.toLocaleDateString('pt-BR');
  const base = `contando 5 anos antes da geração da planilha (${geracao}). Continuam no cálculo para uso em cumprimento de sentença: conferir o marco fixado no título e excluir se for o caso.`;
  const last = prescritos[prescritos.length - 1];

  grayRanges.push({ tab: TABS.diferenca, startRow: 2, endRow: last.row, endCol: 10 });
  notes.push({
    tab: TABS.diferenca,
    row: 2,
    col: 0,
    text: `Prescrição quinquenal: ${label(prescritos[0])} a ${label(last)} (em cinza) prescritos, ${base}`,
  });
  const firstOk = months.find(({ prescrito }) => !prescrito);
  if (firstOk) {
    notes.push({
      tab: TABS.diferenca,
      row: firstOk.row,
      col: 0,
      text: `Prescrição quinquenal: não prescrito a partir de ${marco} (5 anos antes de ${geracao}).`,
    });
  }

  if (lastYear === null || lastYear < firstYear) {
    return { notes, grayRanges };
  }

  // Abas anuais: anos inteiros prescritos em cinza; ano do marco com nota.
  const lastFull = Math.min(prescricao.year - 1, lastYear);
  const tabs = [
    { tab: TABS.gratificacao, rowOf: rowOfYear, endCol: 8 },
    { tab: TABS.terco, rowOf: tercoRowOfYear, endCol: 11 },
  ];
  for (const { tab, rowOf, endCol } of tabs) {
    if (lastFull >= firstYear) {
      grayRanges.push({ tab, startRow: rowOf(firstYear), endRow: rowOf(lastFull + 1) - 1, endCol });
      notes.push({
        tab,
        row: rowOf(firstYear),
        col: 0,
        text: `Prescrição quinquenal: ${firstYear === lastFull ? `${firstYear}` : `${firstYear} a ${lastFull}`} (em cinza) prescrito, ${base}`,
      });
    }
    if (prescricao.month > 0 && prescricao.year >= firstYear && prescricao.year <= lastYear) {
      notes.push({
        tab,
        row: rowOf(prescricao.year),
        col: 0,
        text: `Prescrição quinquenal: ano parcialmente prescrito (01/${prescricao.year} a ${MONTH_LABELS[prescricao.month - 1]}/${prescricao.year}); não prescrito a partir de ${marco}. O ano entra inteiro no cálculo: conferir.`,
      });
    }
  }

  return { notes, grayRanges };
}

/** Notas de "Conferir" para cada número negativo nas abas de cálculo. */
export function buildNegativeNotes(valuesByTab) {
  const notes = [];
  for (const [tab, rows] of Object.entries(valuesByTab)) {
    rows.forEach((cells, rowIdx) => {
      if (rowIdx === 0) {
        return; // cabeçalho
      }
      cells.forEach((cell, col) => {
        if (typeof cell === 'number' && cell < -0.004) {
          notes.push({ tab, row: rowIdx + 1, col, text: NOTE_CONFERIR_NEGATIVO });
        }
      });
    });
  }
  return notes;
}

/** Junta notas da mesma célula num texto só. */
export function mergeNotes(notes) {
  const byCell = new Map();
  for (const note of notes) {
    const id = `${note.tab}|${note.row}|${note.col}`;
    const current = byCell.get(id);
    byCell.set(id, current ? { ...current, text: `${current.text}\n${note.text}` } : { ...note });
  }
  return [...byCell.values()];
}
