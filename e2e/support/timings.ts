import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';

export default class Timings implements Reporter {
  private readonly durations = new Map<string, number>();

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === 'passed') {
      this.durations.set(basename(test.location.file) + '/' + test.title, result.duration);
    }
  }

  onEnd(): void {
    const path = process.env['E2E_TIMINGS'];
    if (path) writeFileSync(path, JSON.stringify(Object.fromEntries(this.durations)));
  }
}
