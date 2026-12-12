// Entry for test/app-bundle.test.mjs: wrangler bundles this with the worker's real config, so the test sees the code Cloudflare serves.
import '../src/b2b.js'; // load order as in the worker (b2b.js and b2b_pages.js import each other)
export { appScript } from '../src/b2b_pages.js';
export class CallRelay {} // the config binds these Durable Objects; stubs keep the dry run happy
export class GpuMonitor {}
export default { fetch: () => new Response('') };
