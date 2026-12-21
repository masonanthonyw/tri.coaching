// Simple line icons on a 24px grid: one per sport, plus a few for toolbars.
const P = {
  swim: <><circle cx="16.5" cy="6" r="2" /><path d="M4 12l5-4 3.5 3" /><path d="M2 16c2.5 0 2.5-1.8 5-1.8s2.5 1.8 5 1.8 2.5-1.8 5-1.8 2.5 1.8 5 1.8M2 20.5c2.5 0 2.5-1.8 5-1.8s2.5 1.8 5 1.8 2.5-1.8 5-1.8 2.5 1.8 5 1.8" /></>,
  bike: <><circle cx="5.5" cy="16" r="3.8" /><circle cx="18.5" cy="16" r="3.8" /><path d="M5.5 16l4-7.5h6.5l2.5 7.5M9.5 8.5l3.5 7.5H5.5M14 5.5h3" /></>,
  run: <><circle cx="14.5" cy="4" r="2" /><path d="M7 10.5l3.2-2.7h4.3l1.8 3.6 3 .9M13.2 8l-2.6 6 3.6 2.6-.9 5M10.6 14l-2.4 3.4-3.7-.6" /></>,
  brick: <><rect x="3" y="5" width="18" height="6.5" rx="1" /><rect x="3" y="12.5" width="18" height="6.5" rx="1" /><path d="M12 5v6.5M7.5 12.5V19M16.5 12.5V19" /></>,
  strength: <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />,
  mobility: <><circle cx="12" cy="4" r="2" /><path d="M5 4.5l7 5 7-5M12 9.5v5l-4 6.5M12 14.5l4 6.5" /></>,
  other: <path d="M2.5 12h4.5l2-5 4 10 2.5-5h6" />,
  upload: <path d="M12 15.5V4M7 8.5L12 4l5 4.5M4 15v4.5h16V15" />,
  refresh: <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15" />,
  library: <path d="M5 4.5h10.5a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10.5" />,
  up: <path d="M6 15l6-6 6 6" />,
  copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 5.5v-1a1 1 0 0 0-1-1h-10a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1" /></>,
  minus: <path d="M5 12h14" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  down: <path d="M6 9l6 6 6-6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  flag: <path d="M5.5 21V4.5c4-2 8.5 2 13 0v9c-4.5 2-9-2-13 0" />,
  heart: <path d="M12 20s-7.5-4.6-7.5-10.3A4.3 4.3 0 0 1 12 7.1a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  barcode: <path d="M4 6v12M7 6v12M11 6v12M14 6v12M17.5 6v12M20 6v12" />,
  alert: <path d="M12 4l9 16H3zM12 10v4.5M12 17.3v.2" />,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 7.8v.2" /></>,
};

export function Icon({ name, size = 18 }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[name] || P.other}</svg>
  );
}
