// Callix / traffic: the one place later parts plug in. Each part adds ONE line per module here (and nowhere else in
// the module's shared files): its routes into ROUTES, its jobs by importing the file that calls registerJob().
import { CORE_ROUTES } from './api_core.js';
import './jobs.js'; // framework + TT-SELFTEST
import { PAY_ROUTES } from './payments.js'; // part pay: tt_payments, ING-PAY-* jobs, /payments
// import { LINK_ROUTES } from './links.js'; import './jobs/links.js';   <- example for a later part

export const ROUTES = [
  ...CORE_ROUTES,
  ...PAY_ROUTES,
  // ...LINK_ROUTES,
];
