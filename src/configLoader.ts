import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { config as defaultConfig } from './config';
import { logger } from './logger';

export interface CustomConfig {
  intervals?: {
    regularCheck?: number;
    speedTest?: number;
  };
  dns?: {
    servers?: string[];
    query?: string;
  };
  websites?: string[];
}

export function loadConfig(): typeof defaultConfig {
  const configPaths = [
    path.join(process.cwd(), 'network-monitor.config.json'),
    path.join(os.homedir(), '.network-performance-monitor', 'config.json'),
    '/etc/network-performance-monitor/config.json'
  ];

  let customConfig: CustomConfig = {};
  
  for (const configPath of configPaths) {
    try {
      if (fs.existsSync(configPath)) {
        const content = fs.readFileSync(configPath, 'utf8');
        customConfig = JSON.parse(content);
        logger.info(`Loaded custom config from ${configPath}`);
        break;
      }
    } catch (error) {
      logger.error(`Failed to load config from ${configPath}:`, error);
    }
  }

  // Merge custom config with default config
  const mergedConfig = { ...defaultConfig };
  
  if (customConfig.intervals) {
    mergedConfig.intervals = {
      ...mergedConfig.intervals,
      ...customConfig.intervals
    };
  }
  
  if (customConfig.dns) {
    mergedConfig.dns = {
      ...mergedConfig.dns,
      ...customConfig.dns
    };
  }
  
  if (customConfig.websites) {
    mergedConfig.websites = customConfig.websites;
  }

  return mergedConfig;
}