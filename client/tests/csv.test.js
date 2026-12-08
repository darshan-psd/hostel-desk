import { describe, expect, it } from 'vitest';
import { toCsv } from '@/utils/csv.js';

const one = (value) => toCsv([{ header: 'Problem', value: (row) => row.value }], [{ value }]).split('\r\n').slice(1).join('\r\n');

describe('toCsv', () => {
  it('neutralises text a spreadsheet would run as a formula', () => {
    expect(one('=1+1')).toBe("'=1+1");
    expect(one('+91 98765')).toBe("'+91 98765");
    expect(one('-cmd')).toBe("'-cmd");
    expect(one('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(one('\t=1+1')).toBe("'\t=1+1");
    expect(one('=HYPERLINK("http://example.com","Open")')).toBe(`"'=HYPERLINK(""http://example.com"",""Open"")"`);
  });

  it('leaves numbers, plain text and empty values alone', () => {
    expect(one(-5)).toBe('-5');
    expect(one('-2.5')).toBe('-2.5');
    expect(one('Fan not working')).toBe('Fan not working');
    expect(one(null)).toBe('');
  });

  it('quotes commas, quotes and line breaks', () => {
    expect(one('a, "b"')).toBe('"a, ""b"""');
    expect(one('a\nb')).toBe('"a\nb"');
  });
});
