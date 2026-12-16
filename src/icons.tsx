// Hand-drawn icon set: 24px grid, 1.7 stroke, round caps.
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = ({ size = 20, ...p }: P) => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, ...p,
});

/** Chamfered "M" monogram. Same path in index.html (favicon), build/icon.svg (app icon) and scripts/icons.ps1 (web icons). */
export const LOGO_PATH = "M3 21V3h4.5L12 9.5 16.5 3H21v18h-4.5V10.5L12 17l-4.5-6.5V21z";
export const Logo = (p: P) => (
  <svg {...base(p)} fill="currentColor" stroke="none">
    <path d={LOGO_PATH} />
  </svg>
);
export const INotes = (p: P) => (
  <svg {...base(p)}>
    <path d="M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20z" />
    <path d="M9 12.5c1.2-1.4 2.2-1.4 3 0s1.8 1.4 3 0M9 16.5h4" />
  </svg>
);
export const IUndo = (p: P) => <svg {...base(p)}><path d="M9 5 4.5 9.5 9 14M4.5 9.5H15a4.5 4.5 0 0 1 0 9h-4" /></svg>;
export const IReview = (p: P) => (
  <svg {...base(p)}>
    <rect x="7" y="3.5" width="12" height="15" rx="2.5" opacity=".45" />
    <rect x="4.5" y="6" width="12" height="15" rx="2.5" />
    <path d="M8.5 12.5l2 2 3.5-4" />
  </svg>
);
export const ILibrary = (p: P) => (
  <svg {...base(p)}>
    <rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" />
    <rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" />
  </svg>
);
export const ICreate = (p: P) => (
  <svg {...base(p)}>
    <path d="M11 3.5c.6 3.6 2 5 5.5 5.5-3.5.6-4.9 2-5.5 5.5-.6-3.5-2-4.9-5.5-5.5 3.5-.5 4.9-1.9 5.5-5.5z" />
    <path d="M18 14.5v5M15.5 17h5" />
  </svg>
);
export const ISettings = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" />
  </svg>
);
export const IDice = (p: P) => (
  <svg {...base(p)}>
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <circle cx="9" cy="9" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="15" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="9" r="1.1" fill="currentColor" stroke="none" /><circle cx="9" cy="15" r="1.1" fill="currentColor" stroke="none" />
  </svg>
);
export const IFolder = (p: P) => (
  <svg {...base(p)}><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /></svg>
);
export const IUpload = (p: P) => (
  <svg {...base(p)}><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
);
export const ICheck = (p: P) => <svg {...base(p)}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
export const IAsk = (p: P) => <svg {...base(p)}><path d="M5 5h14v11H11l-4 3.5V16H5z" /><path d="M10 9a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6 1M12 13.6v.1" /></svg>;
export const IClose = (p: P) => <svg {...base(p)}><path d="M6 6l12 12M18 6 6 18" /></svg>;
export const ITrash = (p: P) => (
  <svg {...base(p)}><path d="M4.5 7h15M10 7V5h4v2M6.5 7l1 12.5h9L17.5 7M10.5 11v5M13.5 11v5" /></svg>
);
export const IEdit = (p: P) => <svg {...base(p)}><path d="M14.5 5.5l4 4L9 19H5v-4z" /><path d="M12.5 7.5l4 4" /></svg>;
export const IPause = (p: P) => <svg {...base(p)}><path d="M9 6v12M15 6v12" /></svg>;
export const IPlay = (p: P) => <svg {...base(p)}><path d="M8 5.5v13l10.5-6.5z" /></svg>;
export const ICopy = (p: P) => (
  <svg {...base(p)}><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
);
export const ISearch = (p: P) => <svg {...base(p)}><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg>;
export const IPlus = (p: P) => <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>;
export const IEye = (p: P) => (
  <svg {...base(p)}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></svg>
);
export const IRefresh = (p: P) => (
  <svg {...base(p)}><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" /></svg>
);
export const IDownload = (p: P) => (
  <svg {...base(p)}><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
);
export const IFile = (p: P) => (
  <svg {...base(p)}><path d="M7 3.5h7l4.5 4.5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13.5a2 2 0 0 1 2-2z" /><path d="M14 3.5V8h4.5M8.5 13h7M8.5 16.5h5" /></svg>
);
export const IFlag = (p: P) => <svg {...base(p)}><path d="M6 20.5V4.5M6 5h11l-2.5 4L17 13H6" /></svg>;
export const IStar = (p: P) => <svg {...base(p)}><path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.6.9 5.1-4.6-2.4-4.6 2.4.9-5.1-3.8-3.6 5.2-.8z" /></svg>;
export const IMore = (p: P) => (
  <svg {...base(p)}><circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /><circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none" /></svg>
);
export const IInfo = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.1" /></svg>;
export const IStats = (p: P) => <svg {...base(p)}><path d="M4.5 19.5h15M7 16v-4M11 16V7M15 16v-6M19 16V9" /></svg>;
export const IDecks = (p: P) => (
  <svg {...base(p)}><rect x="4" y="9" width="16" height="11" rx="2.5" /><path d="M6.5 6h11M9 3.5h6" /></svg>
);
export const IChevron = (p: P) => <svg {...base(p)}><path d="M9.5 6l6 6-6 6" /></svg>;
export const IBack = (p: P) => <svg {...base(p)}><path d="M14.5 6l-6 6 6 6" /></svg>;
export const IMoon = (p: P) => <svg {...base(p)}><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" /></svg>;
export const ITag = (p: P) => <svg {...base(p)}><path d="M4 4.5h7l8.5 8.5-6.5 6.5L4.5 11z" /><circle cx="8.3" cy="8.8" r="1.1" fill="currentColor" stroke="none" /></svg>;
export const IClock = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>;
