// Callix / traffic page registry (F72, F80). A later part adds a page with ONE entry here (built: true plus a
// render module in js/page-<id>.js exporting render(main, api)). Pages with built: false show "coming in a later phase".
// Order is the sidebar order. Icons are SVG path data (24x24, stroke).
export const MAIN_NAV = [
  { id: 'new-chat', label: 'New chat', icon: 'M12 5v14M5 12h14', built: false },
  { id: 'dashboard', label: 'Dashboard', icon: 'M5 20V10M12 20V4M19 20v-7', built: false },
  { id: 'reports', label: 'Reports', icon: 'M12 3a9 9 0 1 0 9 9h-9z M14 2v8h8a8 8 0 0 0-8-8', built: false },
  { id: 'deal-analysis', label: 'Deal Analysis', icon: 'M6 3h9l4 4v14H6z M9 17v-3M12 17v-6M15 17v-4', built: false },
  { id: 'crm', label: 'CRM', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0', built: false },
  { id: 'avatars', label: 'Avatars', icon: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2 20a7 7 0 0 1 14 0 M16 4a3.5 3.5 0 0 1 0 7 M18 14a6 6 0 0 1 4 6', built: false },
  { id: 'tracking', label: 'Tracking', icon: 'M9 9l11 4-5 2-2 5z M4 4l2 2M9 2v3M2 9h3', built: false },
  { id: 'links', label: 'Links', icon: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', built: true }, // part links (F6-F8)
  { id: 'ads', label: 'Ads', icon: 'M3 10v4h4l6 4V6L7 10z M17 9a4 4 0 0 1 0 6', built: false },
  { id: 'settings', label: 'Settings', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6A7 7 0 0 0 19 12z', built: true, target: 'settings/account' },
];

// Settings sidebar (F72), "← Back" (to Dashboard) sits above it. lazy: shown once /me has loaded (Journey map, F83).
export const SETTINGS_NAV = [
  { id: 'settings/account', label: 'Account settings', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0', built: true },
  { id: 'settings/knowledge-base', label: 'Knowledge base', icon: 'M4 21V7l8-4 8 4v14 M9 21v-6h6v6', built: false },
  { id: 'settings/integrations', label: 'Integrations', icon: 'M12 2l9 5v10l-9 5-9-5V7z M12 22V12M21 7l-9 5-9-5', built: false },
  { id: 'settings/journey-map', label: 'Journey map', icon: 'M9 4l-6 3v13l6-3 6 3 6-3V4l-6 3z M9 4v13M15 7v13', built: false, lazy: true },
  { id: 'settings/costs', label: 'Costs', icon: 'M12 8c4 0 7-1.3 7-3s-3-3-7-3-7 1.3-7 3 3 3 7 3z M5 5v6c0 1.7 3 3 7 3s7-1.3 7-3V5 M5 11v6c0 1.7 3 3 7 3s7-1.3 7-3v-6', built: false },
  { id: 'settings/team', label: 'Team', icon: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2 20a7 7 0 0 1 14 0 M16 4a3.5 3.5 0 0 1 0 7 M18 14a6 6 0 0 1 4 6', built: false },
  { id: 'settings/chrome-extension', label: 'Chrome extension', icon: 'M10 4h4v3h3v4h-1a2 2 0 0 0 0 4h1v4h-4v-1a2 2 0 0 0-4 0v1H6v-4h1a2 2 0 0 0 0-4H6V7h4z', built: false },
  { id: 'settings/developers', label: 'Developers', icon: 'M8 7l-5 5 5 5M16 7l5 5-5 5', built: false },
  { id: 'settings/admin', label: 'Admin', icon: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M12 8v5M12 16h.01', built: false, bottom: true },
];

// Pages outside the sidebars (F82 Docs).
export const OTHER_PAGES = [
  { id: 'tracking/links', label: 'Tracking Links', icon: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', built: true, module: 'page-tracking-links' }, // part links (F6-F8)
  { id: 'docs', label: 'Docs', icon: 'M6 3h9l4 4v14H6z M9 12h6M9 16h6', built: false },
];

export const ALL_PAGES = [...MAIN_NAV, ...SETTINGS_NAV, ...OTHER_PAGES];
export const DEFAULT_PAGE = 'dashboard';

// The page for a path under /traffic/ ('' or unknown -> Dashboard).
export function pageFor(path) {
  const id = String(path || '').replace(/^\/?traffic\/?/, '').replace(/\/+$/, '');
  if (id === 'settings') return ALL_PAGES.find((p) => p.id === 'settings/account');
  return ALL_PAGES.find((p) => p.id === id) || ALL_PAGES.find((p) => p.id === DEFAULT_PAGE);
}
export const isSettings = (page) => page.id === 'settings' || page.id.startsWith('settings/');
