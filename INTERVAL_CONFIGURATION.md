# Network Performance Tester - Interval Configuration

## Default Behavior

When the network performance tester daemon starts:
1. **Immediately runs** all tests (DNS, ping, website, and speed test)
2. **Regular tests** (DNS, ping, website) run every **60 seconds**
3. **Speed tests** run at the **top of every hour**
4. **Anomaly-triggered speed tests** run when network issues are detected

## Configuration File Support

You can customize intervals by creating a configuration file in one of these locations:
- `./network-tester.config.json` (current directory)
- `~/.network-performance-tester/config.json` (user home)
- `/etc/network-performance-tester/config.json` (system-wide)

### Example Configuration

```json
{
  "intervals": {
    "regularCheck": 30000,    // 30 seconds (in milliseconds)
    "speedTest": 1800000      // 30 minutes (in milliseconds)
  },
  "dns": {
    "servers": ["8.8.8.8", "1.1.1.1", "208.67.222.222"],
    "query": "google.com"
  },
  "websites": [
    "https://www.google.com",
    "https://www.cloudflare.com",
    "https://www.amazon.com"
  ]
}
```

## Test Mode

For testing with shorter intervals:
```bash
node dist/src/index.js test -r 5 -s 10 -d 60
```
- `-r`: Regular check interval in seconds (default: 1)
- `-s`: Speed test interval in seconds (default: 10)
- `-d`: Test duration in seconds (default: 60)

## Web UI

The web UI automatically starts with the daemon on port 3000:
- View real-time data: http://localhost:3000
- API endpoints:
  - `/api/ping-data` - Ping test results
  - `/api/speed-data` - Speed test results
  - `/api/averages` - 30-day averages
  - `/api/data-range` - Available data range

## Regression Tests

Run regression tests to validate interval behavior:
```bash
npm run test test/regression/intervals.test.ts
```

Tests verify:
- Immediate test execution on startup
- Correct interval timing
- Anomaly detection triggers
- Configuration file loading
- Data persistence