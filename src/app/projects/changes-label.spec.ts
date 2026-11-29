import { changesLabel } from './changes-label';

describe('changesLabel', () => {
  it('uses Ukrainian plural forms', () => {
    expect(changesLabel(1)).toBe('1 зміна');
    expect(changesLabel(2)).toBe('2 зміни');
    expect(changesLabel(5)).toBe('5 змін');
    expect(changesLabel(11)).toBe('11 змін');
    expect(changesLabel(21)).toBe('21 зміна');
    expect(changesLabel(22)).toBe('22 зміни');
  });

  it('treats the teens as "змін"', () => {
    expect(changesLabel(12)).toBe('12 змін');
    expect(changesLabel(14)).toBe('14 змін');
    expect(changesLabel(111)).toBe('111 змін');
  });
});
