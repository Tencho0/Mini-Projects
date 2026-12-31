import { describe, expect, it } from 'vitest';
import { canWatch } from '../worker/domain/access';

const user = { customerId: 1, isAdmin: false };

describe('canWatch', () => {
  const base = { lessonPublished: true, coursePublished: true, isFree: false, hasActiveRight: false };
  it.each([
    ['безплатен, посетител', null, { isFree: true }, true],
    ['безплатен, с право', user, { isFree: true, hasActiveRight: true }, true],
    ['безплатен, без право', user, { isFree: true }, true],
    ['платен, посетител', null, {}, false],
    ['платен, с право', user, { hasActiveRight: true }, true],
    ['платен, без право', user, {}, false],
    ['предстоящ, посетител', null, { lessonPublished: false, isFree: true }, false],
    ['предстоящ, с право', user, { lessonPublished: false, hasActiveRight: true }, false],
    ['предстоящ, без право', user, { lessonPublished: false }, false],
    ['скрит курс', user, { coursePublished: false, isFree: true, hasActiveRight: true }, false],
    ['администратор преглежда', { customerId: 9, isAdmin: true }, { lessonPublished: false, coursePublished: false }, true],
  ] as const)('%s', (_n, viewer, over, expected) => expect(canWatch(viewer, { ...base, ...over })).toBe(expected));
});
