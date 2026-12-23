import { useEffect, useState } from 'react';

const current = () => location.hash.replace(/^#\/?/, '') || 'live';

/** Tiny hash router: each page has its own URL (#/predict), so back button and refresh work. */
export function useRoute() {
  const [route, setRoute] = useState(current);
  useEffect(() => {
    const on = () => setRoute(current());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}
export const go = (page: string) => { location.hash = `/${page}`; };
