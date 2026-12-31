import { describe, expect, it } from 'vitest';
import { isCode, newCode, readCode } from '../worker/domain/order-code';

describe('код на заявка (FR-15)', () => {
  it('приема начините, по които хората го пишат', () => {
    for (const s of ['482919', '482-919', 'код 482 919', ' 482919 ']) expect(readCode(s), s).toBe('482919');
    for (const s of ['', '48291', '4829190', '482918', 'код', '482919 19,90']) expect(readCode(s), s).toBeNull();
  });
  it('всяка сгрешена цифра се познава, както и разменени съседни (без 09 и 90)', () => {
    for (let n = 0; n < 40; n++) {
      const code = newCode();
      expect(isCode(code)).toBe(true);
      for (let i = 0; i < 6; i++) {
        for (let d = 0; d < 10; d++) if (String(d) !== code[i]) expect(isCode(code.slice(0, i) + d + code.slice(i + 1))).toBe(false);
        const [a, b] = [code[i]!, code[i + 1]];
        if (b && a !== b && !['09', '90'].includes(a + b)) expect(isCode(code.slice(0, i) + b + a + code.slice(i + 2))).toBe(false);
      }
    }
  });
});
