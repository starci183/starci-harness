// report.mts - what a family says about itself: one line.
import type { FamilyReport } from './types.mjs';

/** `test: against the records of this computer; checked 12, reused 3400; findings 1` */
export const familyLine = (report: FamilyReport): string => `${report.family}: ${report.reason}; checked ${String(report.checked)}, reused ${String(report.reused)}; findings ${String(report.findings)}`;
