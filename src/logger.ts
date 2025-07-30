import * as winston from 'winston';
import * as path from 'path';
import * as fs from 'fs';
import { config } from './config';

// Ensure log directory exists
if (!fs.existsSync(config.logging.directory)) {
  fs.mkdirSync(config.logging.directory, { recursive: true });
}

const logPath = path.join(config.logging.directory, config.logging.filename);

// Custom timestamp format that uses local timezone
const localTimestamp = winston.format((info, opts) => {
  info.timestamp = new Date().toLocaleString('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).replace(',', '');
  return info;
});

export const logger = winston.createLogger({
  level: 'debug', // Set to debug to allow all levels
  format: winston.format.combine(
    localTimestamp(),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.json()
  ),
  defaultMeta: { service: 'network-performance-monitor' },
  transports: [
    new winston.transports.File({ 
      filename: logPath,
      level: 'info' // File only logs info and above
    }),
    new winston.transports.Console({
      level: 'debug', // Console can show debug logs
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});

export function logTestResult(testType: string, target: string, success: boolean, latency?: number, error?: string): void {
  const logData: any = {
    testType,
    target,
    success,
    timestamp: new Date().toISOString() // Keep ISO format for structured data
  };

  if (latency !== undefined) {
    logData.latency = latency;
  }

  if (error) {
    logData.error = error;
  }

  if (!success) {
    // All failures should be logged as errors
    logger.error('Test failed', logData);
  } else {
    // Individual successful tests should be debug level
    const individualTests = ['DNS', 'PING', 'WEBSITE'];
    if (individualTests.includes(testType)) {
      logger.debug('Test completed successfully', logData);
    } else {
      // Summary logs and speed tests remain at info level
      logger.info('Test completed successfully', logData);
    }
  }
}