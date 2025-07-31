import * as cron from 'node-cron';
import { Database } from './database';
import { DnsTest } from './dnsTest';
import { PingTest } from './pingTest';
import { WebsiteTest } from './websiteTest';
import { SpeedTest } from './speedTest';
import { logger } from './logger';
import { NetworkDetector } from './networkInfo';

export interface SchedulerConfig {
  regularCheckInterval: number; // ms
  speedTestInterval: number; // ms
  testMode?: boolean;
}

export class Scheduler {
  private db: Database;
  private dnsTest: DnsTest;
  private pingTest: PingTest;
  private websiteTest: WebsiteTest;
  private speedTest: SpeedTest;
  private config: SchedulerConfig;
  private regularCheckTask?: NodeJS.Timeout;
  private speedTestTask?: cron.ScheduledTask;
  private isRunning: boolean = false;
  private networkDetector: NetworkDetector;

  constructor(db: Database, config: SchedulerConfig) {
    this.db = db;
    this.config = config;
    this.dnsTest = new DnsTest(db);
    this.pingTest = new PingTest(db);
    this.websiteTest = new WebsiteTest(db);
    this.speedTest = new SpeedTest(db);
    this.networkDetector = NetworkDetector.getInstance();
  }

  async start(): Promise<void> {
    if (this.isRunning) {
      logger.warn('Scheduler is already running');
      return;
    }

    this.isRunning = true;
    logger.info('Starting network performance monitor scheduler');

    // Run initial tests (no speed test on startup)
    await this.runRegularTests();

    // Schedule regular tests (every minute or custom interval)
    this.regularCheckTask = setInterval(async () => {
      await this.runRegularTests();
    }, this.config.regularCheckInterval);

    // Schedule speed tests (at the top of every hour or custom interval)
    if (this.config.testMode) {
      // In test mode, use interval instead of cron
      logger.info(`Test mode enabled: Running speed test every ${this.config.speedTestInterval}ms`);
      
      // Run an immediate speed test in test mode
      await this.runSpeedTest('scheduled');
      
      // Then set up interval for subsequent tests
      setInterval(async () => {
        await this.runSpeedTest('scheduled');
      }, this.config.speedTestInterval);
    } else {
      // In production mode, run at the top of every hour
      logger.info('Setting up cron job for speed tests at the top of every hour');
      
      // Create cron job - node-cron creates jobs in stopped state by default
      this.speedTestTask = cron.schedule('0 * * * *', async () => {
        logger.info('Cron job triggered for scheduled speed test');
        await this.runSpeedTest('scheduled');
      });
      
      // Start the cron job
      this.speedTestTask.start();
      logger.info('Cron job started successfully');
      
      // Also log next scheduled time for debugging
      const now = new Date();
      const nextHour = new Date(now);
      nextHour.setHours(now.getHours() + 1, 0, 0, 0);
      logger.info(`Next speed test scheduled for: ${nextHour.toLocaleString()}`);
    }

    logger.info('Scheduler started successfully');
  }

  async stop(): Promise<void> {
    if (!this.isRunning) {
      logger.warn('Scheduler is not running');
      return;
    }

    this.isRunning = false;

    if (this.regularCheckTask) {
      clearInterval(this.regularCheckTask);
    }

    if (this.speedTestTask) {
      this.speedTestTask.stop();
    }

    logger.info('Scheduler stopped');
  }

  private async runRegularTests(): Promise<void> {
    logger.info('Running regular network tests');

    try {
      // Force refresh network info to detect any network changes
      const previousNetwork = await this.networkDetector.getCurrentNetwork();
      const networkInfo = await this.networkDetector.getCurrentNetwork(true);
      const networkName = networkInfo.name;
      
      // Log if network changed
      if (previousNetwork.name !== networkName) {
        logger.warn(`Network changed from "${previousNetwork.name}" to "${networkName}"`);
      }
      
      logger.info(`Running tests on network: ${networkName}`);

      // Run all tests in parallel
      const [dnsResults, pingResults, websiteResults] = await Promise.all([
        this.dnsTest.testAllServers(networkName),
        this.pingTest.testAllHosts(networkName),
        this.websiteTest.testAllWebsites(networkName)
      ]);

      // Check for anomalies
      const dnsAnomaly = await this.dnsTest.checkForAnomalies(dnsResults);
      const pingAnomaly = await this.pingTest.checkForAnomalies(pingResults);
      const websiteAnomaly = await this.websiteTest.checkForAnomalies(websiteResults);

      // If any anomaly detected, trigger speed test
      if (dnsAnomaly || pingAnomaly || websiteAnomaly) {
        logger.warn('Network anomaly detected, triggering speed test');
        await this.runSpeedTest('anomaly');
      }

      logger.info('Regular network tests completed');
    } catch (error) {
      logger.error('Error running regular tests', { error: error instanceof Error ? error.message : 'Unknown error' });
    }
  }

  private async runSpeedTest(triggerReason: string): Promise<void> {
    logger.info(`Running speed test (trigger: ${triggerReason})`);

    try {
      // Force refresh network info to detect any network changes
      const networkInfo = await this.networkDetector.getCurrentNetwork(true);
      const networkName = networkInfo.name;
      
      const result = await this.speedTest.runTest(triggerReason, networkName);
      logger.info(this.speedTest.formatResult(result));
    } catch (error) {
      logger.error('Error running speed test', { error: error instanceof Error ? error.message : 'Unknown error' });
    }
  }

  isActive(): boolean {
    return this.isRunning;
  }
}