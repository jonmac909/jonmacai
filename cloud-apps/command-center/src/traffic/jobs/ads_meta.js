// ING-ADS-META in the job list (GET /traffic/api/jobs). Its schedule is cronIngAdsMeta (src/traffic/ads_meta.js, called
// from cron.js's 10-minute tick, on only when jobs_enabled and job_ing_ads_meta are '1'), not a framework slot: the slot
// string matches no cron, so runTrafficCron never runs it. Run once: metaJobRoute (developer or qc bot token).
// Registered here, not in ads_meta.js, because cron.js imports ads_meta.js and jobs.js -> auth -> bots -> cron.js.
import { registerJob } from '../jobs.js';
import { JOB_NAME, FLAG_KEY, runIngAdsMeta } from '../ads_meta.js';

registerJob(JOB_NAME, { slot: 'cron.js 10-minute tick', note: `Meta ad spend -> tt_ad_spend; on when jobs_enabled and ${FLAG_KEY} are '1'`,
  run: ({ env, dryRun }) => runIngAdsMeta(env, { dryRun }) });
