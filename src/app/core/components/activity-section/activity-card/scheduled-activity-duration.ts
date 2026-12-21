// A habit date range describes its recurrence. Count one scheduled time slot.
export function scheduledActivityMilliseconds(item: { startTime?: string; start_time?: string; endTime?: string; end_time?: string },
  timing: { valid: boolean; start: number; closes: number },
): number {
  if (!timing.valid) return 0;
  const clock = (value: string | undefined, timestamp: number) => {
    const match = typeof value === 'string' && /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
    if (match) {
      const [hours, minutes, seconds] = [Number(match[1]), Number(match[2]), Number(match[3] || 0)];
      if (hours < 24 && minutes < 60 && seconds < 60) {
        return ((hours * 60 + minutes) * 60 + seconds) * 1000;
      }
    }
    const date = new Date(timestamp);
    return ((date.getHours() * 60 + date.getMinutes()) * 60 + date.getSeconds()) * 1000
      + date.getMilliseconds();
  };
  const start = clock(item.startTime ?? item.start_time, timing.start);
  const end = clock(item.endTime ?? item.end_time, timing.closes);
  const difference = end - start;
  return difference < 0 ? difference + 86_400_000 : difference;
}
