import type { SVGProps } from 'react';

/** One consistent icon family: 24px grid, 1.9px round stroke, currentColor. */
const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h10',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4',
  chat: 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  home: 'M4 11l8-6.5 8 6.5M6 9.5V19h4.5v-5h3v5H18V9.5',
  cards: 'M9 4.5h8.5a1 1 0 0 1 1 1V17a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1zM5.5 7.5 8 7M5.5 7.5l-.4 10.6a1 1 0 0 0 1 1l7.4.4',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  join: 'M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M4 12h10M10 8l4 4-4 4',
  robot: 'M7 8h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM12 8V5M10 13h.01M14 13h.01M9.5 16h5',
  palette: 'M12 4a8 8 0 1 0 0 16c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.6 0-.9.7-1.5 1.6-1.5H17a3 3 0 0 0 3-3C20 7.3 16.4 4 12 4zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01',
  book: 'M5 5.5A1.5 1.5 0 0 1 6.5 4H19v13H6.5A1.5 1.5 0 0 0 5 18.5zM5 18.5A1.5 1.5 0 0 0 6.5 20H19M9 8h6',
  download: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14',
  share: 'M12 15V4M8 8l4-4 4 4M6 12v6a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  check: 'M5 12.5 10 17l9-10',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6 6 18',
  play: 'M8 5.5v13l10.5-6.5z',
  sun: 'M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4',
  moon: 'M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z',
  auto: 'M12 4a8 8 0 1 0 0 16zM12 4a8 8 0 0 1 0 16',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  undo: 'M9 7 5 11l4 4M5 11h9a5 5 0 0 1 0 10h-2',
  sortSuit: 'M7 4v16M4 17l3 3 3-3M14 6h6M14 11h4.5M14 16h3',
  sortRank: 'M7 4v16M4 17l3 3 3-3M14 5h5l-3.5 6M14.5 14h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4',
  layDown: 'M12 4v10M8 10l4 4 4-4M5 18h14',
  discard: 'M7 7l10 10M17 7 7 17M12 3v1M12 20v1',
  stack: 'M12 4 20 8.5 12 13 4 8.5zM4 12.5 12 17l8-4.5M4 16.5 12 21l8-4.5',
  crown: 'M4 17 3 8l5 4 4-6 4 6 5-4-1 9zM5 20h14',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.8c1.8.7 3 2.6 3 5.2',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  logout: 'M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M14 8l4 4-4 4M18 12H9',
  camera: 'M5 8h2.5L9 5.5h6L16.5 8H19a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  whatsapp: 'M4.5 19.5l1.2-3.7A7.8 7.8 0 1 1 8.4 18.6zM9.3 8.6c.3 2.6 2.2 4.8 4.9 5.6l1.1-1.2 1.9.9c-.2 1.3-1.2 2-2.4 1.9-3.4-.4-6.4-3.4-6.8-6.8-.1-1.2.6-2.2 1.9-2.4l.9 1.9z',
  timer: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M10 2.5h4',
  seat: 'M7 4v9h10M7 13v7M17 13v7M7 9h10',
  kick: 'M6 6l12 12M18 6 6 18',
  mic: 'M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7',
  micOff: 'M15 10.5v1a3 3 0 0 1-5.2 2M9 9V6.5a3 3 0 0 1 5.6-1.5M5.5 11a6.5 6.5 0 0 0 10.3 5.3M18.5 11c0 .9-.2 1.8-.5 2.6M12 17.5V21M8.5 21h7M4 4l16 16',
  headset: 'M4 15v-3a8 8 0 0 1 16 0v3M4 15a2 2 0 0 0 2 2h1v-5H6a2 2 0 0 0-2 2zM20 15a2 2 0 0 1-2 2h-1v-5h1a2 2 0 0 1 2 2zM17 17c0 2-2 3.5-5 3.5',
  phoneOff: 'M4 13.5c4.5-4 11.5-4 16 0l-2 2.5-3-1.2v-2.2a9 9 0 0 0-6 0v2.2L6 16z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2v2M18 18h2v2h-2',
  group: 'M4 6h5v12H4zM10.5 6h4v12h-4zM16 6h4v12h-4z',
  flag: 'M6 21V4M6 4h11l-2.5 4L17 12H6',
  award: 'M12 14a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM8.5 13l-1.5 7.5 5-2.5 5 2.5-1.5-7.5',
  chevron: 'M9.5 6l6 6-6 6',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="icon"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
