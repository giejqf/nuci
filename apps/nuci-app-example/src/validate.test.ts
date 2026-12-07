// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { count, text } from './validate';
test('counter validation preserves zero and native upper bound', () => {
	for (const v of ['0', '42', '1000000']) expect(count(v)).toBeNull();
	for (const v of ['', '-1', '01', '1000001', '1e3', '1\n'])
		expect(count(v)).toBe('example.invalid_count');
});
test('text validation counts UTF-8 bytes and rejects controls while leaving markup as text', () => {
	for (const v of ['', '<script>synthetic</script>', '路'.repeat(53), 'x'.repeat(160)])
		expect(text(v)).toBeNull();
	for (const v of ['路'.repeat(54), 'x'.repeat(161), 'x\n', 'x\r', 'x\0'])
		expect(text(v)).toBe('example.invalid_text');
});
