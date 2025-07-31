#!/usr/bin/env node

import { program } from 'commander';
import { spawn } from 'child_process';
import * as path from 'path';
import { Database } from './database';
import { Scheduler } from './scheduler';
import { PidFile } from './pidfile';
import { logger } from './logger';
import { config } from './config';
import { WebServer } from './webServer';

program
  .name('network-performance-monitor')
  .description('Network performance testing tool with DNS, ping, website, and speed tests')
  .version('1.2.0');

program
  .command('start')
  .description('Start the network performance monitor daemon')
  .option('-p, --port <port>', 'Port to run the web UI on', '3000')
  .option('--test-mode', 'Enable test mode with configurable speed test intervals')
  .option('--speed-test-interval <ms>', 'Speed test interval in milliseconds (test mode only)', '10000')
  .action(async (options) => {
    const pidFile = new PidFile();
    
    if (pidFile.isDaemonRunning()) {
      console.error('Daemon is already running');
      process.exit(1);
    }

    console.log('Starting daemon...');
    
    const daemonPath = path.join(__dirname, 'daemon.js');
    const args = ['--port', options.port];
    
    if (options.testMode) {
      args.push('--test-mode');
      if (options.speedTestInterval) {
        args.push('--speed-test-interval', options.speedTestInterval);
      }
    }
    
    const daemon = spawn('node', [daemonPath, ...args], {
      detached: true,
      stdio: 'ignore'
    });

    daemon.unref();
    console.log(`Daemon started successfully (Web UI on port ${options.port})`);
  });

program
  .command('stop')
  .description('Stop the network performance monitor daemon')
  .action(async () => {
    const pidFile = new PidFile();
    const pid = pidFile.read();

    if (pid === null) {
      console.error('No daemon is running');
      process.exit(1);
    }

    if (!pidFile.isProcessRunning(pid)) {
      console.error('Daemon PID file exists but process is not running');
      pidFile.remove();
      process.exit(1);
    }

    try {
      process.kill(pid, 'SIGTERM');
      console.log('Stopping daemon...');
      
      // Wait for daemon to stop gracefully (max 5 seconds)
      let attempts = 0;
      while (attempts < 50 && pidFile.isProcessRunning(pid)) {
        await new Promise(resolve => setTimeout(resolve, 100));
        attempts++;
      }
      
      if (pidFile.isProcessRunning(pid)) {
        console.error('Daemon did not stop gracefully, forcing...');
        process.kill(pid, 'SIGKILL');
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      
      console.log('Daemon stopped successfully');
    } catch (error) {
      console.error('Failed to stop daemon:', error);
      process.exit(1);
    }
  });

program
  .command('restart')
  .description('Restart the network performance monitor daemon')
  .option('-p, --port <port>', 'Port to run the web UI on', '3000')
  .option('--test-mode', 'Enable test mode with configurable speed test intervals')
  .option('--speed-test-interval <ms>', 'Speed test interval in milliseconds (test mode only)', '10000')
  .action(async (options) => {
    const pidFile = new PidFile();
    
    // Stop the daemon if it's running
    if (pidFile.isDaemonRunning()) {
      const pid = pidFile.read();
      console.log('Stopping daemon...');
      
      try {
        process.kill(pid!, 'SIGTERM');
        
        // Wait for daemon to stop (max 5 seconds)
        let attempts = 0;
        while (attempts < 50 && pidFile.isProcessRunning(pid!)) {
          await new Promise(resolve => setTimeout(resolve, 100));
          attempts++;
        }
        
        if (pidFile.isProcessRunning(pid!)) {
          console.error('Failed to stop daemon gracefully, forcing...');
          process.kill(pid!, 'SIGKILL');
          await new Promise(resolve => setTimeout(resolve, 500));
        }
        
        console.log('Daemon stopped');
      } catch (error) {
        console.error('Error stopping daemon:', error);
      }
    }
    
    // Start the daemon
    console.log('Starting daemon...');
    
    const daemonPath = path.join(__dirname, 'daemon.js');
    const args = ['--port', options.port];
    
    if (options.testMode) {
      args.push('--test-mode');
      if (options.speedTestInterval) {
        args.push('--speed-test-interval', options.speedTestInterval);
      }
    }
    
    const daemon = spawn('node', [daemonPath, ...args], {
      detached: true,
      stdio: 'ignore'
    });

    daemon.unref();
    console.log(`Daemon restarted successfully (Web UI on port ${options.port})`);
  });

program
  .command('status')
  .description('Check if the daemon is running')
  .action(() => {
    const pidFile = new PidFile();
    
    if (pidFile.isDaemonRunning()) {
      const pid = pidFile.read();
      console.log(`Daemon is running (PID: ${pid})`);
    } else {
      console.log('Daemon is not running');
    }
  });

program
  .command('test')
  .description('Run in test mode with configurable intervals')
  .option('-r, --regular <seconds>', 'Regular check interval in seconds', '1')
  .option('-s, --speedtest <seconds>', 'Speed test interval in seconds', '10')
  .option('-d, --duration <seconds>', 'Test duration in seconds', '60')
  .action(async (options) => {
    const regularInterval = parseInt(options.regular) * 1000;
    const speedTestInterval = parseInt(options.speedtest) * 1000;
    const duration = parseInt(options.duration) * 1000;

    console.log(`Starting test mode:
  Regular checks: every ${options.regular}s
  Speed tests: every ${options.speedtest}s
  Duration: ${options.duration}s`);

    const db = new Database();
    await db.initialize();

    const scheduler = new Scheduler(db, {
      regularCheckInterval: regularInterval,
      speedTestInterval: speedTestInterval,
      testMode: true
    });

    await scheduler.start();

    // Stop after duration
    setTimeout(async () => {
      console.log('\\nTest duration completed, stopping...');
      await scheduler.stop();
      db.close();
      process.exit(0);
    }, duration);

    // Handle interruption
    process.on('SIGINT', async () => {
      console.log('\\nInterrupted, stopping...');
      await scheduler.stop();
      db.close();
      process.exit(0);
    });
  });

program
  .command('run-once')
  .description('Run all tests once and exit')
  .action(async () => {
    console.log('Running all tests once...');

    const db = new Database();
    await db.initialize();

    const scheduler = new Scheduler(db, {
      regularCheckInterval: 60000,
      speedTestInterval: 3600000
    });

    // Access private methods through a workaround
    const schedulerAny = scheduler as any;
    
    console.log('\\nRunning regular tests (DNS, Ping, Website)...');
    await schedulerAny.runRegularTests();
    
    console.log('\\nRunning speed test...');
    await schedulerAny.runSpeedTest('manual');

    db.close();
    console.log('\\nAll tests completed');
  });

program
  .command('ui')
  .description('Launch the web UI for viewing performance data')
  .option('-p, --port <port>', 'Port to run the web server on', '3000')
  .action(async (options) => {
    const port = parseInt(options.port);
    console.log(`Starting web UI server on port ${port}...`);
    
    const db = new Database();
    await db.initialize();
    
    const webServer = new WebServer(db, port);
    webServer.start();
    
    // Keep the process running
    process.on('SIGINT', () => {
      console.log('\\nShutting down web server...');
      db.close();
      process.exit(0);
    });
  });

// If no command was provided, default to 'start'
const args = process.argv.slice();
if (args.length === 2) {
  args.push('start');
}

program.parse(args);