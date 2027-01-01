// report.mts - what a family says about itself: one line.
import type { FamilyReport } from './types.mjs';

/** `test: every spec, every run; checked 3412; findings 1` */
export const familyLine = (report: FamilyReport): string => `${report.family}: ${report.reason}; checked ${String(report.checked)}; findings ${String(report.findings)}`;
