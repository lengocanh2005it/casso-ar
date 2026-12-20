import {
  mulberry32,
  seededPick,
  seededShuffle,
  seedFromString,
} from './seeded-rng';

describe('seeded RNG', () => {
  it('is reproducible for the same seed and diverges for another seed', () => {
    const first = mulberry32(seedFromString('580:scenario-a'));
    const second = mulberry32(seedFromString('580:scenario-a'));
    const other = mulberry32(seedFromString('580:scenario-b'));

    const firstSeq = [first(), first(), first()];
    expect([second(), second(), second()]).toEqual(firstSeq);
    expect([other(), other(), other()]).not.toEqual(firstSeq);
  });

  it('shuffles deterministically per seed without dropping items', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    const once = seededShuffle(items, mulberry32(seedFromString('s')));
    const twice = seededShuffle(items, mulberry32(seedFromString('s')));

    expect(once).toEqual(twice);
    expect([...once].sort()).toEqual([...items].sort());
  });

  it('picks with replacement, so a run can repeat a variant', () => {
    const items = [{ id: 'a' }, { id: 'b' }];
    const rng = mulberry32(seedFromString('pick'));
    const draws = Array.from({ length: 40 }, () => seededPick(items, rng).id);

    expect(draws.every((id) => id === 'a' || id === 'b')).toBe(true);
    // With 40 draws of 2 items, all-same is essentially impossible unless
    // replacement is honored incorrectly... and repeats must be possible.
    expect(new Set(draws).size).toBe(2);
    expect(new Set(draws).size).toBeLessThan(draws.length);
  });

  it('honours weights for the seeded pick', () => {
    const items = [{ id: 'rare', weight: 0 }, { id: 'always' }];
    const rng = mulberry32(seedFromString('weighted'));
    const draws = Array.from({ length: 20 }, () => seededPick(items, rng).id);

    expect(draws.every((id) => id === 'always')).toBe(true);
  });
});
