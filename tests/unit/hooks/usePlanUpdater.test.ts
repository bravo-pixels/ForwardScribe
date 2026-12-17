import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePlanUpdater } from '~/hooks/usePlanUpdater';
import { UnsavedChangesError } from '~/lib/vault-storage';
import type { Plan } from '~/types';

// Mock dependencies
const mockSavePlan = vi.fn();
const mockShowToast = vi.fn();

vi.mock('~/lib/session-context', () => ({
  useSession: () => ({
    plan: {
      version: 1,
      id: 'old-plan',
      contacts: [{ id: '1', name: 'John Doe', relationship: 'Friend' }],
      securityRecovery: { backupCodes: 'OLD-1111', recoveryNotes: 'old hint', recoveryNotesSensitivity: 'normal' },
      updatedAt: '2026-03-09T00:00:00.000Z',
      auditLogs: []
    } as unknown as Plan,
    savePlan: mockSavePlan
  })
}));

vi.mock('~/lib/toast-context', () => ({
  useToast: () => ({
    showToast: mockShowToast
  })
}));

describe('usePlanUpdater Hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('computes granular diffs for user_update actions and delegates saving', async () => {
    const { result } = renderHook(() => usePlanUpdater());

    // Create a new plan that represents a change
    const newPlan = {
      version: 1,
      id: 'old-plan',
      contacts: [
        { id: '1', name: 'John Doe', relationship: 'Brother' }, // Modified
        { id: '2', name: 'Jane Doe', relationship: 'Sister' }   // Added
      ],
      updatedAt: '2026-03-09T01:00:00.000Z',
      auditLogs: []
    } as unknown as Plan;

    // Trigger update
    await result.current.updatePlan(newPlan, 'Contacts Updated Successfully!');

    // Verify side effects
    expect(mockShowToast).toHaveBeenCalledWith('Contacts Updated Successfully!', 'success');
    
    // Verify savePlan was called with the correct parameters
    expect(mockSavePlan).toHaveBeenCalledTimes(1);
    
    const [savedPlan, action, details, changes] = mockSavePlan.mock.calls[0];
    
    expect(savedPlan).toEqual(newPlan);
    expect(action).toBe('user_update');
    expect(details).toBe('Contacts Updated Successfully!');
    
    // Crucially, verify that diffs were computed correctly
    expect(changes).toBeDefined();
    expect(Array.isArray(changes)).toBe(true);
    // Since arrays are complicated in diffs of lengths, it should output:
    expect(changes).toContain('contacts: 1 -> 2 items');
  });

  it('14: records which fields changed, never what was in them', async () => {
    const { result } = renderHook(() => usePlanUpdater());

    await result.current.updatePlan({
      version: 1,
      id: 'old-plan',
      contacts: [{ id: '1', name: 'John Doe', relationship: 'Friend' }],
      securityRecovery: { backupCodes: 'NEW-2222', recoveryNotes: 'new hint', recoveryNotesSensitivity: 'normal' },
    } as unknown as Plan, 'Saved!');

    expect(mockSavePlan.mock.calls[0][3]).toEqual([
      'securityRecovery.backupCodes: Value changed',
      'securityRecovery.recoveryNotes: Value changed',
    ]);
  });

  it('suppresses granular diff computation for system events', async () => {
    const { result } = renderHook(() => usePlanUpdater());

    const newPlan = {
      version: 1,
      id: 'old-plan',
      contacts: [{ id: '1', name: 'John Doe', relationship: 'Friend' }],
      preferences: { theme: 'dark' }, // some fake system change
      updatedAt: '2026-03-09T01:00:00.000Z',
      auditLogs: []
    } as unknown as Plan;

    // Trigger update with a system audit action
    await result.current.updatePlan(newPlan, undefined, 'system_encrypt', 'Re-encrypted vault');
    
    expect(mockSavePlan).toHaveBeenCalledTimes(1);
    const [, action, details, changes] = mockSavePlan.mock.calls[0];
    
    expect(action).toBe('system_encrypt');
    expect(details).toBe('Re-encrypted vault');
    // Changes should be completely suppressed (undefined) for system events
    expect(changes).toBeUndefined();
  });

  it('reports an edit that was kept but not saved, without making the form submit it again', async () => {
    mockSavePlan.mockRejectedValueOnce(new UnsavedChangesError('disk full'));
    const { result } = renderHook(() => usePlanUpdater());

    await result.current.updatePlan({ id: 'old-plan' } as unknown as Plan, 'Saved!');

    expect(mockShowToast.mock.calls).toEqual([[expect.stringContaining('disk full'), 'error']]);
  });

  it('rethrows any other failure, so the form stays open', async () => {
    mockSavePlan.mockRejectedValueOnce(new Error('nope'));
    const { result } = renderHook(() => usePlanUpdater());

    await expect(result.current.updatePlan({ id: 'old-plan' } as unknown as Plan, 'Saved!')).rejects.toThrow('nope');
  });
});
