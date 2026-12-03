import fs from 'fs';
import http from 'http';
import open from 'open';
import { google } from 'googleapis';

import paths from '../config/paths.js';
import {
  TABS,
  YEAR_ROW_BUILDERS,
  buildNegativeNotes,
  diferencaFormula,
  buildSumNotes,
  buildPrescricaoMarks,
  buildTercoFill,
  mergeNotes,
} from './annotations.js';
import {
  annualYears,
  buildPeriod,
  competencia,
  mesesTrabalhados,
  ultimoDiaDoMes,
} from './periodo.js';

const credentials = JSON.parse(fs.readFileSync(paths.google.clientSecret, 'utf-8'));
const { version: SCRIPT_VERSION } = JSON.parse(
  fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8'),
);

const scopes = ['https://www.googleapis.com/auth/drive'];

// Parâmetros da tese. Ficam aqui (e não dentro das fórmulas) para poderem
// ser trocados sem procurar no código.
const DIVISOR_HORAS = 150;
const PERCENTUAL_NOTURNO = '0,5'; // 50%, no formato da planilha (pt-BR)

// Anos das abas "Gratificação natalina" e "Terço de férias" no modelo: 2016
// a 2024. Em cada planilha gerada ficam só os anos do período (ver
// services/periodo.js): as linhas de fora são apagadas e os anos depois de
// 2024 acrescentados (o modelo não é alterado).
const FIRST_YEAR = 2016;
const TEMPLATE_LAST_YEAR = 2024;

function saveToken(tokens) {
  fs.writeFileSync(paths.google.token, JSON.stringify(tokens));
}

async function authenticateWithSavedToken({ client_id, client_secret }) {
  const saved = JSON.parse(fs.readFileSync(paths.google.token, 'utf-8'));
  const oAuth2Client = new google.auth.OAuth2(client_id, client_secret, 'http://localhost');
  oAuth2Client.setCredentials(saved);

  // Sempre que o Google renovar o acesso, grava o token novo (mantendo o
  // refresh_token, que só vem no primeiro login).
  oAuth2Client.on('tokens', (tokens) => {
    saveToken({ ...saved, ...tokens });
  });

  // Força a renovação agora, se o token estiver vencido, antes de seguir.
  await oAuth2Client.getAccessToken();

  return oAuth2Client;
}

function authenticateInBrowser({ client_id, client_secret }) {
  return new Promise((resolve, reject) => {
    let oAuth2Client;

    const server = http.createServer(async (request, response) => {
      const query = new URL(request.url, 'http://localhost').searchParams;
      const code = query.get('code');

      if (!code) {
        response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Erro na autenticação. Código não recebido.');
        return;
      }

      try {
        const { tokens } = await oAuth2Client.getToken(code);
        oAuth2Client.setCredentials(tokens);
        saveToken(tokens);
        console.log('Token salvo com sucesso.');

        response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Autenticação concluída! Pode fechar esta janela.');

        server.close();
        resolve(oAuth2Client);
      } catch (error) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Erro ao autenticar. Consulte o terminal para mais detalhes.');

        server.close();
        reject(error);
      }
    });

    // Porta 0: o sistema escolhe uma porta livre (a 80 costuma exigir
    // administrador no Windows ou já estar em uso).
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      oAuth2Client = new google.auth.OAuth2(client_id, client_secret, `http://127.0.0.1:${port}`);

      const authUrl = oAuth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: scopes,
      });

      console.log('Autorize através desta URL:', authUrl);
      open(authUrl);
    });
  });
}

export async function authenticate() {
  const {
    client_secret,
    client_id,
  } = credentials.installed;

  if (fs.existsSync(paths.google.token)) {
    try {
      return await authenticateWithSavedToken({ client_id, client_secret });
    } catch (error) {
      console.log(`Token salvo inválido (${error.message}). Será necessário autorizar de novo.`);
      fs.unlinkSync(paths.google.token);
    }
  }

  return authenticateInBrowser({ client_id, client_secret });
}

export async function createGoogleServices({ auth }) {
  const sheets = google.sheets({
    auth,
    version: 'v4',
  });
  const drive = google.drive({
    auth,
    version: 'v3',
  });

  return {
    sheets,
    drive,
  };
}

export async function duplicateSpreadsheet({
  drive,
  parentDirectoryId,
  spreadsheetId,
  newName,
}) {
  const response = await drive.files.copy({
    fileId: spreadsheetId,
    requestBody: {
      name: newName,
      parents: [parentDirectoryId],
    },
    supportsAllDrives: true,
  });

  const url = `https://docs.google.com/spreadsheets/d/${response.data.id}/edit`;
  console.log(`Planilha criada: ${url}`);

  return {
    id: response.data.id,
    url,
  };
}

const AN = "'Diferença do adicional noturno'";

// Cinza claro para meses e anos alcançados pela prescrição quinquenal.
const COR_PRESCRITO = { red: 0.9, green: 0.9, blue: 0.9 };

// Linha de cada ano no modelo, antes de qualquer ajuste (2016 = linha 2).
const templateRowOfYear = (year) => year - FIRST_YEAR + 2;

/**
 * Deixa as abas anuais só com os anos firstYear..lastYear, a partir da
 * linha 2 (regras 1 e 4): apaga as linhas do modelo fora do período e
 * acrescenta, com a mesma formatação, os anos depois de 2024.
 */
async function layoutYearTabs({
  sheets,
  spreadsheetId,
  firstYear,
  lastYear,
}) {
  const { data } = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties(sheetId,title,gridProperties.rowCount)',
  });

  const requests = [];
  const hasYears = lastYear !== null && lastYear >= firstYear;

  for (const title of Object.keys(YEAR_ROW_BUILDERS)) {
    const sheet = data.sheets.find(({ properties }) => properties.title === title);
    if (!sheet) {
      continue;
    }
    const { sheetId, gridProperties } = sheet.properties;
    const templateLastRow = templateRowOfYear(TEMPLATE_LAST_YEAR);

    if (!hasYears) {
      // Nenhum ano completo antes da correção: fica uma linha vazia.
      requests.push({
        deleteDimension: {
          range: { sheetId, dimension: 'ROWS', startIndex: 2, endIndex: templateLastRow },
        },
      });
      continue;
    }

    // 1) Anos depois do modelo: mais linhas, com a formatação da linha de 2024.
    const neededLastRow = templateRowOfYear(Math.max(lastYear, TEMPLATE_LAST_YEAR));
    if (lastYear > TEMPLATE_LAST_YEAR) {
      if (gridProperties.rowCount < neededLastRow) {
        requests.push({
          appendDimension: {
            sheetId,
            dimension: 'ROWS',
            length: neededLastRow - gridProperties.rowCount,
          },
        });
      }
      requests.push({
        copyPaste: {
          source: { sheetId, startRowIndex: templateLastRow - 1, endRowIndex: templateLastRow },
          destination: { sheetId, startRowIndex: templateLastRow, endRowIndex: neededLastRow },
          pasteType: 'PASTE_FORMAT',
        },
      });
    }

    // 2) Apaga de baixo para cima: anos depois do último...
    if (lastYear < TEMPLATE_LAST_YEAR) {
      requests.push({
        deleteDimension: {
          range: {
            sheetId,
            dimension: 'ROWS',
            startIndex: templateRowOfYear(lastYear + 1) - 1,
            endIndex: templateLastRow,
          },
        },
      });
    }
    // ... e anos do modelo antes do primeiro ano da ficha. Ficha anterior a
    // 2016: linhas novas no topo, com a formatação da linha de 2016.
    if (firstYear < FIRST_YEAR) {
      requests.push({
        insertDimension: {
          range: { sheetId, dimension: 'ROWS', startIndex: 1, endIndex: 1 + (FIRST_YEAR - firstYear) },
          inheritFromBefore: false,
        },
      });
    }
    if (firstYear > FIRST_YEAR) {
      requests.push({
        deleteDimension: {
          range: {
            sheetId,
            dimension: 'ROWS',
            startIndex: 1,
            endIndex: templateRowOfYear(firstYear) - 1,
          },
        },
      });
    }
  }

  if (requests.length) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests },
    });
  }

  return hasYears;
}


/** Período do cálculo (regras 1 e 2) e anos das abas anuais (regra 4). */
export function calcularPeriodo({ anos, geradoEm = new Date() }) {
  const period = buildPeriod({
    anos,
    geradoEm,
    divisor: DIVISOR_HORAS,
    percentual: Number(PERCENTUAL_NOTURNO.replace(',', '.')),
  });
  return { period, ...annualYears(period, anos) };
}

export async function populateSpreadsheet({
  sheets,
  spreadsheetId,
  data,
  geradoEm = new Date(),
}) {
  const {
    nome,
    cpf,
    reu,
    anos,
    composicao,
    excluidos,
  } = data;

  // A aba "Dados principais" do modelo tem 5 colunas: cria a coluna F
  // para a versão do script (o Google não cria colunas automaticamente).
  const { data: meta } = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties(sheetId,title,gridProperties.columnCount)',
  });
  const mainSheet = meta.sheets.find(({ properties }) => properties.title === 'Dados principais');
  if (mainSheet && mainSheet.properties.gridProperties.columnCount < 6) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{
          appendDimension: {
            sheetId: mainSheet.properties.sheetId,
            dimension: 'COLUMNS',
            length: 6 - mainSheet.properties.gridProperties.columnCount,
          },
        }],
      },
    });
  }

  // Nome, CPF e versão do script (para saber depois qual versão gerou o cálculo).
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: 'RAW',
      data: [
        { range: "'Dados principais'!C2:D2", values: [[nome, cpf]] },
        ...(reu ? [{ range: "'Dados principais'!E2", values: [[reu]] }] : []),
        {
          range: "'Dados principais'!F1:F2",
          values: [['Versão do script'], [`${SCRIPT_VERSION} (${geradoEm.toLocaleDateString('pt-BR')})`]],
        },
      ],
    },
  });

  const { period, firstYear, lastYear } = calcularPeriodo({ anos, geradoEm });
  const { months } = period;
  const rowOfYear = (year) => year - firstYear + 2;

  // Aba de diferenças: só os meses do período.
  const diferenca = months.map(({ year, month, row }) => {
    const fields = anos[year];
    return [
      `01/${String(month + 1).padStart(2, '0')}/${year}`,
      fields.subsidio[month] || 0,
      fields.insalubridade[month] || 0,
      fields.complemento_constitucional[month] || 0,
      fields.adicional_de_ferias[month] || 0,
      `=B${row}+C${row}+D${row}`,
      fields.horas_adicional_noturno[month] || 0,
      `=G${row}*(${PERCENTUAL_NOTURNO}*(F${row}/${DIVISOR_HORAS}))`,
      fields.adicional_noturno[month] || 0,
      diferencaFormula(row),
    ];
  });

  if (diferenca.length) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${AN}!A2`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: diferenca },
    });
  }

  // Abas anuais: uma linha por ano completo do período.
  const hasYears = await layoutYearTabs({ sheets, spreadsheetId, firstYear, lastYear });
  const meses = {};
  if (hasYears) {
    const yearly = [];
    for (let year = firstYear; year <= lastYear; year++) {
      meses[year] = mesesTrabalhados(year, anos, composicao);
      const row = rowOfYear(year);
      yearly.push({
        range: `'${TABS.gratificacao}'!A${row}`,
        values: [YEAR_ROW_BUILDERS[TABS.gratificacao](year, row, {
          decimo: anos[year]?.['13_salario'] ?? 0,
          meses: meses[year],
        })],
      });
      yearly.push({
        range: `'${TABS.terco}'!A${row}`,
        values: [YEAR_ROW_BUILDERS[TABS.terco](year, row)],
      });
    }
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: 'USER_ENTERED', data: yearly },
    });
  } else {
    await sheets.spreadsheets.values.batchClear({
      spreadsheetId,
      requestBody: { ranges: [`'${TABS.gratificacao}'!A2:Z2`, `'${TABS.terco}'!A2:Z2`] },
    });
  }

  // Terço de férias: uma linha por pagamento de férias, divisor pela razão
  // 133 ÷ subsídio (férias depois do período não entram).
  const terco = hasYears
    ? buildTercoFill({ anos, months, rowOfYear, firstYear, lastYear, composicao })
    : { inserts: [], values: [], notes: [], pendencias: [] };

  if (terco.inserts.length) {
    // Ano com mais de uma férias: uma linha a mais por férias, logo abaixo
    // da linha do ano, com a mesma formatação.
    const { data: tercoMeta } = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'sheets.properties(sheetId,title)',
    });
    const tercoSheet = tercoMeta.sheets.find(({ properties }) => properties.title === TABS.terco);
    if (tercoSheet) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: terco.inserts.map(({ afterRow, count }) => ({
            insertDimension: {
              range: {
                sheetId: tercoSheet.properties.sheetId,
                dimension: 'ROWS',
                startIndex: afterRow,
                endIndex: afterRow + count,
              },
              inheritFromBefore: true,
            },
          })),
        },
      });
    }
  }

  if (terco.values.length) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data: terco.values.flatMap(({ row, cells }) => Object.entries(cells)
          .map(([column, value]) => ({ range: `'${TABS.terco}'!${column}${row}`, values: [[value]] }))),
      },
    });
  }

  // Prescrição quinquenal: linhas prescritas em cinza, com nota no marco.
  const prescricao = buildPrescricaoMarks({
    months,
    prescricao: period.prescricao,
    geradoEm,
    firstYear,
    lastYear: hasYears ? lastYear : null,
    rowOfYear,
    tercoRowOfYear: terco.finalRowOfYear ?? rowOfYear,
  });
  await shadeRows({ sheets, spreadsheetId, ranges: prescricao.grayRanges });

  // Astreíntes: "Data final" = competência em que a correção foi implantada.
  const astreintesNotes = await fillAstreintes({ sheets, spreadsheetId, period });

  await annotateSpreadsheet({
    sheets,
    spreadsheetId,
    notes: [
      ...buildSumNotes({
        anos, composicao, excluidos, rowOfYear, firstYear, lastYear: hasYears ? lastYear : -Infinity, months, meses,
      }),
      ...terco.notes,
      ...prescricao.notes,
      ...astreintesNotes,
    ],
  });

  return { period, firstYear, lastYear, pendencias: terco.pendencias };
}

/** Fundo cinza nas linhas prescritas (só a cor de fundo; o resto da formatação fica). */
async function shadeRows({ sheets, spreadsheetId, ranges }) {
  if (!ranges.length) {
    return;
  }
  const { data: meta } = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties(sheetId,title)',
  });
  const sheetIds = Object.fromEntries(meta.sheets.map(({ properties }) => [properties.title, properties.sheetId]));
  const requests = ranges
    .filter(({ tab }) => sheetIds[tab] !== undefined)
    .map(({ tab, startRow, endRow, endCol }) => ({
      repeatCell: {
        range: {
          sheetId: sheetIds[tab],
          startRowIndex: startRow - 1,
          endRowIndex: endRow,
          startColumnIndex: 0,
          endColumnIndex: endCol,
        },
        cell: { userEnteredFormat: { backgroundColor: COR_PRESCRITO } },
        fields: 'userEnteredFormat.backgroundColor',
      },
    }));
  if (requests.length) {
    await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  }
}

/**
 * Grava a "Data final" da aba de astreintes (regra 7): último dia da
 * competência em que o devido passou a ser igual ao pago, com nota.
 */
async function fillAstreintes({ sheets, spreadsheetId, period }) {
  const { data: meta } = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties(title)',
  });
  const title = meta.sheets
    .map(({ properties }) => properties.title)
    .find((t) => /^astre/i.test(t));
  if (!title) {
    return [];
  }

  const { data: header } = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `'${title}'!A1:Z1`,
  });
  const col = (header.values?.[0] || []).findIndex((cell) => /data final/i.test(String(cell)));
  if (col < 0) {
    return [];
  }
  const letter = String.fromCharCode(65 + col);

  if (!period.corrigido) {
    return [{
      tab: title,
      row: 2,
      col,
      text: 'A ficha não mostra a correção (devido nunca igualou o pago): preencher a data final à mão. Conferir.',
    }];
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `'${title}'!${letter}2`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [[ultimoDiaDoMes(period.fim)]] },
  });

  return [{
    tab: title,
    row: 2,
    col,
    text: `Correção implantada na folha de ${competencia(period.fim)} (primeiro mês com devido igual ao pago). `
      + 'O dia exato não aparece na ficha: usado o último dia do mês. Conferir.',
  }];
}

// Colunas de diferença destacadas em vermelho quando negativas (índice 0 = A).
const NEGATIVE_HIGHLIGHT = {
  [TABS.diferenca]: 9, // J
  [TABS.gratificacao]: 7, // H
  [TABS.terco]: 10, // K
};

/**
 * Lê os valores já calculados, marca os negativos com nota "Conferir",
 * grava todas as notas e destaca negativos em vermelho (formatação
 * condicional, que continua valendo se alguém editar a planilha depois).
 */
async function annotateSpreadsheet({
  sheets,
  spreadsheetId,
  notes,
}) {
  const calcTabs = [TABS.diferenca, TABS.gratificacao, TABS.terco];

  const { data: computed } = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: calcTabs.map((tab) => `'${tab}'!A1:Z`),
    valueRenderOption: 'UNFORMATTED_VALUE',
  });
  const valuesByTab = Object.fromEntries(
    computed.valueRanges.map((range, idx) => [calcTabs[idx], range.values || []]),
  );

  const allNotes = mergeNotes([...notes, ...buildNegativeNotes(valuesByTab)]);

  const { data: meta } = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties(sheetId,title)',
  });
  const sheetIds = Object.fromEntries(
    meta.sheets.map(({ properties }) => [properties.title, properties.sheetId]),
  );

  const requests = allNotes
    .filter(({ tab }) => sheetIds[tab] !== undefined)
    .map(({ tab, row, col, text }) => ({
      updateCells: {
        start: { sheetId: sheetIds[tab], rowIndex: row - 1, columnIndex: col },
        rows: [{ values: [{ note: text }] }],
        fields: 'note',
      },
    }));

  for (const [tab, col] of Object.entries(NEGATIVE_HIGHLIGHT)) {
    if (sheetIds[tab] === undefined) {
      continue;
    }
    requests.push({
      addConditionalFormatRule: {
        index: 0,
        rule: {
          ranges: [{
            sheetId: sheetIds[tab],
            startRowIndex: 1,
            startColumnIndex: col,
            endColumnIndex: col + 1,
          }],
          booleanRule: {
            condition: { type: 'NUMBER_LESS', values: [{ userEnteredValue: '0' }] },
            format: {
              textFormat: { foregroundColor: { red: 0.75, green: 0.1, blue: 0.1 }, bold: true },
            },
          },
        },
      },
    });
  }

  if (requests.length) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests },
    });
  }

  const negatives = allNotes.filter(({ text }) => text.includes('Conferir: valor negativo')).length;
  console.log(`  Notas na planilha: ${allNotes.length} (${negatives} valor(es) negativo(s) para conferir).`);
}
