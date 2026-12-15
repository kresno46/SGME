import { z } from 'zod';

/** Pesan error default Zod dalam bahasa Indonesia (dipakai API & dashboard). */
export function indonesianError(issue: z.core.$ZodRawIssue): string | undefined {
  switch (issue.code) {
    case 'invalid_type':
      return issue.input === undefined || issue.input === null
        ? 'Wajib diisi'
        : 'Tipe data tidak valid';
    case 'invalid_value':
      return 'Pilihan tidak valid';
    case 'invalid_format':
      if (issue.format === 'email') return 'Format email tidak valid';
      if (issue.format === 'uuid') return 'ID tidak valid';
      if (issue.format === 'url') return 'URL tidak valid';
      return 'Format tidak valid';
    case 'too_small':
      if (issue.origin === 'string')
        return issue.minimum === 1 ? 'Wajib diisi' : `Minimal ${issue.minimum} karakter`;
      return `Minimal ${issue.minimum}`;
    case 'too_big':
      if (issue.origin === 'string') return `Maksimal ${issue.maximum} karakter`;
      return `Maksimal ${issue.maximum}`;
    case 'unrecognized_keys':
      return 'Terdapat field yang tidak dikenal';
    default:
      return undefined;
  }
}

z.config({ customError: indonesianError });
