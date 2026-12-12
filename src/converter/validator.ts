import fs from 'fs';
import JSZip from 'jszip';
import { ValidationIssue, ValidationResult } from '../types';

export async function validateEpub(epubFilePath: string): Promise<ValidationResult> {
  const issues: ValidationIssue[] = [];

  if (!fs.existsSync(epubFilePath)) {
    return {
      valid: false,
      issues: [{ severity: 'error', message: `EPUB file not found: ${epubFilePath}` }]
    };
  }

  try {
    const data = fs.readFileSync(epubFilePath);
    const zip = await JSZip.loadAsync(data);

    // 1. Check mimetype file
    const mimetypeFile = zip.file('mimetype');
    if (!mimetypeFile) {
      issues.push({ severity: 'error', message: 'Missing mimetype file' });
    } else {
      const mimeText = (await mimetypeFile.async('string')).trim();
      if (mimeText !== 'application/epub+zip') {
        issues.push({ severity: 'error', message: `Invalid mimetype content: "${mimeText}" (expected "application/epub+zip")` });
      }
    }

    // 2. Check META-INF/container.xml
    const containerFile = zip.file('META-INF/container.xml');
    if (!containerFile) {
      issues.push({ severity: 'error', message: 'Missing META-INF/container.xml' });
    } else {
      const containerText = await containerFile.async('string');
      if (!containerText.includes('full-path="OEBPS/content.opf"') && !containerText.includes('full-path=')) {
        issues.push({ severity: 'error', message: 'META-INF/container.xml does not declare a valid rootfile path' });
      }
    }

    // 3. Check OPF package file (follow container.xml rootfile, fall back to any *.opf)
    let rootfilePath = '';
    if (containerFile) {
      const containerText = await containerFile.async('string');
      const m = containerText.match(/full-path\s*=\s*["']([^"']+)["']/);
      if (m) rootfilePath = m[1];
    }
    const anyOpf = Object.keys(zip.files).find(n => /\.opf$/i.test(n) && !zip.files[n].dir);
    const opfFile =
      (rootfilePath ? zip.file(rootfilePath) : null) ||
      zip.file('OEBPS/content.opf') ||
      zip.file('content.opf') ||
      (anyOpf ? zip.file(anyOpf) : null);
    if (!opfFile) {
      issues.push({ severity: 'error', message: 'Missing OPF package document' });
    } else {
      const opfText = await opfFile.async('string');
      if (!opfText.includes('<dc:language>') && !opfText.includes('<dc:language ')) {
        issues.push({ severity: 'error', message: 'OPF metadata is missing <dc:language>' });
      }
      if (!opfText.includes('<dc:title>') && !opfText.includes('<dc:title ')) {
        issues.push({ severity: 'error', message: 'OPF metadata is missing <dc:title>' });
      }
      if (!opfText.includes('<manifest>') || !opfText.includes('<spine')) {
        issues.push({ severity: 'error', message: 'OPF document is missing <manifest> or <spine>' });
      }
    }
  } catch (err) {
    issues.push({
      severity: 'error',
      message: `Failed to read or decompress EPUB archive: ${(err as Error).message}`
    });
  }

  const hasError = issues.some(i => i.severity === 'error');
  return {
    valid: !hasError,
    issues
  };
}
