import fs from 'fs';
import path from 'path';

import paths from '../config/paths.js';

const COLUMNS = ['Arquivo', 'Cliente', 'Status', 'Planilha', 'Anos lidos', 'Rubricas somadas', 'Ano do alerta', 'Tipo do alerta', 'Alerta'];

function csvCell(value) {
  const text = String(value ?? '');
  return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Grava relatorios/relatorio-AAAA-MM-DD_HH-MM.csv (separador ";", abre
 * direto no Excel em português). Uma linha por alerta; arquivo sem alerta
 * ocupa uma linha só.
 */
export function writeReport({ report }) {
  fs.mkdirSync(paths.script.reportsDirectory, { recursive: true });

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const reportPath = path.join(paths.script.reportsDirectory, `relatorio-${stamp}.csv`);

  const rows = [COLUMNS];
  for (const entry of report) {
    const base = [entry.arquivo, entry.cliente, entry.status, entry.planilha, entry.anos, entry.somadas];
    if (!entry.alertas.length) {
      rows.push([...base, '', '', '']);
    }
    for (const { ano, tipo, mensagem } of entry.alertas) {
      rows.push([...base, ano, tipo, mensagem]);
    }
  }

  const csv = rows.map((row) => row.map(csvCell).join(';')).join('\r\n');
  fs.writeFileSync(reportPath, `﻿${csv}\r\n`, 'utf-8');

  return reportPath;
}
