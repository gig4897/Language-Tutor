import { describe, expect, it } from 'vitest';
import { readImageIds, setImageId } from './content-edit';

const FILE = `[
  {
    "id": "task:fr:a",
    "title": "Braces } and \\"quotes\\" in a string, and a fake \\"id\\": \\"task:fr:b\\"",
    "setting": {
      "country": "FR",
      "place": "Paris"
    },
    "tags": ["x", "y"]
  },
  {
    "id": "task:fr:b",
    "title": "Second",
    "setting": { "country": "CA", "place": "Montréal", "imageId": "nested-not-ours" },
    "imageId": "img:fr:old"
  },
  {
    "id": "task:fr:c",
    "imageId": "img:fr:keep",
    "title": "Third"
  }
]
`;

describe('setImageId', () => {
  it('inserts exactly one line after the id and leaves every other byte alone', () => {
    const out = setImageId(FILE, 'task:fr:a', 'img:fr:new');
    const before = FILE.split('\n');
    const after = out.split('\n');
    expect(after.length).toBe(before.length + 1);
    expect(after[3]).toBe('    "imageId": "img:fr:new",');
    expect([...after.slice(0, 3), ...after.slice(4)]).toEqual(before);
    expect(JSON.parse(out)[0].imageId).toBe('img:fr:new');
  });

  it('replaces only the value when the entry already has an imageId', () => {
    const out = setImageId(FILE, 'task:fr:b', 'img:fr:new');
    expect(out).toBe(FILE.replace('"imageId": "img:fr:old"', '"imageId": "img:fr:new"'));
    expect(JSON.parse(out)[1].setting.imageId).toBe('nested-not-ours');
  });

  it('returns the same string when nothing changes', () => {
    expect(setImageId(FILE, 'task:fr:c', 'img:fr:keep')).toBe(FILE);
    expect(setImageId(FILE, 'task:fr:a', null)).toBe(FILE);
  });

  it('removes the line, including when imageId is the last property', () => {
    const middle = setImageId(FILE, 'task:fr:c', null);
    expect(JSON.parse(middle)[2]).toEqual({ id: 'task:fr:c', title: 'Third' });
    expect(middle).toBe(FILE.replace('    "imageId": "img:fr:keep",\n', ''));
    const last = setImageId(FILE, 'task:fr:b', null);
    expect(JSON.parse(last)[1]).toEqual({ id: 'task:fr:b', title: 'Second', setting: { country: 'CA', place: 'Montréal', imageId: 'nested-not-ours' } });
  });

  it('set then remove restores the original text', () => {
    expect(setImageId(setImageId(FILE, 'task:fr:a', 'img:fr:x'), 'task:fr:a', null)).toBe(FILE);
  });

  it('is not fooled by ids that only appear inside strings or nested objects', () => {
    expect(() => setImageId('[{"id":"x","title":"\\"id\\": \\"y\\""}]', 'y', 'img:fr:z')).toThrow(/no entry/);
  });

  it('copes with compact JSON, an id that is the only property, and Windows line endings', () => {
    expect(JSON.parse(setImageId('[{"id":"a"},{"id":"b","t":1}]', 'a', 'img:fr:z'))).toEqual([{ id: 'a', imageId: 'img:fr:z' }, { id: 'b', t: 1 }]);
    const crlf = '[\r\n  {\r\n    "id": "a",\r\n    "t": 1\r\n  }\r\n]\r\n';
    const out = setImageId(crlf, 'a', 'img:fr:z');
    expect(out).toBe('[\r\n  {\r\n    "id": "a",\r\n    "imageId": "img:fr:z",\r\n    "t": 1\r\n  }\r\n]\r\n');
  });

  it('refuses text that is not a JSON array', () => {
    expect(() => setImageId('{"id":"a"}', 'a', 'img:fr:z')).toThrow();
    expect(() => setImageId('[{"id":"a"', 'a', 'img:fr:z')).toThrow();
  });
});

describe('readImageIds', () => {
  it('lists each entry with its own imageId only', () => {
    expect([...readImageIds(FILE)]).toEqual([
      ['task:fr:a', undefined],
      ['task:fr:b', 'img:fr:old'],
      ['task:fr:c', 'img:fr:keep'],
    ]);
  });
});
