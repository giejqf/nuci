// SPDX-License-Identifier: Apache-2.0
import type { Page } from '@playwright/test';

/**
 * Wait until dialogs and menus have finished fading in. A scan in the middle of
 * it measures the mixed colours and reports a contrast that nobody gets to see.
 * Left out are those that never end: spinners, and DaisyUI's animation of <html>
 * that follows the scroll position instead of the time.
 */
export async function settled(page: Page): Promise<void> {
	await page.evaluate(async () => {
		const finite = document
			.getAnimations()
			.filter(
				(a) =>
					a.timeline === document.timeline &&
					a.effect?.getComputedTiming().endTime !== Infinity,
			);
		// A cancelled animation rejects; it is over as well.
		await Promise.allSettled(finite.map((a) => a.finished));
	});
}
