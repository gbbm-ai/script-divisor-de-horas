import path from 'path';
import { pathToFileURL } from 'url';

// Script
const currentDirectory = process.cwd();
const inputDirectory = path.join(currentDirectory, 'input');
const processedDirectory = path.join(inputDirectory, 'processados');
const reportsDirectory = path.join(currentDirectory, 'relatorios');

// PDF.js
const workerSrc = pathToFileURL(
  path.join(currentDirectory, 'node_modules/pdfjs-dist/build/pdf.worker.mjs')
).href;
const standardFontDataUrl = pathToFileURL(
  path.join(currentDirectory, 'node_modules/pdfjs-dist/standard_fonts/')
).href;

// Google
const clientSecret = path.resolve(currentDirectory, 'keys/secret.json');
const token = path.resolve(currentDirectory, 'keys/token.json');

export default {
  script: {
    currentDirectory,
    inputDirectory,
    processedDirectory,
    reportsDirectory,
    pdfPath: ({ file }) => path.join(inputDirectory, file),
    pdfPathUrl: ({ pdfPath }) => pathToFileURL(pdfPath).href,
  },
  pdfjs: {
    workerSrc,
    standardFontDataUrl,
  },
  google: {
    outputDirectoryId: '1GlYUwuO8u4nuhbyp2l8WMqKsvoklVAmf',
    spreadsheetTemplateId: '1Bd1gsrSI7mYvdtIekKOlyGor9QR0BFuH9t9E7g4Wm7s',
    clientSecret,
    token,
  }
}
