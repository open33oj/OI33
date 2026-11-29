import assert from 'node:assert/strict';
import test from 'node:test';
import {
    buildMonthGrid, dayEndMs, dayStartMs, isDailyDateOpen, isValidDateString, isValidMonthString,
    monthEnd, planSectionSizes, rewardDeltaForTier, rewardTierForSolved, rewardTotalForTier,
    sectionTitle, shanghaiDate, shanghaiMonth, shanghaiToday, shiftMonth,
} from './daily-rules.ts';

test('date validation', () => {
    assert.equal(isValidDateString('2026-11-29'), true);
    assert.equal(isValidDateString('2024-02-29'), true);
    assert.equal(isValidDateString('2026-02-29'), false);
    assert.equal(isValidDateString('2026-13-01'), false);
    assert.equal(isValidDateString('2026-1-01'), false);
    assert.equal(isValidMonthString('2026-11'), true);
    assert.equal(isValidMonthString('2026-13'), false);
    assert.equal(isValidMonthString('2026-1'), false);
});

test('Asia/Shanghai day boundaries start at 04:00', () => {
    // 2026-11-29 04:00 +08 === 2026-11-28T20:00Z
    assert.equal(new Date(dayStartMs('2026-11-29')).toISOString(), '2026-11-28T20:00:00.000Z');
    assert.equal(dayEndMs('2026-11-29') - dayStartMs('2026-11-29'), 24 * 3600 * 1000);
    // 03:59:59 local still belongs to the previous logical day
    assert.equal(shanghaiDate(Date.parse('2026-11-28T19:59:59Z')), '2026-11-28');
    // 04:00:00 local starts the new logical day
    assert.equal(shanghaiDate(Date.parse('2026-11-28T20:00:00Z')), '2026-11-29');
    assert.equal(shanghaiToday(Date.parse('2026-11-28T19:00:00Z')), '2026-11-28');
    assert.equal(shanghaiToday(Date.parse('2026-11-28T20:00:00Z')), '2026-11-29');
    assert.equal(shanghaiMonth(Date.parse('2026-11-30T18:00:00Z')), '2026-11'); // 02:00 Dec 1 local
    assert.equal(shanghaiMonth(Date.parse('2026-11-30T20:00:00Z')), '2026-12'); // 04:00 Dec 1 local
});

test('future assignments are hidden from non-admin viewers', () => {
    assert.equal(isDailyDateOpen('2026-11-29', '2026-11-29'), true);
    assert.equal(isDailyDateOpen('2026-11-28', '2026-11-29'), true);
    assert.equal(isDailyDateOpen('2026-11-30', '2026-11-29'), false);
    assert.equal(isDailyDateOpen('2026-12-01', '2026-11-30'), false);
    // Defaults to the current logical day (04:00 boundary).
    assert.equal(isDailyDateOpen('2999-01-01'), false);
});

test('month helpers', () => {
    assert.equal(monthEnd('2026-11'), '2026-11-30');
    assert.equal(monthEnd('2024-02'), '2024-02-29');
    assert.equal(shiftMonth('2026-01', -1), '2025-12');
    assert.equal(shiftMonth('2026-12', 1), '2027-01');
});

test('month grid is six Monday-first weeks', () => {
    const weeks = buildMonthGrid('2026-11');
    assert.equal(weeks.length, 6);
    assert.equal(weeks.every((week) => week.length === 7), true);
    // 2026-11-01 is a Sunday, so the first grid day is 2026-10-26 (Monday)
    assert.equal(weeks[0][0].date, '2026-10-26');
    assert.equal(weeks[0][0].inMonth, false);
    assert.equal(weeks[0][6].date, '2026-11-01');
    assert.equal(weeks[0][6].inMonth, true);
    assert.equal(weeks[5][6].date, '2026-12-06');
    assert.equal(weeks.flat().filter((cell) => cell.inMonth).length, 30);
});

test('reward tiers are cumulative 150 / 250 / 333', () => {
    assert.equal(rewardTierForSolved(0), 0);
    assert.equal(rewardTierForSolved(1), 1);
    assert.equal(rewardTierForSolved(2), 2);
    assert.equal(rewardTierForSolved(5), 3);
    assert.equal(rewardTierForSolved(2, 1), 1);
    assert.equal(rewardTotalForTier(0), 0);
    assert.equal(rewardTotalForTier(1), 150);
    assert.equal(rewardTotalForTier(2), 250);
    assert.equal(rewardTotalForTier(3), 333);
    assert.equal(rewardTotalForTier(9), 333);
    assert.deepEqual([1, 2, 3].map(rewardDeltaForTier), [150, 100, 83]);
});

test('daily-33 splitting', () => {
    assert.deepEqual(planSectionSizes(0), [0, 0, 0]);
    assert.deepEqual(planSectionSizes(5), [5, 0, 0]);
    assert.deepEqual(planSectionSizes(11), [11, 0, 0]);
    assert.deepEqual(planSectionSizes(12), [11, 1, 0]);
    assert.deepEqual(planSectionSizes(33), [11, 11, 11]);
    assert.deepEqual(planSectionSizes(40), [11, 11, 11]);
});

test('section titles', () => {
    assert.equal(sectionTitle('', 0), '第一章');
    assert.equal(sectionTitle('  ', 1), '第二章');
    assert.equal(sectionTitle('基础', 1), '基础');
    assert.equal(sectionTitle('x'.repeat(80), 2).length, 40);
});
