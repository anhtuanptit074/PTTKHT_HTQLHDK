import type { SVGProps } from 'react';

const paths = {
  shield: [
    'M12 3 4.5 6v5.5c0 4.7 3.1 7.8 7.5 9.5 4.4-1.7 7.5-4.8 7.5-9.5V6L12 3Z',
    'm8.5 12 2.3 2.3 4.7-4.7',
  ],
  home: ['M3 10 12 3l9 7', 'M5 9v12h14V9', 'M9 21v-7h6v7'],
  globe: [
    'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
    'M3 12h18',
    'M12 3c4 4.5 4 13.5 0 18-4-4.5-4-13.5 0-18Z',
  ],
  settings: ['M4 7h16M4 17h16', 'M9 4v6M16 14v6'],
  calendar: ['M5 5h14a2 2 0 0 1 2 2v13H3V7a2 2 0 0 1 2-2Z', 'M7 3v4M17 3v4M3 11h18M7 15h3M14 15h3'],
  radar: ['M20.2 8.2a9 9 0 1 1-4.4-4.4', 'M16.5 10a5 5 0 1 1-2.5-2.5', 'm12 12 8-8M16 4h4v4'],
  file: ['M14 3H5v18h14V8l-5-5Z', 'M14 3v5h5M8 12h8M8 16h5'],
  finding: ['M12 3 2.5 20h19L12 3Z', 'M12 9v5M12 17h.01'],
  check: ['m5 12 4 4L19 6'],
  chart: ['M4 3v18h17M9 16v-5M14 16V7M19 16v-9'],
  clock: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M12 7v5l3 2'],
  users: [
    'M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM5 21v-2a7 7 0 0 1 14 0v2',
    'M19 6a3 3 0 0 1 0 6M22 21v-2a6 6 0 0 0-3-5',
  ],
  key: ['M14 14a6 6 0 1 1 4-4l-9 9H5v-4l9-9', 'M17 7h.01M7 15l2 2'],
  assign: ['M9 4H4v16h16v-5M14 3h7v7M21 3 10 14'],
  arrow: ['M4 12h16m-6-6 6 6-6 6'],
  refresh: [
    'M20 7v5h-5M4 17v-5h5',
    'M5.5 7a7.5 7.5 0 0 1 12.4-2L20 8M4 16l2.1 3A7.5 7.5 0 0 0 18.5 17',
  ],
  logout: ['M10 4H4v16h6M10 12h11m-4-4 4 4-4 4'],
  menu: ['M4 6h16M4 12h16M4 18h16'],
  close: ['m6 6 12 12M18 6 6 18'],
  layers: ['m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5'],
} as const;

export type IconName = keyof typeof paths;
export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {paths[name].map((d, index) => (
        <path d={d} key={index} />
      ))}
    </svg>
  );
}
