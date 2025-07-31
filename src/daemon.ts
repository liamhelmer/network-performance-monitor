import { Database } from './database';
import { Scheduler } from './scheduler';
import { PidFile } from './pidfile';
import { logger } from './logger';
import { loadConfig } from './configLoader';
import { WebServer } from './webServer';

class Daemon {
  private db: Database;
  private scheduler: Scheduler;
  private pidFile: PidFile;
  private webServer: WebServer;
  private port: number;

  constructor() {
    const config = loadConfig();
    
    // Parse command line arguments
    const portArg = process.argv.find((arg, index) => 
      process.argv[index - 1] === '--port'
    );
    this.port = portArg ? parseInt(portArg) : 3000;
    
    const testModeArg = process.argv.includes('--test-mode');
    const speedTestIntervalArg = process.argv.find((arg, index) => 
      process.argv[index - 1] === '--speed-test-interval'
    );
    const speedTestInterval = speedTestIntervalArg ? parseInt(speedTestIntervalArg) : config.intervals.speedTest;
    
    // Check for custom database path from environment or args
    const dbPath = process.env.DB_PATH || undefined;
    this.db = new Database(dbPath);
    
    this.scheduler = new Scheduler(this.db, {
      regularCheckInterval: config.intervals.regularCheck,
      speedTestInterval: speedTestInterval,
      testMode: testModeArg
    });
    this.pidFile = new PidFile();
    
    this.webServer = new WebServer(this.db, this.port);
  }

  async start(): Promise<void> {
    try {
      // Check if daemon is already running
      if (this.pidFile.isDaemonRunning()) {
        console.error('Daemon is already running');
        process.exit(1);
      }

      // Write PID file
      this.pidFile.write();
      logger.info(`Daemon started with PID: ${process.pid}`);

      // Initialize database
      await this.db.initialize();
      logger.info('Database initialized');

      // Setup signal handlers
      this.setupSignalHandlers();

      // Start scheduler
      await this.scheduler.start();

      // Start web server
      this.webServer.start();
      logger.info(`Web UI started on port ${this.port}`);

      // Keep the process running
      process.stdin.resume();
    } catch (error) {
      logger.error('Failed to start daemon', { error: error instanceof Error ? error.message : 'Unknown error' });
      this.cleanup();
      process.exit(1);
    }
  }

  private setupSignalHandlers(): void {
    const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGQUIT'];
    
    signals.forEach(signal => {
      process.on(signal, async () => {
        logger.info(`Received ${signal}, shutting down gracefully...`);
        await this.stop();
      });
    });

    process.on('uncaughtException', (error) => {
      logger.error('Uncaught exception', { error: error.message });
      this.cleanup();
      process.exit(1);
    });

    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled rejection', { reason });
      this.cleanup();
      process.exit(1);
    });
  }

  private async stop(): Promise<void> {
    try {
      logger.info('Stopping daemon...');
      
      // Stop scheduler
      await this.scheduler.stop();
      
      // Stop web server
      this.webServer.stop();
      
      // Clean up
      this.cleanup();
      
      logger.info('Daemon stopped successfully');
      process.exit(0);
    } catch (error) {
      logger.error('Error stopping daemon', { error: error instanceof Error ? error.message : 'Unknown error' });
      process.exit(1);
    }
  }

  private cleanup(): void {
    try {
      // Close database
      this.db.close();
      
      // Remove PID file
      this.pidFile.remove();
    } catch (error) {
      logger.error('Error during cleanup', { error: error instanceof Error ? error.message : 'Unknown error' });
    }
  }
}

// Start the daemon
const daemon = new Daemon();
daemon.start().catch(error => {
  console.error('Failed to start daemon:', error);
  process.exit(1);
});