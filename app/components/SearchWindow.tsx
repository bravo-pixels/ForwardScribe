import { useMemo, useRef, useState, type ComponentType, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Input } from './Input';
import { Modal } from './Modal';
import { SensitivityBadge } from './SensitivityControl';
import { useLanguage } from '~/lib/language-context';
import { searchPages, searchPlan, splitQuery } from '~/lib/search';
import { useSearchState } from '~/lib/search-context';
import { useSession } from '~/lib/session-context';

const RESULTS_PER_SECTION = 6;

interface SearchWindowProps {
  pages: { path: string; label: string; icon: ComponentType<{ className?: string }> }[];
  onClose: () => void;
}

const RESULT_STYLE = 'scroll-mt-20 w-full text-left px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors';
const HEADING_STYLE = 'flex items-center gap-2 px-3 mb-1 text-sm font-semibold text-gray-700 dark:text-gray-300';

export function SearchWindow({ pages, onClose }: SearchWindowProps) {
  const { plan } = useSession();
  const { t } = useLanguage();
  const { query, setQuery, setTargetId } = useSearchState();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [expanded, setExpanded] = useState<string[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const sections = useMemo(() => (plan ? searchPlan(query, { plan, t }) : []), [plan, query, t]);
  const matchingPages = searchPages(query, pages);
  const resultCount = sections.reduce((total, section) => total + section.results.length, matchingPages.length);
  const hasQuery = splitQuery(query).length > 0;

  const goTo = (path: string, entryId?: string) => {
    onClose();
    if (entryId) setTargetId(entryId);
    if (path !== pathname) navigate(path);
  };

  // The arrow keys move between the search box and the results, and Return in the box opens
  // the first result.
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const stops = Array.from(containerRef.current?.querySelectorAll<HTMLElement>('input, button[data-search-stop]') ?? []);
    const at = stops.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      stops[Math.min(Math.max(at + (e.key === 'ArrowDown' ? 1 : -1), 0), stops.length - 1)]?.focus();
    } else if (e.key === 'Enter' && at === 0) {
      e.preventDefault();
      stops[1]?.click();
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('search.title')}>
      <div ref={containerRef} onKeyDown={handleKeyDown} className="min-h-[70vh]">
        <div className="sticky top-0 z-10 -mx-1 px-1 pt-1 pb-2 bg-white dark:bg-gray-800">
          <Input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setExpanded([]);
              // The modal's scrolling area. The best results are at the top.
              if (containerRef.current?.parentElement) containerRef.current.parentElement.scrollTop = 0;
            }}
            onFocus={(e) => e.target.select()}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
          />
        </div>

        <p role="status" className="px-3 text-xs text-gray-500 dark:text-gray-400">
          {hasQuery && resultCount > 0 ? t('search.resultCount', { count: resultCount }) : ''}
        </p>

        {!hasQuery && <p className="mt-2 px-3 text-sm text-gray-600 dark:text-gray-400">{t('search.hint')}</p>}

        {hasQuery && resultCount === 0 && (
          <div className="py-10 text-center">
            <p className="font-medium text-gray-900 dark:text-gray-100 break-words">{t('search.noResults', { query: query.trim() })}</p>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{t('search.noResultsHint')}</p>
          </div>
        )}

        <div className="mt-2 pb-4 space-y-4">
          {matchingPages.length > 0 && (
            <section>
              <h3 className={HEADING_STYLE}>{t('search.pages')}</h3>
              {matchingPages.map(({ path, label, icon: Icon }) => (
                <button key={path} data-search-stop onClick={() => goTo(path)} className={`${RESULT_STYLE} flex items-center gap-2 text-gray-900 dark:text-gray-100`}>
                  <Icon className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                  {label}
                </button>
              ))}
            </section>
          )}

          {sections.map(({ path, name, results }) => {
            const Icon = pages.find((page) => page.path === path)?.icon;
            const shown = expanded.includes(path) ? results : results.slice(0, RESULTS_PER_SECTION);
            return (
              <section key={path}>
                <h3 className={HEADING_STYLE}>
                  {Icon && <Icon className="w-4 h-4" />}
                  {name}
                </h3>
                {shown.map((result) => (
                  <button key={result.entryId} data-search-stop onClick={() => goTo(path, result.entryId)} className={RESULT_STYLE}>
                    <span className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-gray-900 dark:text-gray-100 break-words min-w-0">{result.title}</span>
                      {result.group !== name && <span className="text-xs text-gray-500 dark:text-gray-400">{result.group}</span>}
                      <SensitivityBadge sensitivity={result.isHigh ? 'high' : 'normal'} />
                    </span>
                    {result.field && (
                      <span className="block mt-0.5 text-sm text-gray-600 dark:text-gray-400 break-words">
                        {result.field !== result.title && <span className="font-semibold">{result.field}: </span>}
                        {result.snippet ? (
                          <>
                            {result.snippet.before}
                            {result.snippet.match && (
                              <mark className="bg-yellow-200 dark:bg-yellow-700 text-gray-900 dark:text-gray-100 rounded-sm">{result.snippet.match}</mark>
                            )}
                            {result.snippet.after}
                          </>
                        ) : (
                          <em>{t('search.hiddenText')}</em>
                        )}
                      </span>
                    )}
                  </button>
                ))}
                {shown.length < results.length && (
                  <button
                    data-search-stop
                    onClick={() => setExpanded([...expanded, path])}
                    className={`${RESULT_STYLE} text-sm text-blue-600 dark:text-blue-400`}
                  >
                    {t('search.showMore', { count: results.length - shown.length })}
                  </button>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
