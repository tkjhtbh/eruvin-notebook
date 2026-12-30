import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ToolbarIcon = "new" | "save" | "undo" | "redo" | "erase" | "quick" | "courtyard" | "diagonal" | "text" | "resize" | "clear" | "zoomIn" | "zoomOut" | "reset" | "backup" | "export" | "close" | "note" | "recent" | "numbers" | "folder" | "feedback" | "edit" | "copy" | "copyPicture" | "cut" | "paste" | "select" | "split" | "tefach" | "fullscreen" | "pen" | "marker" | "clearPage" | "doorframe" | "beam" | "lechi";

const paths: Record<ToolbarIcon, ReactNode> = {
  new: <><path d="M12 5v14M5 12h14" /></>,
  save: <><path d="M4 4h14l2 2v14H4z" /><path d="M8 4v6h8V4M8 20v-6h8v6" /></>,
  pen: <><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 6l3 3" /></>,
  marker: <><path d="M4 20h16" /><path d="M7 16l9-9 3 3-9 9H7z" /></>,
  fullscreen: <><path d="M4 9V4h5" /><path d="M20 9V4h-5" /><path d="M4 15v5h5" /><path d="M20 15v5h-5" /></>,
  undo: <><path d="m15 4 5 5-5 5" /><path d="M20 9h-9a7 7 0 0 0 0 14h2" /></>,
  redo: <><path d="M9 4 4 9l5 5" /><path d="M4 9h9a7 7 0 0 1 0 14h-2" /></>,
  erase: <><path d="m3 14 9-10a2 2 0 0 1 3 0l6 6a2 2 0 0 1 0 3l-7 7H8z" /><path d="m9 8 8 8" /></>,
  beam: <rect x="2.5" y="9" width="19" height="6" rx="1" fill="#5b3413" stroke="#5b3413" />,
  lechi: <rect x="4" y="10" width="16" height="4" rx="1" fill="#a8672f" stroke="#a8672f" />,
  doorframe: <><path d="M7 12h10" /><circle cx="4.5" cy="12" r="2.8" fill="currentColor" /><circle cx="19.5" cy="12" r="2.8" fill="currentColor" /></>,
  quick: <><path d="M4 8h14l-3-3M20 16H6l3 3" /><path d="M18 5v6M6 13v6" /></>,
  courtyard: <><path d="M4 4h16v16H4z" /><path d="M7 7h10v10H7z" /></>,
  diagonal: <><path d="M4 18 18 4M7 18l-3-3M18 7l-3-3" /><path d="m5.5 13.5 5 5M10.5 8.5l5 5M15.5 3.5l5 5" /></>,
  text: <><path d="M4 6V4h16v2M12 4v16M8 20h8" /><path d="M8 12h8" /></>,
  resize: <><path d="M8 4H4v4M16 4h4v4M4 16v4h4M20 16v4h-4" /><path d="m4 4 5 5m11-5-5 5M4 20l5-5m11 5-5-5" /></>,
  clear: <><path d="M4 7h16M10 11v7m4-7v7M6 7l1 14h10l1-14M9 7V4h6v3" /></>,
  clearPage: <><path d="M6 3h9l4 4v14H6z" /><path d="M9.5 11.5l5 5m0-5-5 5" /></>,
  zoomIn: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5M10.5 7.5v6M7.5 10.5h6" /></>,
  zoomOut: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5M7.5 10.5h6" /></>,
  reset: <><path d="M4 8V3m0 0h5M4 3l4 4a8 8 0 1 1-2 8" /></>,
  backup: <><path d="M12 3 4 6v5c0 5 3.4 8.3 8 10 4.6-1.7 8-5 8-10V6z" /><path d="M8 12h8M12 8v8" /></>,
  export: <><path d="M12 3v12M7 8l5-5 5 5" /><path d="M5 13v7h14v-7" /></>,
  close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  note: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-6a7.5 7.5 0 1 1 17-3.5Z" /><path d="M7 10h8M7 14h5" /></>,
  recent: <><path d="M4 7h16M4 12h16M4 17h10" /><circle cx="3" cy="7" r="1" /><circle cx="3" cy="12" r="1" /><circle cx="3" cy="17" r="1" /></>,
  numbers: <><path d="M4 7h5M4 17h5M6.5 5v4M6.5 15v4M13 7h7M13 17h7" /><path d="M12 5v4M12 15v4" /></>,
  folder: <><path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M3 9h18" /></>,
  feedback: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-6a7.5 7.5 0 1 1 17-3.5Z" /><path d="M7 10h9M7 14h6" /></>,
  edit: <><path d="m4 16.5-.8 4.3 4.3-.8L19 8.5 15.5 5z" /><path d="m13.8 6.7 3.5 3.5" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></>,
  copyPicture: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9" r="1.6" /><path d="m4 18 5.5-5.5 3.5 3.5 3-3 4.5 4.5" /></>,
  select: <><rect x="3.5" y="3.5" width="12" height="12" strokeDasharray="2.5 2" /><path d="M13 13l7.5 3-3.3 1.1-1.1 3.4z" /></>,
  split: <><path d="M4 4h16v16H4z" /><path d="M4 12h16M12 4v16" /></>,
  tefach: <><path d="M3.5 3.5h17v17h-17z" strokeWidth="2.4" /><path d="M6.33 4v16M9.17 4v16M12 4v16M14.83 4v16M17.67 4v16M4 6.33h16M4 9.17h16M4 12h16M4 14.83h16M4 17.67h16" strokeWidth="0.8" /></>,
  cut: <><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><path d="m8 8 12 12M8 16 20 4" /></>,
  paste: <><path d="M8 4h8l1 2h3v15H4V6h3z" /><path d="M8 4a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2" /></>,
};

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  icon: ToolbarIcon;
  label: string;
  children?: never;
}

export function ToolbarIconButton({ icon, label, className = "", ...props }: Props) {
  return <button type="button" className={`toolbar-icon-button ${className}`} aria-label={label} title={label} {...props}>
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[icon]}</svg>
  </button>;
}
