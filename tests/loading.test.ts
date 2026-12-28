import { describe, expect, it } from 'vitest';
import { whileLoading } from '../src/app/loading';
import { createAppStore } from '../src/app/store';

const turns = () => new Promise((resolve) => setTimeout(resolve));

describe('whileLoading (issue #119)', () => {
  it('counts what loads, until the last one is done', async () => {
    const store = createAppStore();
    const loading = () => store.getState().loading;
    let end = () => {};
    const long = whileLoading(store, () => new Promise<void>((resolve) => (end = resolve)));
    expect(loading()).toBe(1);
    expect(await whileLoading(store, () => Promise.resolve('read'))).toBe('read');
    await turns();
    expect(loading()).toBe(1);
    end();
    await long;
    await turns();
    expect(loading()).toBe(0);
  });

  it('ends when the files cannot be read, and says so', async () => {
    const store = createAppStore();
    const failed = whileLoading(store, () => Promise.reject(new Error('gone')));
    await expect(failed).rejects.toThrow('gone');
    await turns();
    expect(store.getState().loading).toBe(0);
  });
});
