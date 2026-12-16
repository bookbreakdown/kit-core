import { observance } from '../aquinas/calendar';

describe('Aquinas liturgical calendar', () => {
  it.each([
    ['2026-01-28', /Thomas Aquinas/, 'Ordinary Time', 'white'],
    ['2026-03-15', /Sunday of Lent/, 'Lent', 'rose'],
    ['2026-03-29', /Palm Sunday/, 'Lent', 'red'],
    ['2026-04-02', /Holy Thursday/, 'Easter Triduum', 'white'],
    ['2026-04-03', /Good Friday/, 'Easter Triduum', 'red'],
    ['2026-04-04', /Holy Saturday/, 'Easter Triduum', 'white'],
    ['2026-04-05', /Resurrection/, 'Easter', 'white'],
    ['2026-05-14', /Matthias/, 'Easter', 'red'],
    ['2026-05-17', /Ascension/, 'Easter', 'white'],
    ['2026-05-24', /Pentecost/, 'Easter', 'red'],
    ['2026-05-25', /Mother of the Church/, 'Ordinary Time', 'white'],
    ['2026-06-12', /Sacred Heart/, 'Ordinary Time', 'white'],
    ['2026-06-13', /Weekday/, 'Ordinary Time', 'green'],
    ['2026-11-02', /All Souls/, 'Ordinary Time', 'violet'],
    ['2026-11-29', /First Sunday of Advent/, 'Advent', 'violet'],
    ['2026-12-13', /Third Sunday of Advent/, 'Advent', 'rose'],
    ['2026-12-24', /Advent/, 'Advent', 'violet'],
    ['2026-12-25', /Christmas/, 'Christmas', 'white'],
    ['2026-12-31', /Octave/, 'Christmas', 'white'],
    ['2027-01-01', /Mother of God/, 'Christmas', 'white'],
    ['2027-02-10', /Ash Wednesday/, 'Lent', 'violet'],
    ['2027-04-05', /Annunciation/, 'Easter', 'white'],
    ['2027-05-30', /Corpus Christi/, 'Ordinary Time', 'white'],
    ['2027-12-12', /Third Sunday of Advent/, 'Advent', 'rose'],
    ['2028-01-09', /Baptism/, 'Christmas', 'white'],
    ['2028-01-10', /Monday/, 'Ordinary Time', 'green'],
    ['2028-02-29', /Tuesday/, 'Ordinary Time', 'green'],
    ['2028-03-20', /Saint Joseph/, 'Lent', 'white'],
    ['2029-01-28', /Sunday/, 'Ordinary Time', 'green'],
    ['2029-04-09', /Annunciation/, 'Easter', 'white'],
    ['2029-11-22', /Cecilia/, 'Ordinary Time', 'red'],
    ['2030-03-07', /Thursday after Ash Wednesday/, 'Lent', 'violet'],
    ['2030-12-08', /Second Sunday of Advent/, 'Advent', 'violet'],
    ['2030-12-09', /Immaculate Conception/, 'Advent', 'white'],
  ] as const)('classifies %s', (iso, name, season, color) => {
    expect(observance(iso)).toEqual({ name: expect.stringMatching(name), season, color });
  });

  it('covers every civil date in the shipped range', () => {
    const end = Date.UTC(2031, 0, 1);
    for (let time = Date.UTC(2026, 0, 1); time < end; time += 86_400_000) {
      const iso = new Date(time).toISOString().slice(0, 10);
      expect(observance(iso)).not.toBeNull();
    }
  });

  it.each(['2025-12-31', '2031-01-01', '2026-02-29', '2028-2-29', '2026-01-28T00:00:00Z', '__proto__'])(
    'returns null for %s',
    (iso) => expect(observance(iso)).toBeNull(),
  );
});
