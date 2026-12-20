import { cached, MemoryCache, setCache } from '../../src/lib/cache';

describe('cache layer', () => {
  beforeEach(() => setCache(new MemoryCache()));

  it('only computes once within the TTL (read-through)', async () => {
    const fn = jest.fn().mockResolvedValue({ n: 1 });
    expect(await cached('k', fn, 60)).toEqual({ n: 1 });
    expect(await cached('k', fn, 60)).toEqual({ n: 1 });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('expires entries and deletes by prefix', async () => {
    const c = new MemoryCache();
    await c.set('a:1', 'x', 0.001);
    await new Promise((r) => setTimeout(r, 10));
    expect(await c.get('a:1')).toBeNull();
    await c.set('events:list:1', 'x', 60);
    await c.set('events:list:2', 'y', 60);
    await c.set('event:1', 'z', 60);
    await c.delByPrefix('events:list:');
    expect(await c.get('events:list:1')).toBeNull();
    expect(await c.get('event:1')).toBe('z');
  });

  it('falls back to computing when the cache throws', async () => {
    setCache({ get: async () => { throw new Error('down'); }, set: async () => { throw new Error('down'); }, del: async () => {}, delByPrefix: async () => {} });
    expect(await cached('k', async () => 42)).toBe(42);
  });
});
