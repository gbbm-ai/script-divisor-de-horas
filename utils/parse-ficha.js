// Regras de leitura da ficha financeira, separadas da leitura do PDF para
// poderem ser testadas (npm test). O significado de cada código está em
// RUBRICAS.md: qualquer mudança aqui deve ser registrada lá.

// Rubricas captadas. Todas as variações de um mesmo código-base com o mesmo
// nome (ex.: "200.40 13. SALARIO" e "200.67 13. SALARIO") são somadas.
export const RUBRICAS = [
  { key: 'subsidio', base: '126', nome: 'SUBSIDIO' },
  { key: 'insalubridade', base: '119', nome: 'ADICIONAL DE INSALUBRIDADE' },
  { key: 'complemento_constitucional', base: '128', nome: 'COMPLEMENTO CONSTITUCIONAL' },
  { key: 'adicional_de_ferias', base: '133', nome: 'ADICIONAL DE FERIAS' },
  { key: 'adicional_noturno', base: '140', nome: 'ADICIONAL NOTURNO', horasKey: 'horas_adicional_noturno' },
  { key: '13_salario', base: '200', nome: '13. SALARIO', total: true },
  // Complemento do 13º (a partir de 2022): 79.40, 79.60, 79.61... somam no 13º pago.
  { key: '13_salario', base: '79', nome: '13. SALARIO COMPL', total: true },
];

// Códigos que NÃO entram na soma, mesmo tendo o mesmo nome. Continuam
// aparecendo no relatório como alerta, para o advogado conferir caso a caso.
export const CODIGOS_EXCLUIDOS = {
  '200.60': '13º referente ao ano anterior, pago no ano seguinte (contaria em dobro). Pendente de confirmação oficial.',
};

// Palavras que indicam rubrica relevante. Uma vantagem com uma delas no nome
// que não esteja mapeada acima gera alerta (nada é descartado em silêncio).
const PALAVRAS_RELEVANTES = /NOTURN|SUBSIDIO|INSALUBRIDADE|FERIAS|13/;

// Códigos-base abaixo deste número são vantagens; acima, descontos.
const LIMITE_VANTAGENS = 500;

// Linha de rubrica: "126.00 SUBSIDIO   4.423,84 ... 0,00   53.086,08".
// Os valores param antes do próximo código ("200.67"), senão uma linha
// "engoliria" a seguinte. O código tem de 1 a 3 dígitos antes do ponto
// ("79.40 13. SALARIO COMPL").
const LINE_REGEX = /(?<![\d.,])(\d{1,3})\.(\d{2})\s+(.+?)((?:\s+(?!\d{1,3}\.\d{2}\s)[\d.,]+){13,})/g;

function parseNumber(value) {
  return parseFloat(value.replace(/\./g, '').replace(',', '.')) || 0;
}

const round = (value) => Math.round(value * 100) / 100;

const formatBRL = (value) => value.toLocaleString('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function parseRubricLines(text) {
  return [...text.matchAll(LINE_REGEX)]
    .filter((match) => /[A-Z]/.test(match[3]))
    .map((match) => {
      const tokens = match[4].trim().split(/\s+/);
      return {
        base: match[1],
        code: `${match[1]}.${match[2]}`,
        name: match[3].trim().replace(/\s+/g, ' '),
        tokens,
        values: tokens.map(parseNumber),
        isMonetary: tokens.some((token) => token.includes(',')),
      };
    });
}

// Réu a partir do cabeçalho da ficha, com os mesmos textos usados nas
// planilhas já preenchidas pelo escritório.
export const REUS = {
  uncisal: 'UNCISAL - Universidade Estadual de Ciências da Saúde de Alagoas',
  estado: 'Estado de Alagoas',
};

export function detectReu(pageTexts) {
  const header = pageTexts.map((text) => text.slice(0, 400)).join(' ').toUpperCase();
  if (/UNCISAL|CI[EÊ]NCIAS DA SA[UÚ]DE/.test(header)) {
    return REUS.uncisal;
  }
  if (/GOVERNO DO ESTADO DE ALAGOAS/.test(header)) {
    return REUS.estado;
  }
  return null;
}

function createYearData() {
  const yearData = { '13_salario': 0 };

  RUBRICAS.forEach(({ key, horasKey, total }) => {
    if (!total) {
      yearData[key] = new Array(12).fill(0);
    }
    if (horasKey) {
      yearData[horasKey] = new Array(12).fill(0);
    }
  });

  return yearData;
}

// Cabeçalho: "Lotação  NOME   IDENTIFICAÇÃO   DATA DE ADMISSÃO   CPF".
const HEADER_REGEX = /Lotação\s+([\w\sÀ-ÿ]+)\s+(\d+-\d+)\s+\d{2}\/\d{2}\/\d{4}\s+([\d.]+-\d+)/;

/**
 * Uma ficha pode ter mais de um vínculo (duas matrículas da mesma pessoa),
 * cada um com seu subsídio, insalubridade e noturno. Eles não podem ser
 * somados (o divisor de 150 horas vale para cada vínculo), então cada um
 * vira um cálculo separado. Páginas sem cabeçalho acompanham a anterior.
 * @returns {{ identificacao: string|null, pages: string[] }[]}
 */
export function splitByVinculo(pageTexts) {
  const groups = new Map();
  let current = null;
  for (const text of pageTexts) {
    const ident = text.match(HEADER_REGEX)?.[2] ?? current;
    current = ident;
    if (!groups.has(ident)) {
      groups.set(ident, []);
    }
    groups.get(ident).push(text);
  }
  return [...groups.entries()].map(([identificacao, pages]) => ({ identificacao, pages }));
}

/**
 * Lê a ficha inteira e devolve um resultado por vínculo.
 * @param {string[]} pageTexts
 */
export function parseFichaVinculos(pageTexts) {
  // A Ficha Cadastral tem o mesmo cabeçalho ("Ano Comp", nome, CPF), mas
  // nenhuma rubrica: geraria uma planilha zerada sem nenhum aviso.
  const joined = pageTexts.join(' ');
  if (/FICHA CADASTRAL/.test(joined) && !/FICHA FINANCEIRA/.test(joined)) {
    throw new Error('Este PDF é uma FICHA CADASTRAL, não uma ficha financeira. Baixe a Ficha Financeira no Portal do Servidor.');
  }

  // Capa ("DOC. 06 – FICHAS FINANCEIRAS") e outras páginas sem "Ano Comp"
  // não são ficha: sem isso, viravam um "vínculo" sem identificação.
  // Se nenhuma página tiver "Ano Comp", segue tudo para dar o erro de layout.
  const fichaPages = pageTexts.filter((text) => /Ano Comp:/.test(text));
  const groups = splitByVinculo(fichaPages.length ? fichaPages : pageTexts);
  return groups.map(({ identificacao, pages }) => {
    const result = parseFicha(pages);
    if (groups.length > 1) {
      result.alertas.unshift({
        ano: '',
        tipo: 'vinculos',
        mensagem: `A ficha tem ${groups.length} vínculos (identificações ${groups.map((g) => g.identificacao).join(', ')}). Cada vínculo gera uma planilha separada.`,
      });
    }
    return { identificacao, totalVinculos: groups.length, ...result };
  });
}

const EMISSAO_REGEX =/emitido via Portal do Servidor em (\d{2})\/(\d{2})\/(\d{4})/;

/**
 * PDFs juntados (ex.: "Doc. 7 - Fichas Financeiras") costumam trazer o mesmo
 * ano em mais de uma emissão; a mais antiga pode estar incompleta. Para cada
 * ano, fica só a emissão mais recente. Páginas sem data acompanham a página
 * anterior do mesmo ano.
 */
export function selectLatestEmission(pageTexts) {
  const info = [];
  let previous = null;
  for (const text of pageTexts) {
    const year = text.match(/Ano Comp:\s+(\d{4})/)?.[1] ?? null;
    const m = text.match(EMISSAO_REGEX);
    let emissao = m ? `${m[3]}-${m[2]}-${m[1]}` : null;
    if (!emissao && previous && previous.year === year) {
      emissao = previous.emissao;
    }
    previous = { year, emissao };
    info.push({ text, year, emissao });
  }

  const latest = {};
  const emissoes = {};
  for (const { year, emissao } of info) {
    if (!year || !emissao) continue;
    (emissoes[year] ??= new Set()).add(emissao);
    if (!latest[year] || emissao > latest[year]) latest[year] = emissao;
  }

  const descartes = Object.entries(emissoes)
    .filter(([, set]) => set.size > 1)
    .map(([year, set]) => ({
      ano: year,
      usada: latest[year].split('-').reverse().join('/'),
      total: set.size,
    }));

  // Página idêntica repetida também sai (mesma emissão juntada duas vezes).
  const seenText = new Set();
  const pages = info
    .filter(({ year, emissao }) => !year || !emissao || emissao === latest[year])
    .map(({ text }) => text)
    .filter((text) => !seenText.has(text) && seenText.add(text));

  return { pages, descartes };
}

/**
 * Recebe o texto de cada página da ficha e devolve os dados por ano.
 * @param {string[]} allPageTexts
 */
export function parseFicha(allPageTexts) {
  const { pages: pageTexts, descartes } = selectLatestEmission(allPageTexts);
  const anos = {};
  const alertas = [];
  const somadas = {}; // ano -> key -> [códigos]
  // ano -> key -> [{ code, values }] (mensais) ou [{ code, total }] (13º):
  // usado para as notas de "soma de rubricas" na planilha.
  const composicao = {};
  const excluidos = {}; // ano -> [{ code, name, total }]
  const seen = {}; // ano -> { valores: {code: values}, horas: Set, alertas: Set }
  let nome = null;
  let cpf = null;

  const alertar = (ano, tipo, mensagem) => {
    const id = `${ano}|${tipo}|${mensagem}`;
    if (!seen[ano]?.alertas.has(id)) {
      seen[ano]?.alertas.add(id);
      alertas.push({ ano, tipo, mensagem });
    }
  };

  for (const text of pageTexts) {
    const yearMatch = text.match(/Ano Comp:\s+(\d{4})/);
    if (!yearMatch) {
      continue;
    }
    const year = yearMatch[1];

    if (!anos[year]) {
      anos[year] = createYearData();
      seen[year] = { valores: {}, horas: new Set(), alertas: new Set() };
      somadas[year] = {};
      composicao[year] = {};
      excluidos[year] = [];
    }

    if (!nome || !cpf) {
      const match = text.match(HEADER_REGEX);
      if (match) {
        nome = match[1].trim();
        cpf = match[3].trim();
      }
    }

    const lines = parseRubricLines(text);

    // Valores (R$) primeiro, depois quantidades: a regra das horas consulta
    // os valores da mesma rubrica.
    const ordered = [
      ...lines.filter((line) => line.isMonetary),
      ...lines.filter((line) => !line.isMonetary),
    ];

    for (const line of ordered) {
      const { base, code, name, values, isMonetary } = line;
      const rubrica = RUBRICAS.find((r) => r.base === base && r.nome === name);

      // Conferência: soma dos 12 meses + 13ª coluna deve bater com o Total.
      if (isMonetary && values.length >= 14) {
        const soma = values.slice(0, 13).reduce((acc, value) => acc + value, 0);
        if (Math.abs(soma - values[13]) > 0.01) {
          alertar(year, 'conferencia', `${code} ${name}: soma das colunas (${formatBRL(soma)}) diferente do Total (${formatBRL(values[13])}). Conferir a leitura do PDF.`);
        }
      }

      if (CODIGOS_EXCLUIDOS[code]) {
        if (isMonetary) {
          const total = values[13] ?? values.reduce((acc, value) => acc + value, 0);
          if (!excluidos[year].some((item) => item.code === code)) {
            excluidos[year].push({ code, name, total });
          }
          alertar(year, 'excluido', `${code} ${name} (R$ ${formatBRL(total)}) não somado: ${CODIGOS_EXCLUIDOS[code]}`);
        }
        continue;
      }

      if (!rubrica) {
        if (isMonetary && Number(base) < LIMITE_VANTAGENS && PALAVRAS_RELEVANTES.test(name)) {
          alertar(year, 'nao_mapeado', `${code} ${name} parece relevante, mas não está mapeado e foi ignorado.`);
        }
        continue;
      }

      const { key, horasKey, total } = rubrica;

      if (isMonetary) {
        if (seen[year].valores[code]) {
          // Mesmo código de novo no mesmo ano e emissão, com outros valores:
          // pode ser segundo vínculo. Não soma (evita contar em dobro), mas avisa.
          if (seen[year].valores[code].join('|') !== values.join('|')) {
            alertar(year, 'duplicado', `${code} ${name} aparece mais de uma vez no ano com valores diferentes (segundo vínculo?). Só a primeira ocorrência foi usada. Conferir.`);
          }
          continue;
        }
        seen[year].valores[code] = values;

        if (total) {
          // Coluna "Total": inclui o 13º pago num mês comum (ex.: 200.67 em dezembro).
          const lineTotal = values.length >= 14
            ? values[13]
            : values.reduce((acc, value) => acc + value, 0);
          anos[year][key] += lineTotal;
          (composicao[year][key] ??= []).push({ code, total: lineTotal });
        } else {
          for (let idx = 0; idx < 12; idx++) {
            anos[year][key][idx] += values[idx] || 0;
          }
          (composicao[year][key] ??= []).push({ code, values: values.slice(0, 12) });
        }

        (somadas[year][key] ??= []).push(code);
        continue;
      }

      // Quantidades (horas), só para rubricas que as usam.
      if (!horasKey || seen[year].horas.has(code)) {
        continue;
      }
      seen[year].horas.add(code);

      // Nas rubricas de diferença/retroativo (ex.: 140.34) a "quantidade" é o
      // valor em reais sem centavos, não horas trabalhadas. Ignora.
      const money = seen[year].valores[code];
      const months = values.slice(0, 12);
      const mirrorsMoney = money
        && months.some((hours) => hours > 0)
        && months.every((hours, idx) => hours === 0 || hours === Math.trunc(money[idx] || 0));

      if (mirrorsMoney) {
        continue;
      }

      for (let idx = 0; idx < 12; idx++) {
        anos[year][horasKey][idx] += months[idx] || 0;
      }
    }
  }

  // Arredonda resíduos de ponto flutuante e gera alertas por ano.
  for (const [year, yearData] of Object.entries(anos)) {
    yearData['13_salario'] = round(yearData['13_salario']);
    RUBRICAS.forEach(({ key, horasKey, total }) => {
      if (!total) {
        yearData[key] = yearData[key].map(round);
      }
      if (horasKey) {
        yearData[horasKey] = yearData[horasKey].map(round);
      }
    });

    const meses = yearData.subsidio.filter((value) => value > 0).length;
    if (meses > 0 && meses < 12) {
      alertar(year, 'meses', `Subsídio em ${meses} de 12 meses. "Meses trabalhados" (13º) usa os meses com subsídio pago: conferir se o ano foi parcial.`);
    }
  }

  for (const { ano, usada, total } of descartes) {
    alertas.push({ ano, tipo: 'emissoes', mensagem: `O ano aparece em ${total} emissões da ficha. Usada a mais recente (${usada}).` });
  }

  if (!nome || !cpf) {
    alertas.push({ ano: '', tipo: 'identificacao', mensagem: 'Nome ou CPF não encontrados na ficha.' });
  }

  const reu = detectReu(pageTexts);
  if (!reu) {
    alertas.push({ ano: '', tipo: 'identificacao', mensagem: 'Órgão não identificado no cabeçalho: preencher o Réu à mão.' });
  }

  return {
    nome,
    cpf,
    reu,
    anos,
    alertas,
    somadas,
    composicao,
    excluidos,
  };
}
