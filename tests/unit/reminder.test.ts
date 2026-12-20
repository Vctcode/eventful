import { computeSendAt, describeOffset, toOffsetMinutes } from '../../src/services/reminder.service';
import { reminderInput } from '../../src/routes/schemas';

describe('reminder helpers', () => {
  it('converts friendly units to minutes', () => {
    expect(toOffsetMinutes(1, 'days')).toBe(1440);
    expect(toOffsetMinutes(1, 'weeks')).toBe(10080);
    expect(toOffsetMinutes(90, 'minutes')).toBe(90);
    expect(toOffsetMinutes(1.5, 'hours')).toBe(90);
  });
  it('computes send time before the event', () => {
    const start = new Date('2030-01-10T12:00:00Z');
    expect(computeSendAt(start, 1440).toISOString()).toBe('2030-01-09T12:00:00.000Z');
  });
  it('describes offsets', () => {
    expect(describeOffset(10080)).toBe('1 week(s)');
    expect(describeOffset(2880)).toBe('2 day(s)');
    expect(describeOffset(120)).toBe('2 hour(s)');
    expect(describeOffset(45)).toBe('45 minute(s)');
  });
  it('validates reminder input in both shapes', () => {
    expect(reminderInput.parse(30)).toBe(30);
    expect(reminderInput.parse({ value: 2, unit: 'days' })).toBe(2880);
    expect(reminderInput.safeParse({ value: 200, unit: 'days' }).success).toBe(false);
    expect(reminderInput.safeParse(-5).success).toBe(false);
  });
});
