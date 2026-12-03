import fs from 'fs';
import path from 'path';

import paths from './config/paths.js';

import { extractDataFromPdf } from './utils/extract-data-from-pdf.js';
import { writeReport } from './utils/report.js';

import {
  authenticate,
  calcularPeriodo,
  createGoogleServices,
  duplicateSpreadsheet,
  populateSpreadsheet,
} from './services/google.js';
import { competencia, filtrarPeloPeriodo } from './services/periodo.js';

function moveToProcessed(pdfPath) {
  fs.mkdirSync(paths.script.processedDirectory, { recursive: true });

  const { name, ext } = path.parse(pdfPath);
  let destination = path.join(paths.script.processedDirectory, `${name}${ext}`);
  if (fs.existsSync(destination)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    destination = path.join(paths.script.processedDirectory, `${name} (${stamp})${ext}`);
  }

  fs.renameSync(pdfPath, destination);
}

function summarizeSums(somadas) {
  return Object.entries(somadas)
    .flatMap(([year, keys]) => Object.entries(keys)
      .filter(([, codes]) => codes.length > 1)
      .map(([key, codes]) => `${year} ${key}: ${codes.join(' + ')}`))
    .join(' | ');
}

async function main() {
  const files = fs.readdirSync(paths.script.inputDirectory)
    .filter((file) => file.toLowerCase().endsWith('.pdf'));

  if (!files.length) {
    console.log('Nenhum PDF encontrado na pasta input/.');
    return;
  }

  const auth = await authenticate();

  const {
    sheets,
    drive,
  } = await createGoogleServices({ auth });

  const report = [];

  for (const file of files) {
    const pdfPath = paths.script.pdfPath({ file });

    console.log(`\nProcessando o arquivo: ${file}`);

    let vinculos;
    try {
      vinculos = await extractDataFromPdf({ pdfPath });
    } catch (error) {
      console.error(`  ERRO em ${file}: ${error.message}`);
      report.push({
        arquivo: file, cliente: '', status: 'ERRO', planilha: '', anos: '', somadas: '',
        alertas: [{ ano: '', tipo: 'erro', mensagem: error.message }],
      });
      continue;
    }

    let allOk = true;

    // Normalmente um vínculo; com dois ou mais, uma planilha para cada.
    for (const extracted of vinculos) {
      const { nome, anos, alertas, somadas, identificacao, totalVinculos } = extracted;
      const sufixo = totalVinculos > 1 ? ` - Ident. ${identificacao}` : '';
      const entry = {
        arquivo: file,
        cliente: `${nome || ''}${sufixo}`,
        status: 'ERRO',
        planilha: '',
        anos: Object.keys(anos).join(', '),
        somadas: summarizeSums(somadas),
        alertas: [...alertas],
      };
      report.push(entry);

      if (sufixo) {
        console.log(`  Vínculo ${identificacao}:`);
      }

      try {
        if (!Object.keys(anos).length) {
          throw new Error('Nenhum ano de competência encontrado. O PDF está no layout esperado?');
        }

        // Nenhuma rubrica lida em nenhum ano: não é ficha financeira (ou o
        // layout mudou). Não cria planilha zerada.
        if (!Object.values(somadas).some((keys) => Object.keys(keys).length)) {
          throw new Error('Nenhuma rubrica de remuneração (subsídio, insalubridade, noturno, 13º) encontrada. O PDF é mesmo uma ficha financeira?');
        }

        // Período do cálculo (início 5 anos antes; fim na correção). Calculado
        // antes de criar a planilha para mostrar só o que entra no cálculo.
        const geradoEm = new Date();
        const calculo = calcularPeriodo({ anos, geradoEm });
        const { period, firstYear, lastYear } = calculo;
        const filtrado = filtrarPeloPeriodo({ alertas, somadas, composicao: extracted.composicao }, calculo);
        entry.alertas = filtrado.alertas;
        entry.somadas = summarizeSums(filtrado.somadas);

        const inicio = competencia(period.prescricao);
        if (!period.months.length) {
          entry.alertas.push({ ano: '', tipo: 'periodo', mensagem: 'A ficha não tem meses com valores: a aba de diferenças ficará vazia.' });
        } else {
          const de = competencia(period.months[0]);
          const ate = competencia(period.months[period.months.length - 1]);
          console.log(`  Período: ${de} a ${ate}${period.corrigido ? ' (correção implantada no último mês)' : ' (sem correção na ficha)'}.`);
          if (period.months.some(({ prescrito }) => prescrito)) {
            console.log(`  Prescrição quinquenal: meses antes de ${inicio} ficam no cálculo, em cinza e com nota.`);
          }
          console.log(`  Abas de 13º e férias: ${lastYear >= firstYear ? `${firstYear} a ${lastYear}` : 'nenhum ano completo antes da correção'}.`);
          if (period.fichaComecaDepois) {
            entry.alertas.push({ ano: '', tipo: 'periodo', mensagem: `A ficha só começa em ${de}, depois do marco da prescrição (${inicio}): conferir se faltam fichas anteriores.` });
          }
          if (!period.corrigido) {
            entry.alertas.push({ ano: '', tipo: 'periodo', mensagem: `Devido nunca igualou o pago até ${ate}: sem data final da correção (astreintes). Conferir.` });
          }
        }

        if (entry.somadas) {
          console.log(`  Rubricas somadas: ${entry.somadas}`);
        }
        entry.alertas.forEach(({ ano, mensagem }) => console.log(`  ALERTA${ano ? ` ${ano}` : ''}: ${mensagem}`));
        if (filtrado.removidos) {
          console.log(`  (${filtrado.removidos} alerta(s) de anos fora do período omitido(s).)`);
        }

        const spreadsheet = await duplicateSpreadsheet({
          drive,
          parentDirectoryId: paths.google.outputDirectoryId,
          spreadsheetId: paths.google.spreadsheetTemplateId,
          newName: `${nome || path.parse(file).name}${sufixo} - Divisor de horas`,
        });
        entry.planilha = spreadsheet.url;

        const { pendencias = [] } = await populateSpreadsheet({
          sheets,
          spreadsheetId: spreadsheet.id,
          data: extracted,
          geradoEm,
        });
        // Pendências do Terço de férias (razão do 133, subsídio zero, dois
        // períodos pagos juntos): também ficam em nota na própria linha.
        pendencias.forEach(({ ano, mensagem }) => {
          console.log(`  ALERTA ${ano}: ${mensagem}`);
          entry.alertas.push({ ano: String(ano), tipo: 'terco', mensagem });
        });

        entry.status = 'OK';
      } catch (error) {
        // Um problema não interrompe os demais.
        allOk = false;
        console.error(`  ERRO em ${file}${sufixo}: ${error.message}`);
        entry.alertas.push({ ano: '', tipo: 'erro', mensagem: error.message });
      }
    }

    if (allOk) {
      moveToProcessed(pdfPath);
    }
  }

  const reportPath = writeReport({ report });
  const ok = report.filter(({ status }) => status === 'OK').length;
  const withAlerts = report.filter(({ alertas }) => alertas.length).length;

  console.log(`\nProcesso concluído. ${ok} de ${report.length} planilha(s) criada(s).`);
  if (withAlerts) {
    console.log(`${withAlerts} arquivo(s) com alertas: revise antes de usar o cálculo.`);
  }
  console.log(`Relatório: ${reportPath}`);
  console.log('PDFs processados com sucesso foram movidos para input/processados/.');
}

main()
  .catch((error) => console.error(error));
