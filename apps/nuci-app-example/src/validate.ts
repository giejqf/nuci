// SPDX-License-Identifier: Apache-2.0
// Most fields can use the `validators` of @nuci/ui. Your own return null for a
// valid value (including an empty one), else the key of a message.
import type { Validator } from '@nuci/ui';

export const tag: Validator = (v) =>
	v === '' || /^[a-z0-9-]{1,32}$/.test(v) ? null : 'example.err.tag';
