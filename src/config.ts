import * as os from 'os';
import * as path from 'path';

export const config = {
  db: {
    directory: path.join(os.homedir(), '.network-performance-monitor'),
    filename: 'performance.db'
  },
  logging: {
    directory: path.join(os.homedir(), '.network-performance-monitor'),
    filename: 'network-monitor.log'
  },
  pid: {
    directory: path.join(os.homedir(), '.network-performance-monitor'),
    filename: 'network-monitor.pid'
  },
  dns: {
    servers: ['8.8.8.8', '1.1.1.1', '208.67.222.222'], // Google, Cloudflare, OpenDNS
    query: 'google.com'
  },
  websites: [
    'https://www.google.com',
    'https://www.cloudflare.com',
    'https://www.amazon.com'
  ],
  intervals: {
    regularCheck: 60000, // 1 minute in ms
    speedTest: 3600000, // 1 hour in ms
    defaultTest: 1000 // 1 second for testing mode
  },
  thresholds: {
    latencyMultiplier: 2.0 // Trigger speed test if latency doubles
  }
};