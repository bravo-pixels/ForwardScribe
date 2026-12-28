import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSession } from './session-context';

const HIGHLIGHT_MS = 3000;

interface SearchContextType {
  query: string;
  setQuery: (query: string) => void;
  // The entry chosen in search, until its page has shown it.
  targetId: string | null;
  setTargetId: (entryId: string | null) => void;
}

// Pages can be shown without the provider, as the tests do.
const SearchStateContext = createContext<SearchContextType>({ query: '', setQuery: () => {}, targetId: null, setTargetId: () => {} });

// Keeps the last search, in memory only, so it's still there when search is opened again from
// another page. Locking clears it.
export function SearchProvider({ children }: { children: ReactNode }) {
  const { isLocked } = useSession();
  const [query, setQuery] = useState('');
  const [targetId, setTargetId] = useState<string | null>(null);

  useEffect(() => {
    if (!isLocked) return;
    setQuery('');
    setTargetId(null);
  }, [isLocked]);

  // Gives up on an entry that isn't there any more, so it can't scroll a page visited later.
  useEffect(() => {
    if (!targetId) return;
    const timer = setTimeout(() => setTargetId(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [targetId]);

  const value = useMemo(() => ({ query, setQuery, targetId, setTargetId }), [query, targetId]);
  return <SearchStateContext.Provider value={value}>{children}</SearchStateContext.Provider>;
}

export const useSearchState = () => useContext(SearchStateContext);

// Runs `clear` when search is about to show an entry, for a page whose own filter could hide it.
export function useClearFilterForSearch(clear: () => void) {
  const { targetId } = useSearchState();
  useEffect(() => {
    if (targetId) clear();
  }, [targetId]);
}

// Scrolls to the entry chosen in search and highlights it for a moment.
export function useShowSearchedEntry() {
  const { targetId, setTargetId } = useSearchState();

  const show = useCallback((element: HTMLElement) => {
    const isTall = element.getBoundingClientRect().height > window.innerHeight * 0.7;
    element.scrollIntoView({ block: isTall ? 'start' : 'center' });
    // Moves the keyboard and screen readers there too. Only some entries can take focus themselves.
    if (element.tabIndex < 0) element.tabIndex = -1;
    element.focus({ preventScroll: true });
    element.setAttribute('data-search-highlight', '');
    setTimeout(() => element.removeAttribute('data-search-highlight'), HIGHLIGHT_MS);
  }, []);

  // After every render, because the entry may only appear once its page has loaded or cleared
  // its filter.
  useEffect(() => {
    if (!targetId) return;
    const element = Array.from(document.querySelectorAll<HTMLElement>('[data-entry-id]')).find((el) => el.dataset.entryId === targetId);
    if (!element) return;
    setTargetId(null);
    // Waits for a page that is clearing its filter, which moves its entries.
    requestAnimationFrame(() => show(element));
  });
}
