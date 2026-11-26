import listenerConfig from './capacitor.listener.config';
import adminConfig from './capacitor.admin.config';

/**
 * Dynamic Capacitor entrypoint switching cleanly between the public Listener app
 * and the private Admin Broadcast Studio via CAP_TARGET=listener|admin.
 */
const targetConfig =
  process.env.CAP_TARGET === 'admin' ? adminConfig : listenerConfig;

export default targetConfig;
