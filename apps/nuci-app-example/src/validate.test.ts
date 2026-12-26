// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { tag } from './validate';

it('accepts short lower-case tags', () => {
	for (const v of ['', 'router', 'floor-2']) expect(tag(v)).toBeNull();
	for (const v of ['Router', 'two words', 'x'.repeat(33)]) expect(tag(v)).toBe('example.err.tag');
});
