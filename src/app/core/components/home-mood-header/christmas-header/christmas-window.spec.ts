import { isChristmasHeaderTime } from '../home-mood-header.component';

describe('Christmas header window', () => {
  it('activates only on December 25 in the device time zone', () => {
    expect(isChristmasHeaderTime(new Date(2026, 11, 24, 23, 59, 59, 999).getTime())).toBeFalse();
    expect(isChristmasHeaderTime(new Date(2026, 11, 25).getTime())).toBeTrue();
    expect(isChristmasHeaderTime(new Date(2026, 11, 25, 23, 59, 59, 999).getTime())).toBeTrue();
    expect(isChristmasHeaderTime(new Date(2026, 11, 26).getTime())).toBeFalse();
    expect(isChristmasHeaderTime(new Date(2027, 11, 25).getTime())).toBeTrue();
  });
});
