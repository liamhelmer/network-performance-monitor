# Changelog

All notable changes to Network Performance Monitor will be documented in this file.

## [1.0.0] - 2024-01-30

### Added
- Initial release of Network Performance Monitor
- Continuous monitoring daemon with regular tests every 60 seconds
- Multiple test types: DNS, Ping, Website response, Speed tests
- Network-aware testing (tracks WiFi SSID or interface name)
- Web UI dashboard with real-time charts
- Manual speed test trigger button in UI
- Time-range selection (1 hour to all data)
- Network filtering in UI
- Auto-refresh with countdown timer
- Anomaly detection and highlighting
- Average line indicators on charts
- Configurable test intervals via JSON config
- SQLite database for historical data
- Smart logging with local timezone
- npx support for easy execution
- Shorter alias `npm-monitor`

### Features
- No speed test on startup (only scheduled/manual/anomaly-triggered)
- Network detection caching (1-minute cache for UI requests)
- Time-range aware averages (not fixed 30-day)
- Default view set to 1 hour instead of all data
- Four key metrics display: Avg Ping, Avg Website Response, Avg Download/Upload
- Repository link in UI title

### Technical
- TypeScript implementation
- Express.js web server
- Chart.js for visualization
- Winston for logging
- Commander.js for CLI
- Cross-platform support (macOS, Linux, Windows)