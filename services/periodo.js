// Período do cálculo (regras 1, 2, 4 e 5 da v1.5.0). Funções puras, sem
// Google, para poderem ser testadas com `npm test`.
//
// - Início: o começo da ficha. Os meses anteriores à prescrição quinquenal
//   (o mesmo mês, 5 anos antes da geração: gerada em 12/2026 -> prescrito
//   antes de 12/2021) ENTRAM no cálculo e são só sinalizados, para a
//   planilha servir também a cumprimentos de sentença (decisão de 02/12/2026).
// - Fim: o primeiro mês com horas > 0 e devido igual ao pago (±0,01): é o
//   mês em que a correção foi implantada. Ele fica, com diferença 0,00, e
//   nenhum mês depois entra. Mês zerado por falta de horas não encerra; e
//   diferença que reaparece depois (retroativos 126.31, 119.31...) não reabre.
// - Abas anuais (13º e férias): só anos completos antes da correção.

export const ANOS_PRESCRICAO = 5;
const TOLERANCIA = 0.01;

const round2 = (value) => Math.round(value * 100) / 100;
const monthKey = ({ year, month }) => year * 12 + month;

/** Competência no formato 04/2024 (month é 0-11). */
export const competencia = ({ year, month }) => `${String(month + 1).padStart(2, '0')}/${year}`;

/** Último dia do mês, dd/mm/aaaa. */
export const ultimoDiaDoMes = ({ year, month }) => {
  const day = new Date(year, month + 1, 0).getDate();
  return `${String(day).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}/${year}`;
};

/** Marco da prescrição quinquenal: mesmo mês, 5 anos antes da geração. */
export function inicioDaPrescricao(geradoEm = new Date()) {
  return { year: geradoEm.getFullYear() - ANOS_PRESCRICAO, month: geradoEm.getMonth() };
}

/**
 * Meses do cálculo, já com a linha (1-based) de cada um na aba de diferenças.
 * @returns {{
 *   prescricao: { year: number, month: number },
 *   months: { year, month, row, prescrito, subsidio, remuneracao, horas, devido, pago, ferias }[],
 *   fim: object|null,
 *   corrigido: boolean,
 *   fichaComecaDepois: boolean,
 * }}
 */
export function buildPeriod({ anos, geradoEm = new Date(), divisor, percentual }) {
  const prescricao = inicioDaPrescricao(geradoEm);
  const geracao = { year: geradoEm.getFullYear(), month: geradoEm.getMonth() };

  const all = [];
  for (const year of Object.keys(anos).map(Number).sort((a, b) => a - b)) {
    const fields = anos[year];
    for (let month = 0; month < 12; month++) {
      const ferias = fields.adicional_de_ferias?.[month] || 0;
      const subsidio = fields.subsidio?.[month] || 0;
      const remuneracao = subsidio
        + (fields.insalubridade?.[month] || 0)
        + (fields.complemento_constitucional?.[month] || 0);
      const horas = fields.horas_adicional_noturno?.[month] || 0;
      all.push({
        year,
        month,
        subsidio,
        remuneracao,
        horas,
        // Mesma conta da coluna H da planilha: G*(0,5*(F/150)).
        devido: horas * (percentual * (remuneracao / divisor)),
        pago: fields.adicional_noturno?.[month] || 0,
        ferias,
      });
    }
  }

  let months = all.filter((m) => monthKey(m) <= monthKey(geracao));

  // Devido e pago iguais a zero (horas lançadas sem remuneração nem
  // pagamento no mês) não é correção: exige noturno efetivamente pago.
  const fimIdx = months.findIndex((m) => m.horas > 0
    && m.pago > 0
    && Math.abs(round2(m.devido) - m.pago) <= TOLERANCIA + 1e-9);
  const corrigido = fimIdx >= 0;

  if (corrigido) {
    months = months.slice(0, fimIdx + 1);
  } else {
    // Sem correção: vai até o último mês com algum valor na ficha (os meses
    // futuros do ano corrente vêm zerados).
    const hasData = (m) => m.remuneracao || m.horas || m.pago || m.ferias;
    let last = months.length - 1;
    while (last >= 0 && !hasData(months[last])) last--;
    months = months.slice(0, last + 1);
  }

  months.forEach((m, idx) => {
    m.row = idx + 2;
    m.prescrito = monthKey(m) < monthKey(prescricao);
  });

  return {
    prescricao,
    months,
    fim: corrigido ? months[months.length - 1] : null,
    corrigido,
    fichaComecaDepois: months.length > 0 && monthKey(months[0]) > monthKey(prescricao),
  };
}

/** { ano: [linha de cada mês, ou undefined fora do período] } */
export function rowsByYear(months) {
  const rows = {};
  for (const { year, month, row } of months) {
    (rows[year] ??= new Array(12).fill(undefined))[month] = row;
  }
  return rows;
}

/**
 * Anos das abas de 13º e de férias: do primeiro ano da ficha até o ano anterior
 * à correção. Sem correção, até o último ano fechado (dezembro no período e
 * 13º pago), como antes.
 */
export function annualYears({ months, fim, corrigido }, anos) {
  if (!months.length) {
    return { firstYear: null, lastYear: null };
  }
  const firstYear = months[0].year;
  let lastYear;
  if (corrigido) {
    lastYear = fim.year - 1;
  } else {
    const closed = months
      .filter(({ month, year }) => month === 11 && anos[year]?.['13_salario'] > 0)
      .map(({ year }) => year);
    lastYear = closed.length ? Math.max(...closed) : firstYear - 1;
  }
  return { firstYear, lastYear };
}

// Alertas e somas do 13º só importam nos anos das abas anuais; os demais,
// nos anos que têm algum mês no período.
const ANUAIS = new Set(['excluido', 'meses']);

/**
 * Tira dos alertas e das somas os anos que não entram no cálculo.
 * Alertas sem ano (vínculos, identificação, erro) ficam sempre.
 * @returns {{ alertas: object[], somadas: object, removidos: number }}
 */
export function filtrarPeloPeriodo({ alertas, somadas, composicao }, { period, firstYear, lastYear }) {
  const mensais = new Set(period.months.map(({ year }) => String(year)));
  const anual = (ano) => firstYear !== null && Number(ano) >= firstYear && Number(ano) <= lastYear;
  const relevante = (ano, anualKey) => (anualKey ? anual(ano) : mensais.has(String(ano)));

  const kept = alertas.filter(({ ano, tipo }) => !ano || relevante(ano, ANUAIS.has(tipo)));

  // Somas mês a mês: só os códigos com valor em algum mês do período.
  const mesesDoAno = (ano) => period.months.filter(({ year }) => String(year) === String(ano)).map(({ month }) => month);
  const codigosNoPeriodo = (ano, key, codes) => {
    const parts = composicao?.[ano]?.[key];
    if (!parts) {
      return codes;
    }
    const meses = mesesDoAno(ano);
    return parts.filter(({ values }) => meses.some((m) => values?.[m])).map(({ code }) => code);
  };

  const somadasFiltradas = {};
  for (const [ano, keys] of Object.entries(somadas)) {
    const entries = Object.entries(keys)
      .filter(([key]) => relevante(ano, key === '13_salario'))
      .map(([key, codes]) => [key, key === '13_salario' ? codes : codigosNoPeriodo(ano, key, codes)])
      .filter(([, codes]) => codes.length);
    if (entries.length) {
      somadasFiltradas[ano] = Object.fromEntries(entries);
    }
  }

  return { alertas: kept, somadas: somadasFiltradas, removidos: alertas.length - kept.length };
}

/**
 * "Meses trabalhados" do 13º: meses do ano com o servidor ativo, isto é,
 * com subsídio (126.00) pago. Férias e meses sem horas contam. Conta o ano
 * civil inteiro (decisão de 02/12/2026: 2021 com início em 12/2021 = 12).
 */
export function mesesTrabalhados(year, anos, composicao = {}) {
  const principal = composicao[year]?.subsidio?.find(({ code }) => code === '126.00');
  const values = principal?.values ?? anos[year]?.subsidio ?? [];
  return values.filter((value) => value > 0).length;
}
