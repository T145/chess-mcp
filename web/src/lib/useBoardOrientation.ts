import { useCallback, useState } from 'react';

import type { Color } from '../../../src/shared/protocol';

interface BoardOrientation {
  readonly orientation: Color;
  readonly setOrientation: (color: Color) => void;
  /** Turn the board around for the other side. */
  readonly flip: () => void;
}

/** The side the board is drawn from, with the flip control every board view has. */
export function useBoardOrientation(initial: Color): BoardOrientation {
  const [orientation, setOrientation] = useState<Color>(initial);

  const flip = useCallback((): void => {
    setOrientation((current) => (current === 'white' ? 'black' : 'white'));
  }, []);

  return { orientation, setOrientation, flip };
}
