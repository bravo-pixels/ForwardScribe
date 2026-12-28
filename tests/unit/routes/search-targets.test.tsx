import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { generateDemoData } from '~/lib/demo-data';
import { SEARCH_RULES } from '~/lib/search-fields';
import type { Plan } from '~/types';
import Access from '~/routes/access';
import Accounts from '~/routes/accounts';
import Contacts from '~/routes/contacts';
import Documents from '~/routes/documents';
import Emergency from '~/routes/emergency';
import Financial from '~/routes/financial';
import Home from '~/routes/home';
import Notes from '~/routes/notes';
import PhysicalSecurity from '~/routes/physical-security';
import SecurityRecovery from '~/routes/security-recovery';
import WillTestaments from '~/routes/will-testaments';

vi.mock('~/components/AppLayout', () => ({ AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('~/lib/language-context', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('~/lib/toast-context', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('~/hooks/usePlanUpdater', () => ({ usePlanUpdater: () => ({ updatePlan: vi.fn() }) }));

const plan = generateDemoData();
vi.mock('~/lib/session-context', () => ({ useSession: () => ({ plan, setUnsavedDraft: vi.fn() }) }));

const ROUTES: Record<string, ComponentType> = {
  '/access': Access, '/accounts': Accounts, '/contacts': Contacts, '/documents': Documents, '/emergency': Emergency, '/financial': Financial,
  '/home': Home, '/notes': Notes, '/physical-security': PhysicalSecurity, '/security-recovery': SecurityRecovery, '/will-testaments': WillTestaments,
};

const searchable = Object.entries(SEARCH_RULES).flatMap(([key, page]) => (page ? [{ key: key as keyof Plan, page }] : []));

describe('entries search can open', () => {
  it.each(searchable.map(({ key, page }) => [page.path, key, page] as const))('%s has a place to scroll to for each one', (path, key, page) => {
    const data = plan[key] as any;
    const expected: string[] = [];
    if ('fields' in page.content) {
      expected.push(...data.map((item: any) => item.id));
    } else {
      for (const [field, rule] of Object.entries(page.content)) {
        if ('fields' in rule) {
          expect(data[field]?.length, `${key}.${field} needs a demo entry`).toBeGreaterThan(0);
          expected.push(...data[field].map((item: any) => item.id));
        } else expected.push(`${key}.${field}`);
      }
    }

    const Route = ROUTES[path];
    const { container } = render(<Route />);
    const found = Array.from(container.querySelectorAll<HTMLElement>('[data-entry-id]')).map((el) => el.dataset.entryId);
    expect(found.sort()).toEqual(expected.sort());
  });
});
