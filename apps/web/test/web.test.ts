import { describe, expect, it } from 'vitest';
import { formatRelativeTime } from '../src/utils/formatRelativeTime';

describe('@summarizeit/web utils', () => {
  it('formats relative time in Chinese', () => {
    const now = Date.UTC(2026, 11, 18, 12, 0, 0);
    expect(formatRelativeTime(new Date(now - 20_000).toISOString(), now)).toBe('刚刚');
    expect(formatRelativeTime(new Date(now - 15 * 60_000).toISOString(), now)).toBe('15 分钟前');
    expect(formatRelativeTime(new Date(now - 5 * 3600_000).toISOString(), now)).toBe('5 小时前');
    expect(formatRelativeTime(new Date(now - 30 * 3600_000).toISOString(), now)).toBe('昨天');
    expect(formatRelativeTime(new Date(now - 3 * 86400_000).toISOString(), now)).toBe('3 天前');
    expect(formatRelativeTime(new Date(now - 60 * 86400_000).toISOString(), now)).toBe('2026-10-19');
  });
});
