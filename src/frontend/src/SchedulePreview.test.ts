import { describe, expect, it } from 'vitest';
import { schedulePayload, suggestedScopeWindow } from './SchedulePreview';

describe('Scheduling assistance', () => {
  it('sends only scheduling fields, excluding form secrets and unrelated data', () => {
    const body = schedulePayload(
      {
        scopeId: 1,
        zapProfileId: 2,
        operatorId: 3,
        recurrenceRule: 'FREQ=DAILY',
        password: 'must-not-send',
        authSecretRef: 'must-not-send',
        name: 'private',
      },
      { kind: 'plan' },
    );
    expect(body).toEqual({
      kind: 'plan',
      scopeId: 1,
      zapProfileId: 2,
      operatorId: 3,
      recurrenceRule: 'FREQ=DAILY',
    });
  });
  it('keeps a run bound to its server plan, independent of editable time fields', () => {
    expect(
      schedulePayload(
        { scheduledFor: '2026-10-11T10:00:00Z', planId: 99 },
        { kind: 'run', planId: 4 },
      ),
    ).toEqual({ kind: 'run', planId: 4 });
  });
  it('uses the selected scope for profile advice without storing a profile asset binding', () => {
    expect(
      schedulePayload({ previewScopeId: 7, maxDurationMinutes: 30 }, { kind: 'profile' }),
    ).toEqual({ kind: 'profile', scopeId: 7, maxDurationMinutes: 30 });
  });
  it('suggests a current Bangkok window, correctly crossing midnight', () => {
    expect(suggestedScopeWindow(new Date('2026-10-11T16:40:00Z'))).toEqual({
      weekdayIso: 7,
      startTime: '23:55',
      endTime: '00:55',
      endsNextDay: true,
      timezone: 'Asia/Bangkok',
    });
    expect(suggestedScopeWindow(new Date('2026-10-11T16:50:00Z'))).toEqual({
      weekdayIso: 1,
      startTime: '00:05',
      endTime: '01:05',
      endsNextDay: false,
      timezone: 'Asia/Bangkok',
    });
  });
});
