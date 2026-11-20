import { useEffect, useState } from 'react';

export const COMPACT_THRESHOLD_DIP = 72;

export function isExpandedHeight(height: number): boolean {
  return height > COMPACT_THRESHOLD_DIP;
}

export function useExpandedViewport(): boolean {
  const [expanded, setExpanded] = useState(() => isExpandedHeight(window.innerHeight));

  useEffect(() => {
    const onResize = (): void => {
      setExpanded(isExpandedHeight(window.innerHeight));
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return expanded;
}
