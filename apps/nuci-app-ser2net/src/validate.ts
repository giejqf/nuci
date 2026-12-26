// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

// The init script writes these into a YAML file as they are.

export const device: Validator = (v) =>
	v === '' || (/^\/dev\/[A-Za-z0-9._/-]+$/.test(v) && !v.includes('..'))
		? null
		: 'app.ser2net.err.device';

/** gensio options: name or name=value. */
export const connectorOption: Validator = (v) =>
	v === '' || /^[a-z0-9-]+(=[A-Za-z0-9._/-]+)?$/i.test(v) ? null : 'app.ser2net.err.option';

export const listenHost: Validator = (v) =>
	validators.ipaddr(v) && validators.hostname(v) && 'app.ser2net.err.host';
