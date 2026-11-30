import type { RunResult } from '../core/types';
import type { ArchivedRun } from '../storage/archive';

export function runSegments(result: RunResult) {
  let previous = { at: 0, level: 1, kills: 0, hits: 0, damageTaken: 0 };
  return (result.checkpoints ?? []).map((checkpoint) => {
    const row = {
      from: previous.at, to: checkpoint.at, level: checkpoint.level,
      kills: checkpoint.kills - previous.kills, hits: checkpoint.hits - previous.hits,
      damageTaken: checkpoint.damageTaken - previous.damageTaken,
    };
    previous = checkpoint;
    return row;
  });
}

function csvCell(input: string | number): string {
  const text = String(input);
  const safe = typeof input === 'string' && /^[=+@\-\t\r]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function runsToCsv(runs: ArchivedRun[]): string {
  const lines: (string | number)[][] = [[
    '기록 ID', '종료 시각', '패치', '난이도', '캐릭터', '루멘 시작 무기', '결과', '사망 공격', '생존 초',
    '레벨', '처치', '토큰', '시드', '융합 시각(초)', '구간별 피격', '무기별 총 피해', '무기별 유효 피해', '세부 공격 피해',
  ]];
  for (const { id, endedAt, result, tokens } of runs) {
    lines.push([
      id, new Date(endedAt).toISOString(), result.buildVersion ?? '', result.difficulty ?? 'hard',
      result.loadout?.character ?? 'ranger', result.loadout?.character === 'lumen' ? result.loadout.weapon : '',
      result.outcome, result.killedBy ?? '', result.survivalTime, result.level, result.kills, tokens ?? '', result.seed,
      result.fusionTimes ? JSON.stringify(result.fusionTimes) : '',
      result.checkpoints ? JSON.stringify(runSegments(result)) : '',
      result.damageByAttack ? JSON.stringify(result.damageByAttack) : '',
      result.effectiveDamageByAttack ? JSON.stringify(result.effectiveDamageByAttack) : '',
      result.attackDetails ? JSON.stringify(result.attackDetails) : '',
    ]);
  }
  return '\ufeff' + lines.map((line) => line.map(csvCell).join(',')).join('\r\n');
}

export function downloadRuns(runs: ArchivedRun[], format: 'csv' | 'json'): void {
  const data = format === 'csv' ? runsToCsv(runs) : JSON.stringify(runs, null, 2);
  const file = new Blob([data], { type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `rift-arena-runs.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
