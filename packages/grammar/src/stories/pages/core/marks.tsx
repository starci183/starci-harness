import type { IconSource, IconSourceProps } from '../../../common/index.js';

const LOGOS = {
  parley: { ground: '#0068ff', path: 'M7 7h10l-8 10h8' },
  stayline: { ground: '#0a3a82', path: 'M8 17V7h4.5a2.5 2.5 0 0 1 0 5H8h5a2.5 2.5 0 0 1 0 5Z' },
  tillbox: { ground: '#0a9f63', path: 'M7 8h10M12 8v9' },
} as const;
export type VendorName = keyof typeof LOGOS;

/** The logo of a made-up vendor: a picture of its own colours, as an app draws the ones it knows. */
export const VendorLogo = ({ vendor, ...icon }: { readonly vendor: VendorName } & Partial<IconSourceProps>) => (
  <svg width="20" height="20" aria-hidden="true" {...icon} viewBox="0 0 24 24" fill="none">
    <rect width="24" height="24" rx="5" fill={LOGOS[vendor].ground} />
    <path d={LOGOS[vendor].path} stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const vendorSource = (vendor: VendorName): IconSource => (props) => <VendorLogo vendor={vendor} {...props} />;
