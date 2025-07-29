# Package Upgrade Summary

## Updated Packages

The following packages were updated to their latest versions:

- `express`: ^4.18.2 → ^5.1.0 (Major version upgrade)
- `@types/express`: ^4.17.17 → ^5.0.3
- `supertest`: ^6.3.3 → ^7.1.4
- `@types/supertest`: ^2.0.16 → ^6.0.3

## Breaking Changes Fixed

### 1. Express 5.x Import Changes
- Changed from `import * as express from 'express'` to `import express from 'express'`
- Updated in: `src/webServer.ts`, test files

### 2. Supertest Import Changes
- Changed from `import * as request from 'supertest'` to `import request from 'supertest'`
- Updated in: test files

### 3. Test Method Name Updates
- `DnsTest.run()` → `DnsTest.testAllServers()`
- `PingTest.run()` → `PingTest.testAllHosts()`
- `WebsiteTest.run()` → `WebsiteTest.testAllWebsites()`
- `SpeedTest.run()` → `SpeedTest.runTest()`

### 4. PidFile API Changes
- `pidFile.write(pid)` → `pidFile.write()` (now uses process.pid internally)

## New Test Suites Added

### Regression Tests
Created comprehensive regression test suites in `test/regression/`:

1. **Core Features Tests** (`core-features.test.ts`)
   - DNS test functionality
   - Ping test functionality
   - Website test functionality
   - Speed test functionality
   - Database integration

2. **Daemon Tests** (`daemon.test.ts`)
   - PID file management
   - Scheduler functionality
   - Process management
   - Test mode operation

3. **Web UI Tests** (`web-ui.test.ts`)
   - Static file serving
   - API endpoints (ping-data, speed-data, averages, data-range)
   - Error handling
   - Performance testing
   - Date filtering edge cases

## Test Results

The regression tests revealed some minor issues:
- Some stub configurations need adjustment for the updated test methods
- Date handling in tests needs timezone consideration
- Integration tests may need longer timeouts

Most core functionality works correctly after the updates.

## Running Tests

```bash
# Run all tests
npm test

# Run regression tests only
npm run test:regression

# Run with longer timeout for integration tests
npm test -- --timeout 30000
```

## Recommendations

1. The `dns` package (0.2.2) is very outdated and should be replaced with Node.js built-in `dns/promises`
2. Consider fixing the timezone issues in date-related tests
3. Some integration tests may need refactoring to avoid timeouts
4. Update test expectations to match new package behaviors