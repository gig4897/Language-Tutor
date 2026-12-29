import { describe, expect, it } from 'vitest';
import { Lru } from './lru';

describe('Lru', () => {
  it('evicts the least recently used entry when full', () => {
    const cache = new Lru<string>(2);
    cache.set('a', 'A');
    cache.set('b', 'B');
    expect(cache.get('a')).toBe('A'); // touch a, so b is now the oldest
    cache.set('c', 'C');
    expect(cache.has('b')).toBe(false);
    expect(cache.keys()).toEqual(['a', 'c']);
  });

  it('bounds total weight as well as entry count', () => {
    const cache = new Lru<string>(10, 10, (v) => v.length);
    cache.set('a', 'xxxx');
    cache.set('b', 'xxxx');
    cache.set('c', 'xxxx'); // 12 > 10 → a goes
    expect(cache.keys()).toEqual(['b', 'c']);
    expect(cache.totalWeight).toBe(8);
  });

  it('does not cache something larger than the whole budget', () => {
    const cache = new Lru<string>(10, 5, (v) => v.length);
    cache.set('a', 'xx');
    cache.set('big', 'xxxxxxxxx');
    expect(cache.has('big')).toBe(false);
    expect(cache.keys()).toEqual(['a']);
  });

  it('replaces an existing key without double-counting its weight', () => {
    const cache = new Lru<string>(10, 10, (v) => v.length);
    cache.set('a', 'xxxx');
    cache.set('a', 'xx');
    expect(cache.size).toBe(1);
    expect(cache.totalWeight).toBe(2);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.totalWeight).toBe(0);
  });
});
