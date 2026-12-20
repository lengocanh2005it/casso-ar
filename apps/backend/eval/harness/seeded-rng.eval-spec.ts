import { mulberry32, seededShuffle, seedFromString } from './seeded-rng';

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
});
