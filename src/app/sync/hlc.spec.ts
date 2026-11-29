import { hlcMillis, newDeviceId, nextHlc, observeHlc } from './hlc';

describe('hlc', () => {
  it('formats fixed-width stamps that sort as strings', () => {
    expect(nextHlc(null, 1_700_000_000_000, 'a1b2c3d4')).toBe('001700000000000-00000-a1b2c3d4');
  });

  it('bumps the counter when the wall clock has not moved', () => {
    const a = nextHlc(null, 5, 'aaaaaaaa');
    expect(nextHlc(a, 5, 'aaaaaaaa')).toBe('000000000000005-00001-aaaaaaaa');
    expect(nextHlc(a, 3, 'aaaaaaaa') > a).toBe(true); // годинник пішов назад
  });

  it('stays ahead of every observed remote stamp', () => {
    const remote = '000000000009999-00007-bbbbbbbb';
    const clock = observeHlc('000000000000001-00000-aaaaaaaa', remote);
    expect(nextHlc(clock, 2, 'aaaaaaaa') > remote).toBe(true);
  });

  it('rolls the counter over into the next millisecond', () => {
    expect(nextHlc('000000000000005-99999-aaaaaaaa', 5, 'aaaaaaaa')).toBe(
      '000000000000006-00000-aaaaaaaa',
    );
  });

  it('reads the wall time back', () => {
    expect(hlcMillis('000000000000042-00003-aaaaaaaa')).toBe(42);
  });

  it('creates 8-hex device ids', () => {
    expect(newDeviceId()).toMatch(/^[0-9a-f]{8}$/);
  });
});
