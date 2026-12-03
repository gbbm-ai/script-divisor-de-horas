import {
  getDocument,
  GlobalWorkerOptions,
} from 'pdfjs-dist/build/pdf.mjs';

import paths from '../config/paths.js';
import { parseFichaVinculos } from './parse-ficha.js';

GlobalWorkerOptions.workerSrc = paths.pdfjs.workerSrc;

/**
 * Lê o PDF e devolve um resultado por vínculo (normalmente só um).
 */
export async function extractDataFromPdf({ pdfPath }) {
  const pdf = await getDocument({
    url: paths.script.pdfPathUrl({ pdfPath }),
    standardFontDataUrl: paths.pdfjs.standardFontDataUrl,
    verbosity: 0,
  }).promise;

  const pageTexts = [];
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    pageTexts.push(textContent.items.map((item) => item.str).join(' '));
  }

  await pdf.destroy();

  return parseFichaVinculos(pageTexts);
}
