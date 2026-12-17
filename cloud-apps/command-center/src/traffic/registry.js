// Callix / traffic: the one place later parts plug in. Each part adds ONE line per module here (and nowhere else in
// the module's shared files): its routes into ROUTES, its jobs by importing the file that calls registerJob().
import { CORE_ROUTES } from './api_core.js';
import './jobs.js'; // framework + TT-SELFTEST
import { VIEW_ROUTES } from './view.js'; import './rollup.js'; // part view: F93 day-one view, templates 9 + 12, ROLLUP, JOURNEYS
import { LINK_ROUTES } from './links_api.js'; import './linkjobs.js'; // part links: F6-F9, F84, int_clicks, int_mf, yt_links
import { PAY_ROUTES } from './payments.js'; // part pay: tt_payments, ING-PAY-* jobs, /payments
import './jobs/attr_recalc.js'; // part attr: ATTR-RECALC
// import { LINK_ROUTES } from './links.js'; import './jobs/links.js';   <- example for a later part

export const ROUTES = [
  ...CORE_ROUTES,
  ...VIEW_ROUTES,
  ...LINK_ROUTES,
  ...PAY_ROUTES,
];
