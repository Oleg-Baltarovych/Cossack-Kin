// `FrameArt` (UI-06) is pure layout: it measures its host's rect, `--px-n` and the device pixel ratio, and asserts the
// host's computed style — none of which jsdom has (no layout, CSS modules unstyled). Unit tests render it as its inert
// decorative span; the real layer is checked in a browser (e2e frames.spec seam guard, the UI-08 screens).
import { createElement } from 'react';
import { vi } from 'vitest';
import type { FrameId } from '../../../src/ui/frames.ts';

vi.mock('../../../src/ui/components/FrameArt.tsx', () => ({
  FrameArt: ({ id }: { readonly id: FrameId }) => createElement('span', { 'data-frame': id, 'aria-hidden': 'true' }),
}));
